/**
 * Data-grounded feedback engine.
 *
 * Everything in the generated report is derived from the student's actual
 * scores, answers, the question/CLO mapping and instructor-written question
 * metadata. Nothing is invented: if there is no evidence for a statement, the
 * statement is not produced.
 */

export interface EngineQuestion {
  id: string;
  number: number;
  prompt: string;
  topic: string;
  max_score: number;
  correct_answer: string;
  common_mistakes: string;
  lecture_reference: string;
  clo_ids: string[];
}

export interface EngineAnswer {
  question_id: string;
  score: number;
  response: string;
  is_correct: boolean | null;
  note: string;
}

export interface EngineClo {
  id: string;
  code: string;
  description: string;
}

export interface EngineInput {
  assessment: {
    title: string;
    type: string;
    max_score: number;
    pass_threshold: number;
    clo_target: number;
  };
  questions: EngineQuestion[];
  clos: EngineClo[];
  total_score: number;
  answers: EngineAnswer[];
  /** Class average percentage per question id (optional context). */
  class_question_avg?: Record<string, number>;
  /** Class average overall percentage (optional context). */
  class_avg_pct?: number;
  /** Student's percentage on earlier assessments in the same course, oldest first. */
  previous_pcts?: number[];
}

export interface QuestionAnalysis {
  question_id: string;
  number: number;
  topic: string;
  score: number;
  max_score: number;
  pct: number;
  correct: boolean;
  note: string;
  common_mistakes: string;
  lecture_reference: string;
  correct_answer: string;
  clo_codes: string[];
  class_avg_pct: number | null;
}

export interface CloAnalysis {
  clo_id: string;
  code: string;
  description: string;
  score: number;
  max_score: number;
  pct: number;
  achieved: boolean;
  question_numbers: number[];
}

export interface Analysis {
  total_score: number;
  max_score: number;
  pct: number;
  passed: boolean;
  band: "excellent" | "good" | "satisfactory" | "below_expectations";
  questions: QuestionAnalysis[];
  clos: CloAnalysis[];
  class_avg_pct: number | null;
  previous_pct: number | null;
  clo_target: number;
}

export interface GeneratedFeedback {
  overall_summary: string;
  strengths: string[];
  improvements: string[];
  recommendations: { text: string; category: string }[];
  encouragement: string;
}

const STRONG = 80; // % on a question/CLO considered a demonstrated strength
const WEAK = 50; // % on a question considered a gap

const r1 = (n: number) => Math.round(n * 10) / 10;
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const list = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

export function analyse(input: EngineInput): Analysis {
  const { assessment, questions, clos } = input;
  const answersByQ = new Map(input.answers.map((a) => [a.question_id, a]));
  const cloById = new Map(clos.map((c) => [c.id, c]));

  const qa: QuestionAnalysis[] = [...questions]
    .sort((a, b) => a.number - b.number)
    .map((q) => {
      const a = answersByQ.get(q.id);
      const score = a ? Math.min(Number(a.score), Number(q.max_score)) : 0;
      const p = (score / Number(q.max_score)) * 100;
      const correct = a?.is_correct ?? score >= Number(q.max_score);
      return {
        question_id: q.id,
        number: q.number,
        topic: q.topic.trim(),
        score,
        max_score: Number(q.max_score),
        pct: r1(p),
        correct,
        note: a?.note?.trim() ?? "",
        common_mistakes: q.common_mistakes.trim(),
        lecture_reference: q.lecture_reference.trim(),
        correct_answer: q.correct_answer.trim(),
        clo_codes: q.clo_ids.map((id) => cloById.get(id)?.code).filter((c): c is string => Boolean(c)),
        class_avg_pct: input.class_question_avg?.[q.id] ?? null,
      };
    });

  const cloAnalysis: CloAnalysis[] = clos
    .map((c) => {
      const mapped = questions.filter((q) => q.clo_ids.includes(c.id));
      if (mapped.length === 0) return null;
      const score = mapped.reduce((s, q) => s + (qa.find((x) => x.question_id === q.id)?.score ?? 0), 0);
      const max = mapped.reduce((s, q) => s + Number(q.max_score), 0);
      const p = max > 0 ? (score / max) * 100 : 0;
      return {
        clo_id: c.id,
        code: c.code,
        description: c.description,
        score: r1(score),
        max_score: max,
        pct: r1(p),
        achieved: p >= Number(assessment.clo_target),
        question_numbers: mapped.map((q) => q.number).sort((a, b) => a - b),
      };
    })
    .filter((x): x is CloAnalysis => x !== null)
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));

  const maxScore = Number(assessment.max_score);
  const total = Math.min(Number(input.total_score), maxScore);
  const p = r1((total / maxScore) * 100);
  const passed = p >= Number(assessment.pass_threshold);
  const bandName: Analysis["band"] =
    p >= 90 ? "excellent" : p >= 75 ? "good" : passed ? "satisfactory" : "below_expectations";

  const prev = input.previous_pcts?.length ? input.previous_pcts[input.previous_pcts.length - 1] : null;

  return {
    total_score: total,
    max_score: maxScore,
    pct: p,
    passed,
    band: bandName,
    questions: qa,
    clos: cloAnalysis,
    class_avg_pct: input.class_avg_pct ?? null,
    previous_pct: prev ?? null,
    clo_target: Number(assessment.clo_target),
  };
}

