import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadAssessmentBundle, type AssessmentBundle } from "@/lib/data";
import { assessmentStats } from "@/lib/analytics";
import { analyse, generateFeedback, type EngineInput } from "./engine";
import { aiRewrite } from "./ai";
import { sendFeedbackNotification } from "@/lib/email";
import { audit } from "@/lib/audit";
import type { Assessment, Profile } from "@/lib/types";

/** Builds engine input for one student from the assessment bundle (+ earlier results in the course). */
export async function buildEngineInput(
  supabase: SupabaseClient,
  b: AssessmentBundle,
  studentId: string,
): Promise<EngineInput | null> {
  const result = b.results.find((r) => r.student_id === studentId);
  if (!result) return null;
  const stats = assessmentStats(b);
  const classQ: Record<string, number> = {};
  for (const q of stats.byQuestion) classQ[q.id] = q.avgPct;

  // Earlier assessments in the same course for trend context.
  const { data: earlier } = await supabase
    .from("assessments")
    .select("id, max_score, held_on, created_at")
    .eq("course_id", b.assessment.course_id)
    .neq("id", b.assessment.id);
  const thisDate = b.assessment.held_on ?? b.assessment.created_at;
  const prior = ((earlier ?? []) as Pick<Assessment, "id" | "max_score" | "held_on" | "created_at">[])
    .filter((a) => (a.held_on ?? a.created_at) < thisDate)
    .sort((x, y) => (x.held_on ?? x.created_at).localeCompare(y.held_on ?? y.created_at));
  let previous_pcts: number[] = [];
  if (prior.length) {
    const { data: priorResults } = await supabase
      .from("student_results")
      .select("assessment_id, total_score")
      .eq("student_id", studentId)
      .in(
        "assessment_id",
        prior.map((p) => p.id),
      );
    const byA = new Map((priorResults ?? []).map((r) => [r.assessment_id as string, Number(r.total_score)]));
    previous_pcts = prior
      .filter((p) => byA.has(p.id))
      .map((p) => Math.round((byA.get(p.id)! / Number(p.max_score)) * 1000) / 10);
  }

  return {
    assessment: b.assessment,
    questions: b.questions,
    clos: b.clos,
    total_score: result.total_score,
    answers: b.answers.filter((a) => a.result_id === result.id),
    class_question_avg: classQ,
    class_avg_pct: stats.count >= 3 ? stats.avg ?? undefined : undefined,
    previous_pcts,
  };
}

export interface GenerateSummary {
  generated: number;
  skippedPublished: number;
  noResult: number;
  aiUsed: number;
  aiFailed: number;
}

/**
 * Generates (or regenerates) draft feedback for the given students.
 * Published feedback is never silently overwritten unless `includePublished` is set.
 */
