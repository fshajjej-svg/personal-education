import Link from "next/link";
import { notFound } from "next/navigation";
import { requireInstructor } from "@/lib/auth";
import { loadAssessmentBundle } from "@/lib/data";
import { buildEngineInput } from "@/lib/feedback/service";
import { analyse } from "@/lib/feedback/engine";
import { Badge, Card, Notice, PageHeader, StatusBadge } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { CloBreakdown, QuestionBreakdown, ScoreRing } from "@/components/feedback-breakdown";
import { generateFeedbackAction, publishOne, resendNotification, saveFeedback, unpublish } from "@/app/instructor/actions";
import { fmtDateTime } from "@/lib/format";
import { integrations } from "@/lib/env";
import type { Feedback, Notification, Recommendation } from "@/lib/types";

export default async function FeedbackEditor({
  params,
  searchParams,
}: {
  params: Promise<{ feedbackId: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { feedbackId } = await params;
  const sp = await searchParams;
  const { supabase } = await requireInstructor();
  const { data } = await supabase.from("feedback").select("*").eq("id", feedbackId).maybeSingle();
  if (!data) notFound();
  const f = data as Feedback;
  const b = await loadAssessmentBundle(supabase, f.assessment_id);
  if (!b) notFound();
  const student = b.students.find((s) => s.id === f.student_id);
  const [{ data: recs }, { data: notifs }, input] = await Promise.all([
    supabase.from("feedback_recommendations").select("*").eq("feedback_id", f.id).order("position"),
    supabase.from("notifications").select("*").eq("feedback_id", f.id).order("created_at", { ascending: false }),
    buildEngineInput(supabase, b, f.student_id),
  ]);
  const analysis = input ? analyse(input) : null;
  const recommendations = (recs ?? []) as Recommendation[];
  const notifications = (notifs ?? []) as Notification[];
  const path = `/instructor/feedback/${f.id}`;
  const locked = f.status === "published";

  return (
    <>
      <PageHeader
        back={{ href: `/instructor/assessments/${b.assessment.id}/feedback`, label: `${b.assessment.title} feedback` }}
        title={student?.full_name ?? "Student"}
        subtitle={<>{student?.email} · {b.course.code} · {b.assessment.title}</>}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={f.status} />
            {f.source === "ai" && <Badge tone="brand">AI-assisted draft</Badge>}
          </div>
        }
      />
      <Notice searchParams={sp} />
      {f.source === "ai" && f.status === "draft" && (
        <div className="mb-4 rounded-lg border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-700">
          This draft was worded with AI from the student&apos;s actual results. Check it against the data on the right before approving.
        </div>
      )}
      <div className="grid gap-6 xl:grid-cols-5">
        <div className="space-y-6 xl:col-span-3">
          <Card title="Feedback report">
            <form action={saveFeedback} className="space-y-4">
              <input type="hidden" name="id" value={f.id} />
              <div>
                <label className="label" htmlFor="overall_summary">1. Overall performance</label>
                <textarea className="input" id="overall_summary" name="overall_summary" rows={4} defaultValue={f.overall_summary} required />
              </div>
              <div>
                <label className="label" htmlFor="strengths">2. Strengths <span className="font-normal text-slate-400">(one per line)</span></label>
                <textarea className="input" id="strengths" name="strengths" rows={4} defaultValue={f.strengths.join("\n")} />
              </div>
              <div>
                <label className="label" htmlFor="improvements">3. Areas for improvement <span className="font-normal text-slate-400">(one per line)</span></label>
                <textarea className="input" id="improvements" name="improvements" rows={5} defaultValue={f.improvements.join("\n")} />
              </div>
              <div>
                <label className="label" htmlFor="recommendations">4. Recommendations <span className="font-normal text-slate-400">(one per line)</span></label>
                <textarea className="input" id="recommendations" name="recommendations" rows={5} defaultValue={recommendations.map((r) => r.text).join("\n")} />
              </div>
              <div>
                <label className="label" htmlFor="encouragement">5. Encouraging message</label>
                <textarea className="input" id="encouragement" name="encouragement" rows={2} defaultValue={f.encouragement} />
              </div>
              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                {locked ? (
                  <SubmitButton name="intent" value="save" confirm="This feedback is already published. Save changes the student will see?">Save changes (published)</SubmitButton>
                ) : (
                  <>
                    <SubmitButton name="intent" value="approve">Save &amp; approve</SubmitButton>
                    <SubmitButton name="intent" value="save" className="btn-secondary">Save as draft</SubmitButton>
                  </>
                )}
              </div>
            </form>
          </Card>

          <Card title="Publication">
            <div className="flex flex-wrap gap-2">
              {f.status === "approved" && (
                <form action={publishOne}>
                  <input type="hidden" name="id" value={f.id} />
                  <SubmitButton pendingText="Publishing…" confirm="Publish this feedback and email the student?">Publish &amp; notify student</SubmitButton>
                </form>
              )}
              {f.status === "draft" && <p className="text-sm text-slate-500">Approve the report to enable publishing.</p>}
              {locked && (
                <>
                  <form action={resendNotification}>
                    <input type="hidden" name="id" value={f.id} />
                    <input type="hidden" name="return_to" value={path} />
                    <SubmitButton className="btn-secondary" pendingText="Sending…">Resend notification</SubmitButton>
                  </form>
                  <form action={unpublish}>
                    <input type="hidden" name="id" value={f.id} />
                    <SubmitButton className="btn-danger" confirm="Withdraw this feedback? The student will no longer be able to see it.">Withdraw</SubmitButton>
                  </form>
                </>
              )}
              <form action={generateFeedbackAction} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="assessment_id" value={b.assessment.id} />
                <input type="hidden" name="student_id" value={f.student_id} />
                <input type="hidden" name="include_published" value="1" />
                <input type="hidden" name="return_to" value={path} />
                {integrations.ai() && <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="use_ai" /> AI</label>}
                <SubmitButton className="btn-secondary" pendingText="Regenerating…" confirm={`Regenerate from current grades? Your edits will be replaced${locked ? " and the report will be unpublished until you approve and publish it again" : ""}.`}>
                  Regenerate
                </SubmitButton>
              </form>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              <div><dt className="text-xs text-slate-500">Generated</dt><dd>{fmtDateTime(f.generated_at)}</dd></div>
              <div><dt className="text-xs text-slate-500">Approved</dt><dd>{fmtDateTime(f.approved_at)}</dd></div>
              <div><dt className="text-xs text-slate-500">Published</dt><dd>{fmtDateTime(f.published_at)}</dd></div>
              <div><dt className="text-xs text-slate-500">Student opened</dt><dd>{f.first_viewed_at ? `${fmtDateTime(f.first_viewed_at)} (${f.view_count}×)` : "Not yet"}</dd></div>
            </dl>
            {notifications.length > 0 && (
              <div className="mt-4 overflow-x-auto">
                <h3 className="mb-2 text-sm">Notification history</h3>
                <table className="table">
                  <thead><tr><th>When</th><th>To</th><th>Status</th><th>Detail</th></tr></thead>
                  <tbody>
                    {notifications.map((n) => (
                      <tr key={n.id}><td>{fmtDateTime(n.created_at)}</td><td>{n.recipient}</td><td><StatusBadge status={n.status} /></td><td className="text-xs text-slate-500">{n.error ?? "Delivered to email provider"}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-6 xl:col-span-2">
          {analysis ? (
            <>
              <Card title="Assessment data">
                <div className="flex items-center gap-4">
                  <ScoreRing pct={analysis.pct} label={`${analysis.total_score}/${analysis.max_score}`} />
                  <dl className="space-y-1 text-sm">
                    <div><dt className="inline text-slate-500">Result: </dt><dd className="inline font-medium">{analysis.passed ? "Pass" : "Below pass threshold"}</dd></div>
                    <div><dt className="inline text-slate-500">Class average: </dt><dd className="inline">{analysis.class_avg_pct ?? "—"}%</dd></div>
                    <div><dt className="inline text-slate-500">Previous assessment: </dt><dd className="inline">{analysis.previous_pct === null ? "—" : `${analysis.previous_pct}%`}</dd></div>
                  </dl>
                </div>
              </Card>
              <Card title="CLO achievement"><CloBreakdown analysis={analysis} /></Card>
              <Card title="Per-question results"><QuestionBreakdown analysis={analysis} /></Card>
            </>
          ) : (
            <Card><p className="text-sm text-slate-500">No result found for this student.</p></Card>
          )}
          <Link href={`/instructor/analytics?course=${b.course.id}&student=${f.student_id}`} className="link text-sm">View this student&apos;s progress →</Link>
        </div>
      </div>
    </>
  );
}
