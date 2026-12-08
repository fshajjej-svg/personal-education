import Link from "next/link";
import { notFound } from "next/navigation";
import { requireInstructor } from "@/lib/auth";
import { loadQuestions, type QuestionWithClos } from "@/lib/data";
import { Badge, Card, Empty, Notice, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { AssessmentFields } from "@/components/assessment-fields";
import { deleteAssessment, deleteQuestion, saveQuestion, updateAssessment } from "@/app/instructor/actions";
import { ASSESSMENT_TYPE_LABELS, type Assessment, type Clo } from "@/lib/types";

function QuestionForm({ assessmentId, clos, q, nextNumber }: { assessmentId: string; clos: Clo[]; q?: QuestionWithClos; nextNumber: number }) {
  return (
    <form action={saveQuestion} className="space-y-3">
      <input type="hidden" name="assessment_id" value={assessmentId} />
      {q && <input type="hidden" name="id" value={q.id} />}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div><label className="label">No.</label><input className="input" type="number" min="1" name="number" defaultValue={q?.number ?? nextNumber} required /></div>
        <div><label className="label">Marks</label><input className="input" type="number" step="0.25" min="0.25" name="max_score" defaultValue={q ? q.max_score : ""} required /></div>
        <div className="col-span-2"><label className="label">Topic</label><input className="input" name="topic" defaultValue={q?.topic} placeholder="Binary search trees" /></div>
      </div>
      <div><label className="label">Question / criterion</label><textarea className="input" name="prompt" rows={2} defaultValue={q?.prompt} /></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label">Correct answer / model solution</label><textarea className="input" name="correct_answer" rows={2} defaultValue={q?.correct_answer} /></div>
        <div><label className="label">Common mistakes / misconceptions</label><textarea className="input" name="common_mistakes" rows={2} defaultValue={q?.common_mistakes} /></div>
      </div>
      <div><label className="label">Lecture / resource reference</label><input className="input" name="lecture_reference" defaultValue={q?.lecture_reference} placeholder="Lecture 5 (Trees), Textbook §6.2" /></div>
      <fieldset>
        <legend className="label">Mapped CLOs</legend>
        {clos.length === 0 ? (
          <p className="text-xs text-slate-500">Define CLOs on the course page to map questions.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {clos.map((c) => (
              <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50" title={c.description}>
                <input type="checkbox" name="clo_ids" value={c.id} defaultChecked={q?.clo_ids.includes(c.id)} />
                {c.code}
              </label>
            ))}
          </div>
        )}
      </fieldset>
      <SubmitButton className={q ? "btn-secondary" : "btn-primary"}>{q ? "Save question" : "Add question"}</SubmitButton>
    </form>
  );
}

export default async function AssessmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ assessmentId: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { assessmentId } = await params;
  const sp = await searchParams;
  const { supabase } = await requireInstructor();
  const { data } = await supabase.from("assessments").select("*, course:courses(id, code, title)").eq("id", assessmentId).maybeSingle();
  if (!data) notFound();
  const a = data as Assessment & { course: { id: string; code: string; title: string } };
  const [questions, { data: closData }] = await Promise.all([
    loadQuestions(supabase, assessmentId),
    supabase.from("clos").select("*").eq("course_id", a.course_id).order("code"),
  ]);
  const clos = (closData ?? []) as Clo[];
  const cloById = new Map(clos.map((c) => [c.id, c]));
  const qTotal = questions.reduce((s, q) => s + q.max_score, 0);
  const unmapped = questions.filter((q) => q.clo_ids.length === 0).length;

  return (
    <>
      <PageHeader
        back={{ href: `/instructor/courses/${a.course.id}`, label: a.course.code }}
        title={a.title}
        subtitle={`${ASSESSMENT_TYPE_LABELS[a.type]} · ${a.course.code} · out of ${Number(a.max_score)}`}
        actions={
          <>
            <Link href={`/instructor/assessments/${assessmentId}/grades`} className="btn-primary">Enter grades →</Link>
            <Link href={`/instructor/assessments/${assessmentId}/feedback`} className="btn-secondary">Feedback</Link>
          </>
        }
      />
      <Notice searchParams={sp} />
      {questions.length > 0 && Math.abs(qTotal - Number(a.max_score)) > 0.001 && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Question marks add up to {qTotal}, but the assessment maximum is {Number(a.max_score)}. Adjust one so percentages are accurate.
        </div>
      )}
      {unmapped > 0 && clos.length > 0 && (
        <div className="mb-4 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
          {unmapped} question(s) are not mapped to any CLO and won&apos;t count towards CLO achievement.
        </div>
      )}
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card title={`Questions / criteria (${questions.length})`} actions={<span className="text-sm text-slate-500">Total marks: {qTotal}</span>}>
            {questions.length === 0 && (
              <Empty>No questions yet. Add questions or rubric criteria to get per-question and CLO-level feedback, or grade with a single total score.</Empty>
            )}
            <ul className="divide-y divide-slate-100">
              {questions.map((q) => (
                <li key={q.id} className="py-3">
                  <details>
                    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2">
                      <span className="flex h-7 w-9 items-center justify-center rounded-md bg-slate-100 text-xs font-semibold">Q{q.number}</span>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{q.topic || q.prompt || "Untitled"}</span>
                      {q.clo_ids.map((id) => <Badge key={id} tone="brand">{cloById.get(id)?.code}</Badge>)}
                      <span className="text-xs text-slate-500">{q.max_score} marks</span>
                    </summary>
                    <div className="mt-4 rounded-lg bg-slate-50 p-4">
                      <QuestionForm assessmentId={assessmentId} clos={clos} q={q} nextNumber={q.number} />
                      <form action={deleteQuestion} className="mt-3">
                        <input type="hidden" name="assessment_id" value={assessmentId} />
                        <input type="hidden" name="id" value={q.id} />
                        <SubmitButton className="btn-danger btn-sm" confirm={`Delete Q${q.number}? Scores for it will be removed.`}>Delete question</SubmitButton>
                      </form>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Add question / criterion">
            <QuestionForm assessmentId={assessmentId} clos={clos} nextNumber={(questions.at(-1)?.number ?? 0) + 1} />
          </Card>
        </div>
        <div className="space-y-6">
          <Card title="Settings">
            <form action={updateAssessment} className="space-y-3">
              <input type="hidden" name="id" value={a.id} />
              <input type="hidden" name="course_id" value={a.course_id} />
              <AssessmentFields a={a} />
              <SubmitButton className="btn-secondary">Save settings</SubmitButton>
            </form>
          </Card>
          <Card title="CLO coverage">
            {clos.length === 0 ? <Empty>No CLOs defined for this course.</Empty> : (
              <ul className="space-y-2 text-sm">
                {clos.map((c) => {
                  const qs = questions.filter((q) => q.clo_ids.includes(c.id));
                  return (
                    <li key={c.id} className="flex items-start justify-between gap-2">
                      <span><Badge tone={qs.length ? "brand" : "slate"}>{c.code}</Badge> <span className="text-slate-600">{c.description}</span></span>
                      <span className="whitespace-nowrap text-xs text-slate-500">{qs.length ? qs.map((q) => `Q${q.number}`).join(", ") : "not assessed"}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          <Card title="Danger zone">
            <form action={deleteAssessment}>
              <input type="hidden" name="id" value={a.id} />
              <SubmitButton className="btn-danger" confirm={`Permanently delete "${a.title}" with all grades and feedback? This cannot be undone.`}>Delete assessment</SubmitButton>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}