export function generateFeedback(analysis: Analysis, assessmentTitle: string): GeneratedFeedback {
  const { pct: p, questions, clos } = analysis;

  // ---- Overall performance ------------------------------------------------
  const parts: string[] = [
    `You scored ${fmt(analysis.total_score)} out of ${fmt(analysis.max_score)} (${fmt(p)}%) on ${assessmentTitle}.`,
  ];
  const bandText: Record<Analysis["band"], string> = {
    excellent: "This is an excellent result that shows a strong command of the material assessed.",
    good: "This is a good result that shows solid understanding of most of the material assessed.",
    satisfactory: "This meets the expected standard, with some areas that still need attention.",
    below_expectations: "This is below the expected standard for this assessment, and the areas below need focused review.",
  };
  parts.push(bandText[analysis.band]);
  if (analysis.class_avg_pct !== null) {
    const diff = r1(p - analysis.class_avg_pct);
    if (Math.abs(diff) < 2) parts.push(`Your score is in line with the class average (${fmt(analysis.class_avg_pct)}%).`);
    else
      parts.push(
        `Your score is ${fmt(Math.abs(diff))} percentage points ${diff > 0 ? "above" : "below"} the class average (${fmt(analysis.class_avg_pct)}%).`,
      );
  }
  if (clos.length > 0) {
    const achieved = clos.filter((c) => c.achieved).length;
    parts.push(`You met the target on ${achieved} of ${clos.length} course learning outcome${clos.length === 1 ? "" : "s"} assessed.`);
  }

  // ---- Strengths ------------------------------------------------------------
  const strengths: string[] = [];
  for (const c of clos.filter((c) => c.pct >= STRONG)) {
    strengths.push(`${c.code} – ${c.description}: ${fmt(c.pct)}% across question${c.question_numbers.length > 1 ? "s" : ""} ${list(c.question_numbers.map((n) => `Q${n}`))}.`);
  }
  const fullMarks = questions.filter((q) => q.score >= q.max_score);
  if (fullMarks.length > 0) {
    const topics = [...new Set(fullMarks.map((q) => q.topic).filter(Boolean))];
    strengths.push(
      `Full marks on ${list(fullMarks.map((q) => `Q${q.number}`))}` + (topics.length ? ` (${list(topics)}).` : "."),
    );
  }
  const aboveClass = questions.filter(
    (q) => q.class_avg_pct !== null && q.pct >= STRONG && q.pct - (q.class_avg_pct ?? 0) >= 20 && q.score < q.max_score,
  );
  for (const q of aboveClass.slice(0, 2)) {
    strengths.push(`Q${q.number}${q.topic ? ` (${q.topic})` : ""}: ${fmt(q.pct)}%, well above the class average of ${fmt(q.class_avg_pct!)}%.`);
  }

  // ---- Areas for improvement ------------------------------------------------
  const improvements: string[] = [];
  for (const c of clos.filter((c) => !c.achieved)) {
    improvements.push(
      `${c.code} – ${c.description}: ${fmt(c.pct)}%, below the ${fmt(analysis.clo_target)}% target for this outcome (${list(c.question_numbers.map((n) => `Q${n}`))}).`,
    );
  }
  const weak = questions.filter((q) => q.pct < WEAK).sort((a, b) => a.pct - b.pct);
  for (const q of weak) {
    let line = `Q${q.number}${q.topic ? ` (${q.topic})` : ""}: ${fmt(q.score)}/${fmt(q.max_score)}.`;
    if (q.note) line += ` Marker's note: ${q.note}`;
    else if (q.common_mistakes) line += ` A common mistake on this question: ${q.common_mistakes}`;
    improvements.push(line.trim());
  }
  const partial = questions.filter((q) => q.pct >= WEAK && q.pct < STRONG && q.note);
  for (const q of partial) {
    improvements.push(`Q${q.number}${q.topic ? ` (${q.topic})` : ""}: partially correct (${fmt(q.score)}/${fmt(q.max_score)}). Marker's note: ${q.note}`);
  }

  // ---- Recommendations -------------------------------------------------------
  const recommendations: { text: string; category: string }[] = [];
  const seen = new Set<string>();
  const push = (text: string, category: string) => {
    if (!seen.has(text)) {
      seen.add(text);
      recommendations.push({ text, category });
    }
  };
  const needsWork = questions.filter((q) => q.pct < STRONG).sort((a, b) => a.pct - b.pct);
  for (const q of needsWork) {
    if (q.lecture_reference) push(`Review ${q.lecture_reference}${q.topic ? ` on ${q.topic}` : ""} (related to Q${q.number}).`, "review");
  }
  for (const q of needsWork.filter((q) => q.pct < WEAK)) {
    if (q.correct_answer) push(`Compare your answer to Q${q.number} with the model solution: ${q.correct_answer}`, "practice");
    else if (q.topic) push(`Practise additional exercises on ${q.topic} until you can solve problems like Q${q.number} without help.`, "practice");
  }
  for (const c of clos.filter((c) => !c.achieved)) {
    push(
      `Revisit the material for ${c.code} (${c.description}) and re-attempt ${list(c.question_numbers.map((n) => `Q${n}`))}.`,
      "clo",
    );
  }
  if (!analysis.passed) push("Book a consultation during office hours to go through this assessment with your instructor.", "support");
  if (recommendations.length === 0) {
    const topics = [...new Set(questions.map((q) => q.topic).filter(Boolean))];
    push(
      topics.length
        ? `Keep consolidating ${list(topics.slice(0, 3))} by attempting more challenging problems ahead of the next assessment.`
        : "Keep up your current study routine and attempt more challenging problems ahead of the next assessment.",
      "extension",
    );
  }

  // ---- Encouragement -----------------------------------------------------------
  let encouragement: string;
  const prev = analysis.previous_pct;
  if (prev !== null && p - prev >= 5) {
    encouragement = `Your result improved from ${fmt(prev)}% on your previous assessment to ${fmt(p)}% — your effort is clearly paying off. Keep going!`;
  } else if (analysis.band === "excellent") {
    encouragement = "Outstanding work. Keep challenging yourself — you are well prepared for what comes next.";
  } else if (analysis.band === "good") {
    encouragement = "Well done. Focusing on the few areas above will help you move from good to excellent.";
  } else if (analysis.band === "satisfactory") {
    encouragement = "You have built a foundation to work from. Targeted review of the areas above will make a real difference next time.";
  } else {
    encouragement =
      "This result does not define your ability. Working through the recommendations step by step — and asking for help early — will help you improve on the next assessment.";
  }

  return {
    overall_summary: parts.join(" "),
    strengths,
    improvements,
    recommendations,
    encouragement,
  };
}
