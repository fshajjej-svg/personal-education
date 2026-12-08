import type { AssessmentBundle } from "@/lib/data";

export interface AssessmentStats {
  count: number;
  enrolled: number;
  avg: number | null;
  median: number | null;
  highest: number | null;
  lowest: number | null;
  passRate: number | null;
  distribution: { label: string; count: number }[];
  byQuestion: { id: string; number: number; topic: string; avgPct: number; fullMarksRate: number }[];
  byClo: { id: string; code: string; description: string; avgPct: number; achievementRate: number; questionCount: number }[];
  studentPcts: { studentId: string; pct: number; cloPcts: Record<string, number> }[];
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export const GRADE_BANDS = [
  { label: "90–100", min: 90, max: 101 },
  { label: "80–89", min: 80, max: 90 },
  { label: "70–79", min: 70, max: 80 },
  { label: "60–69", min: 60, max: 70 },
  { label: "50–59", min: 50, max: 60 },
  { label: "< 50", min: -1, max: 50 },
];

export function assessmentStats(b: AssessmentBundle, onlyStudentIds?: Set<string>): AssessmentStats {
  const results = onlyStudentIds ? b.results.filter((r) => onlyStudentIds.has(r.student_id)) : b.results;
  const pcts = results.map((r) => (r.total_score / b.assessment.max_score) * 100);
  const sorted = [...pcts].sort((x, y) => x - y);
  const answersByResult = new Map<string, Map<string, number>>();
  for (const a of b.answers) {
    if (!answersByResult.has(a.result_id)) answersByResult.set(a.result_id, new Map());
    answersByResult.get(a.result_id)!.set(a.question_id, a.score);
  }

  const byQuestion = b.questions.map((q) => {
    const scores = results.map((r) => answersByResult.get(r.id)?.get(q.id) ?? 0);
    const avg = scores.length ? scores.reduce((s, x) => s + x, 0) / scores.length : 0;
    return {
      id: q.id,
      number: q.number,
      topic: q.topic,
      avgPct: r1((avg / q.max_score) * 100),
      fullMarksRate: scores.length ? r1((scores.filter((s) => s >= q.max_score).length / scores.length) * 100) : 0,
    };
  });

  const studentPcts = results.map((r) => {
    const cloPcts: Record<string, number> = {};
    for (const c of b.clos) {
      const qs = b.questions.filter((q) => q.clo_ids.includes(c.id));
      if (!qs.length) continue;
      const max = qs.reduce((s, q) => s + q.max_score, 0);
      const got = qs.reduce((s, q) => s + (answersByResult.get(r.id)?.get(q.id) ?? 0), 0);
      cloPcts[c.id] = (got / max) * 100;
    }
    return { studentId: r.student_id, pct: r1((r.total_score / b.assessment.max_score) * 100), cloPcts };
  });

  const byClo = b.clos
    .map((c) => {
      const vals = studentPcts.map((s) => s.cloPcts[c.id]).filter((v): v is number => v !== undefined);
      const questionCount = b.questions.filter((q) => q.clo_ids.includes(c.id)).length;
      return {
        id: c.id,
        code: c.code,
        description: c.description,
        avgPct: vals.length ? r1(vals.reduce((s, x) => s + x, 0) / vals.length) : 0,
        achievementRate: vals.length ? r1((vals.filter((v) => v >= b.assessment.clo_target).length / vals.length) * 100) : 0,
        questionCount,
      };
    })
    .filter((c) => c.questionCount > 0);

  return {
    count: results.length,
    enrolled: b.students.length,
    avg: pcts.length ? r1(pcts.reduce((s, x) => s + x, 0) / pcts.length) : null,
    median: sorted.length
      ? r1(sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2)
      : null,
    highest: sorted.length ? r1(sorted[sorted.length - 1]) : null,
    lowest: sorted.length ? r1(sorted[0]) : null,
    passRate: pcts.length ? r1((pcts.filter((p) => p >= b.assessment.pass_threshold).length / pcts.length) * 100) : null,
    distribution: GRADE_BANDS.map((g) => ({ label: g.label, count: pcts.filter((p) => p >= g.min && p < g.max).length })),
    byQuestion,
    byClo,
    studentPcts,
  };
}