export async function generateForAssessment(
  supabase: SupabaseClient,
  actor: Profile,
  assessmentId: string,
  opts: { studentIds?: string[]; useAi: boolean; includePublished?: boolean },
): Promise<GenerateSummary> {
  const b = await loadAssessmentBundle(supabase, assessmentId);
  if (!b) throw new Error("Assessment not found");
  const targets = opts.studentIds ?? b.students.map((s) => s.id);
  const summary: GenerateSummary = { generated: 0, skippedPublished: 0, noResult: 0, aiUsed: 0, aiFailed: 0 };

  for (const studentId of targets) {
    const existing = b.feedback.find((f) => f.student_id === studentId);
    if (existing?.status === "published" && !opts.includePublished) {
      summary.skippedPublished++;
      continue;
    }
    const input = await buildEngineInput(supabase, b, studentId);
    if (!input) {
      summary.noResult++;
      continue;
    }
    const analysis = analyse(input);
    let fb = generateFeedback(analysis, b.assessment.title);
    let source: "rules" | "ai" = "rules";
    if (opts.useAi) {
      const ai = await aiRewrite(analysis, fb, { title: b.assessment.title, type: b.assessment.type }).catch((e) => {
        console.error("AI rewrite error", e);
        return null;
      });
      if (ai) {
        fb = ai.feedback;
        source = "ai";
        summary.aiUsed++;
      } else summary.aiFailed++;
    }

    const result = b.results.find((r) => r.student_id === studentId)!;
    const row = {
      assessment_id: b.assessment.id,
      student_id: studentId,
      result_id: result.id,
      status: "draft" as const,
      source,
      overall_summary: fb.overall_summary,
      strengths: fb.strengths,
      improvements: fb.improvements,
      encouragement: fb.encouragement,
      generated_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      approved_by: null,
      approved_at: null,
      published_at: null,
    };
    const { data: saved, error } = await supabase
      .from("feedback")
      .upsert(row, { onConflict: "assessment_id,student_id" })
      .select("id")
      .single();
    if (error || !saved) throw new Error(`Saving feedback failed: ${error?.message}`);

    await supabase.from("feedback_recommendations").delete().eq("feedback_id", saved.id);
    if (fb.recommendations.length) {
      const { error: recErr } = await supabase.from("feedback_recommendations").insert(
        fb.recommendations.map((r, i) => ({ feedback_id: saved.id, position: i, text: r.text, category: r.category })),
      );
      if (recErr) throw new Error(`Saving recommendations failed: ${recErr.message}`);
    }
    summary.generated++;
  }

  await audit(supabase, actor.id, "feedback.generated", "assessment", assessmentId, { ...summary, useAi: opts.useAi });
  return summary;
}

/** Sends (or re-sends) the email notification for a published feedback and records the outcome. */
export async function notifyStudent(supabase: SupabaseClient, actor: Profile, feedbackId: string) {
  const { data } = await supabase
    .from("feedback")
    .select("id, status, student:profiles!feedback_student_id_fkey(id, email, full_name), assessment:assessments(title, course:courses(code))")
    .eq("id", feedbackId)
    .single();
  const fb = data as unknown as {
    id: string;
    status: string;
    student: { id: string; email: string; full_name: string };
    assessment: { title: string; course: { code: string } };
  } | null;
  if (!fb) throw new Error("Feedback not found");
  if (fb.status !== "published") throw new Error("Only published feedback can be notified");

  const result = await sendFeedbackNotification({
    to: fb.student.email,
    studentName: fb.student.full_name.split(" ")[0] ?? "",
    courseCode: fb.assessment.course.code,
    assessmentTitle: fb.assessment.title,
    feedbackId: fb.id,
  });
  const { error } = await supabase.from("notifications").insert({
    feedback_id: fb.id,
    student_id: fb.student.id,
    recipient: fb.student.email,
    status: result.status,
    provider_message_id: result.providerId ?? null,
    error: result.error ?? null,
    created_by: actor.id,
    sent_at: result.status === "sent" ? new Date().toISOString() : null,
  });
  if (error) console.error("notification log failed", error.message);
  await audit(supabase, actor.id, "notification.email", "feedback", fb.id, { status: result.status });
  return result;
}

/** Publishes approved feedback and emails each student. Returns counts. */
export async function publishFeedback(supabase: SupabaseClient, actor: Profile, feedbackIds: string[]) {
  const counts = { published: 0, notApproved: 0, emailed: 0, emailFailed: 0, emailSkipped: 0 };
  for (const id of feedbackIds) {
    const { data, error } = await supabase
      .from("feedback")
      .update({ status: "published", published_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("status", "approved")
      .select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) {
      counts.notApproved++;
      continue;
    }
    counts.published++;
    await audit(supabase, actor.id, "feedback.published", "feedback", id);
    const r = await notifyStudent(supabase, actor, id);
    if (r.status === "sent") counts.emailed++;
    else if (r.status === "skipped") counts.emailSkipped++;
    else counts.emailFailed++;
  }
  return counts;
}
