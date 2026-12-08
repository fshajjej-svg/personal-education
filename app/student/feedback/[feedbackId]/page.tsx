import { notFound } from "next/navigation";
import { requireStudent } from "@/lib/auth";
import { loadQuestions } from "@/lib/data";
import { analyse } from "@/lib/feedback/engine";
import { Card, PageHeader } from "@/components/ui";
import { CloBreakdown, QuestionBreakdown, ScoreRing } from "@/components/feedback-breakdown";
import { ASSESSMENT_TYPE_LABELS, type Assessment, type Clo, type Feedback, type Recommendation, type StudentAnswer } from "@/lib/types";
import { fmtDate } from "@/lib/format";

export default async function StudentFeedbackPage({ params }: { params: Promise<{ feedbackId: string }> }) {
  const { feedbackId } = await params;
  const { profile, supabase } = await requireStudent();
  // RLS: only the student's own *published* feedback is returned.
  const { data } = await supabase
    .from("feedback")
    .select("*, assessment:assessments(*, course:courses(code, title)), result:student_results(id, total_score)")
    .eq("id", feedbackId)
    .eq("student_id", profile.id)
    .eq("status", "published")
    .maybeSingle();
  if (!data) notFound();
  const f = data as Feedback & {
    assessment: Assessment & { course: { code: string; title: string } };
    result: { id: string; total_score: number };
  };

  await supabase.rpc("mark_feedback_viewed", { fid: f.id });

  const [questions, { data: closData }, { data: answersData }, { data: recsData }] = await Promise.all([
    loadQuestions(supabase, f.assessment_id),
    supabase.from("clos").select("*").eq("course_id", f.assessment.course_id),
    supabase.from("student_answers").select("*").eq("result_id", f.result.id),
    supabase.from("feedback_recommendations").select("*").eq("feedback_id", f.id).order("position"),
  ]);
  const analysis = analyse({
    assessment: {
      title: f.assessment.title,
      type: f.assessment.type,
      max_score: Number(f.assessment.max_score),
      pass_threshold: Number(f.assessment.pass_threshold),
      clo_target: Number(f.assessment.clo_target),
    },
    questions,
    clos: (closData ?? []) as Clo[],
    total_score: Number(f.result.total_score),
    answers: ((answersData ?? []) as StudentAnswer[]).map((a) => ({ ...a, score: Number(a.score) })),
  });
  const recs = (recsData ?? []) as Recommendation[];

  return (
    <>
      <PageHeader
        back={{ href: "/student/feedback", label: "Feedback history" }}
        title={f.assessment.title}
        subtitle={`${f.assessment.course.code} — ${f.assessment.course.title} · ${ASSESSMENT_TYPE_LABELS[f.assessment.type]} · ${fmtDate(f.assessment.held_on ?? f.published_at)}`}
      />
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <div className="flex flex-col items-center gap-5 sm:flex-row">
              <ScoreRing pct={analysis.pct} label={`${analysis.total_score}/${analysis.max_score}`} />
              <div>
                <h2 className="mb-1">Overall performance</h2>
                <p className="text-sm leading-relaxed text-slate-700">{f.overall_summary}</p>
              </div>
            </div>
          </Card>
          <div className="grid gap-6 md:grid-cols-2">
            <Card title="✓ Strengths" className="border-emerald-200">
              {f.strengths.length ? (
                <ul className="list-disc space-y-2 pl-5 text-sm text-slate-700">{f.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul>
              ) : <p className="text-sm text-slate-500">Keep working — strengths will show as you reach higher marks on specific topics.</p>}
            </Card>
            <Card title="△ Areas for improvement" className="border-amber-200">
              {f.improvements.length ? (
                <ul className="list-disc space-y-2 pl-5 text-sm text-slate-700">{f.improvements.map((s, i) => <li key={i}>{s}</li>)}</ul>
              ) : <p className="text-sm text-slate-500">No specific gaps were identified on this assessment.</p>}
            </Card>
          </div>
          <Card title="Recommendations">
            <ol className="space-y-3">
              {recs.map((r, i) => (
                <li key={r.id} className="flex gap-3 text-sm">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">{i + 1}</span>
                  <span className="text-slate-700">{r.text}</span>
                </li>
              ))}
            </ol>
          </Card>
          {f.encouragement && (
            <div className="rounded-xl bg-gradient-to-r from-brand-600 to-sky-500 p-5 text-white shadow-sm">
              <p className="text-sm font-medium leading-relaxed">{f.encouragement}</p>
            </div>
          )}
        </div>
        <div className="space-y-6">
          <Card title="Learning outcomes"><CloBreakdown analysis={analysis} /></Card>
          <Card title="Question by question"><QuestionBreakdown analysis={analysis} showClass={false} /></Card>
        </div>
      </div>
    </>
  );
}
