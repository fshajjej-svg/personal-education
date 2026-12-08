import Link from "next/link";
import { notFound } from "next/navigation";
import { requireInstructor } from "@/lib/auth";
import { loadAssessmentBundle } from "@/lib/data";
import { Badge, Card, Empty, Notice, PageHeader, toneForPct } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { importGrades, saveGrades } from "@/app/instructor/actions";

export default async function GradesPage({
  params,
  searchParams,
}: {
  params: Promise<{ assessmentId: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { assessmentId } = await params;
  const sp = await searchParams;
  const { supabase } = await requireInstructor();
  const b = await loadAssessmentBundle(supabase, assessmentId);
  if (!b) notFound();
  const { assessment: a, questions, students, results, answers } = b;
  const resultByStudent = new Map(results.map((r) => [r.student_id, r]));
  const ans = new Map(answers.map((x) => [`${x.result_id}:${x.question_id}`, x]));
  const templateHeader = ["email", "student_number", ...(questions.length ? questions.flatMap((q) => [`Q${q.number}`]) : ["total"])].join(",");
  const templateRows = students.slice(0, 3).map((s) => [s.email, s.student_number ?? "", ...(questions.length ? questions.map(() => "") : [""])].join(","));
  const templateHref = `data:text/csv;charset=utf-8,${encodeURIComponent([templateHeader, ...templateRows].join("\n"))}`;

  return (
    <>
      <PageHeader
        back={{ href: `/instructor/assessments/${assessmentId}`, label: a.title }}
        title="Grade entry"
        subtitle={`${b.course.code} · ${a.title} · ${results.length}/${students.length} graded`}
        actions={<Link href={`/instructor/assessments/${assessmentId}/feedback`} className="btn-primary">Generate feedback →</Link>}
      />
      <Notice searchParams={sp} />
      <div className="grid gap-6 2xl:grid-cols-4">
        <Card title="Scores" className="2xl:col-span-3">
          {students.length === 0 ? (
            <Empty><Link className="link" href={`/instructor/courses/${b.course.id}/students`}>Enrol students</Link> before entering grades.</Empty>
          ) : (
            <form action={saveGrades}>
              <input type="hidden" name="assessment_id" value={assessmentId} />
              <div className="max-h-[70vh] overflow-auto rounded-lg border border-slate-200">
                <table className="table">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th className="sticky left-0 z-10 min-w-48 bg-slate-50">Student</th>
                      {questions.length ? (
                        questions.map((q) => (
                          <th key={q.id} className="min-w-20 text-center" title={q.topic}>Q{q.number}<div className="font-normal normal-case text-slate-400">/{q.max_score}</div></th>
                        ))
                      ) : (
                        <th className="text-center">Total<div className="font-normal normal-case text-slate-400">/{a.max_score}</div></th>
                      )}
                      <th className="text-center">Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {students.map((s) => {
                      const r = resultByStudent.get(s.id);
                      const pct = r ? (r.total_score / a.max_score) * 100 : null;
                      return (
                        <tr key={s.id}>
                          <td className="sticky left-0 bg-white">
                            <div className="font-medium">{s.full_name}</div>
                            <div className="text-xs text-slate-500">{s.student_number ?? s.email}</div>
                            {questions.length > 0 && (
                              <details className="mt-1">
                                <summary className="cursor-pointer text-xs text-brand-600">Marker notes</summary>
                                <div className="mt-2 space-y-1">
                                  {questions.map((q) => (
                                    <input
                                      key={q.id}
                                      className="input py-1 text-xs"
                                      name={`note_${s.id}_${q.id}`}
                                      placeholder={`Q${q.number} note (shown in feedback)`}
                                      defaultValue={r ? ans.get(`${r.id}:${q.id}`)?.note : ""}
                                      maxLength={1000}
                                    />
                                  ))}
                                </div>
                              </details>
                            )}
                          </td>
                          {questions.length ? (
                            questions.map((q) => (
                              <td key={q.id} className="text-center">
                                <input
                                  className="input w-20 px-2 text-center"
                                  type="number"
                                  step="0.25"
                                  min={0}
                                  max={q.max_score}
                                  name={`score_${s.id}_${q.id}`}
                                  defaultValue={r ? ans.get(`${r.id}:${q.id}`)?.score ?? "" : ""}
                                  aria-label={`${s.full_name} Q${q.number}`}
                                />
                              </td>
                            ))
                          ) : (
                            <td className="text-center">
                              <input className="input w-24 text-center" type="number" step="0.25" min={0} max={a.max_score} name={`total_${s.id}`} defaultValue={r?.total_score ?? ""} aria-label={`${s.full_name} total`} />
                            </td>
                          )}
                          <td className="whitespace-nowrap text-center">
                            {r ? <Badge tone={toneForPct(pct!, a.pass_threshold)}>{r.total_score} · {pct!.toFixed(0)}%</Badge> : <span className="text-xs text-slate-400">—</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 flex items-center gap-3">
                <SubmitButton pendingText="Saving…">Save grades</SubmitButton>
                <span className="text-xs text-slate-500">Blank rows are skipped. Totals are calculated from question scores.</span>
              </div>
            </form>
          )}
        </Card>
        <Card title="Import grades">
          <form action={importGrades} className="space-y-3">
            <input type="hidden" name="assessment_id" value={assessmentId} />
            <input className="input" type="file" name="file" accept=".csv,.xlsx" required />
            <SubmitButton pendingText="Importing…">Import CSV / Excel</SubmitButton>
          </form>
          <div className="mt-4 space-y-2 text-xs text-slate-500">
            <p>One row per student, matched by <code>email</code> or <code>student_number</code>.</p>
            {questions.length ? (
              <p>Score columns: {questions.map((q) => <code key={q.id} className="mr-1">Q{q.number}</code>)}. Optional <code>Q1_note</code> (marker note) and <code>Q1_response</code> (student response) columns.</p>
            ) : (
              <p>Use a <code>total</code> column (0–{a.max_score}).</p>
            )}
            <a className="link" href={templateHref} download={`grades-template.csv`}>Download template for this assessment</a>
          </div>
        </Card>
      </div>
    </>
  );
}
