import "server-only";
import { z } from "zod";
import type { Analysis, GeneratedFeedback } from "./engine";

/**
 * Optional OpenAI rewrite of the rule-based draft.
 *
 * The model receives ONLY the computed analysis (no names, emails or student
 * IDs) plus the rule-based draft, and is instructed to rephrase it without
 * adding facts. The output is then checked: any item that references a
 * question number or CLO code not present in the assessment data is dropped,
 * and if the result is unusable the rule-based draft is kept.
 */

const OutputSchema = z.object({
  overall_summary: z.string().min(1).max(1500),
  strengths: z.array(z.string().min(1).max(400)).max(8),
  improvements: z.array(z.string().min(1).max(500)).max(10),
  recommendations: z
    .array(z.object({ text: z.string().min(1).max(400), category: z.string().max(30) }))
    .min(1)
    .max(8),
  encouragement: z.string().min(1).max(500),
});

const JSON_SCHEMA = {
  name: "student_feedback",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["overall_summary", "strengths", "improvements", "recommendations", "encouragement"],
    properties: {
      overall_summary: { type: "string" },
      strengths: { type: "array", items: { type: "string" } },
      improvements: { type: "array", items: { type: "string" } },
      recommendations: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["text", "category"],
          properties: {
            text: { type: "string" },
            category: { type: "string", enum: ["review", "practice", "clo", "support", "extension"] },
          },
        },
      },
      encouragement: { type: "string" },
    },
  },
} as const;

const SYSTEM_PROMPT = `You are an experienced university instructor writing personalised assessment feedback addressed directly to a student ("you").
Rules you MUST follow:
- Use ONLY the facts in the provided JSON. Never invent mistakes, misconceptions, learning difficulties, achievements, topics, lectures or scores.
- Only mention question numbers (Q1, Q2, ...) and CLO codes that appear in the data. Keep every number exactly as given.
- If there is no evidence for a strength, return an empty strengths array. Same for improvements.
- Recommendations must be specific and actionable, tied to the questions/CLOs/lecture references in the data.
- Tone: constructive, respectful, encouraging, concise. No grades letters, no comparisons to named peers.
- The draft provided is factually correct; improve clarity and personalisation, do not change its facts.`;

export function groundingViolations(text: string, analysis: Analysis): string[] {
  const allowedQ = new Set(analysis.questions.map((q) => q.number));
  const allowedClo = new Set(analysis.clos.map((c) => c.code.toUpperCase()));
  const problems: string[] = [];
  for (const m of text.matchAll(/\bQ(?:uestion)?\s?(\d+)\b/gi)) {
    if (!allowedQ.has(Number(m[1]))) problems.push(`unknown question ${m[0]}`);
  }
  for (const m of text.matchAll(/\bCLO[\s-]?(\d+)\b/gi)) {
    const code = m[0].toUpperCase().replace(/[\s-]/, "");
    if (allowedClo.size > 0 && !allowedClo.has(code) && ![...allowedClo].some((c) => c.replace(/[\s-]/, "") === code)) {
      problems.push(`unknown outcome ${m[0]}`);
    }
  }
  return problems;
}

export async function aiRewrite(
  analysis: Analysis,
  draft: GeneratedFeedback,
  assessment: { title: string; type: string },
): Promise<{ feedback: GeneratedFeedback; dropped: number } | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;

  const facts = {
    assessment,
    result: {
      score: analysis.total_score,
      max_score: analysis.max_score,
      percentage: analysis.pct,
      passed: analysis.passed,
      performance_band: analysis.band,
      class_average_percentage: analysis.class_avg_pct,
      previous_assessment_percentage: analysis.previous_pct,
      clo_target_percentage: analysis.clo_target,
    },
    questions: analysis.questions.map((q) => ({
      number: q.number,
      topic: q.topic || null,
      score: q.score,
      max_score: q.max_score,
      percentage: q.pct,
      fully_correct: q.correct,
      marker_note: q.note || null,
      known_common_mistake: q.pct < 80 ? q.common_mistakes || null : null,
      lecture_reference: q.lecture_reference || null,
      clos: q.clo_codes,
      class_average_percentage: q.class_avg_pct,
    })),
    clos: analysis.clos.map((c) => ({
      code: c.code,
      description: c.description,
      percentage: c.pct,
      achieved: c.achieved,
      questions: c.question_numbers,
    })),
    draft,
  };

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      temperature: 0.4,
      response_format: { type: "json_schema", json_schema: JSON_SCHEMA },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: JSON.stringify(facts) },
      ],
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) {
    console.error("OpenAI request failed", res.status, (await res.text()).slice(0, 300));
    return null;
  }
  const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = body.choices?.[0]?.message?.content;
  if (!content) return null;

  let parsed: GeneratedFeedback;
  try {
    parsed = OutputSchema.parse(JSON.parse(content));
  } catch (e) {
    console.error("OpenAI output failed validation", e);
    return null;
  }

  // Grounding check: drop any item that cites questions/CLOs that don't exist.
  let dropped = 0;
  const keep = (t: string) => {
    const ok = groundingViolations(t, analysis).length === 0;
    if (!ok) dropped++;
    return ok;
  };
  const result: GeneratedFeedback = {
    overall_summary: keep(parsed.overall_summary) ? parsed.overall_summary : draft.overall_summary,
    strengths: parsed.strengths.filter(keep),
    improvements: parsed.improvements.filter(keep),
    recommendations: parsed.recommendations.filter((r) => keep(r.text)),
    encouragement: keep(parsed.encouragement) ? parsed.encouragement : draft.encouragement,
  };
  // Never let the AI erase evidence-based content wholesale.
  if (draft.improvements.length > 0 && result.improvements.length === 0) result.improvements = draft.improvements;
  if (result.recommendations.length === 0) result.recommendations = draft.recommendations;
  return { feedback: result, dropped };
}
