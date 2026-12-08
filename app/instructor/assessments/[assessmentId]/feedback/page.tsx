import Link from "next/link";
import { notFound } from "next/navigation";
import { requireInstructor } from "@/lib/auth";
import { loadAssessmentBundle } from "@/lib/data";
import { Badge, Card, Empty, Notice, PageHeader, Stat, StatusBadge, toneForPct } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { approveAll, generateFeedbackAction, publishAll, resendNotification } from "@/app/instructor/actions";
import { fmtDateTime } from "@/lib/format";
import { integrations } from "@/lib/env";
import type { Notification } from "@/lib/types";

export default async function AssessmentFeedbackPage({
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
  const fbIds = b.feedback.map((f) => f.id);
  const { data: notifData } = fbIds.length
    ? await supabase.from("notifications").select("*").in("feedback_id", fbIds).order("created_at", { ascending: false })
    : { data: [] };
  const latestNotif = new Map<string, Notification>();
  for (const n of (notifData ?? []) as Notification[]) if (!latestNotif.has(n.feedback_id)) latestNotif.set(n.feedback_id, n);

  const fbByStudent = new Map(b.feedback.map((f) => [f.student_id, f]));
  const resByStudent = new Map(b.results.map((r) => [r.student_id, r]));
  const counts = {
    draft: b.feedback.filter((f) => f.status === "draft").length,
    approved: b.feedback.filter((f) => f.status === "approved").length,
    published: b.feedback.filter((f) => f.status === "published").length,
    viewed: b.feedback.filter((f) => f.view_count > 0).length,
  };
  const aiOn = integrations.ai();
  const path = `/instructor/assessments/${assessmentId}/feedback`;

  return (
    <>
      <PageHeader
        back={{ href: `/instructor/assessments/${assessmentId}`, label: b.assessment.title }}
        title="Feedback"
        subtitle={`${b.course.code} · ${b.assessment.title}`}
        actions={<Link href={`/instructor/assessments/${assessmentId}/grades`} className="btn-secondary">Grades</Link>}
      />
      <Notice searchParams={sp} />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label="Graded" value={`${b.results.length}/${b.students.length}`} />
        <Stat label="Drafts" value={counts.draft} />
        <Stat label="Approved" value={counts.approved} />
        <Stat label="Published" value={counts.published} />
        <Stat label="Viewed by student" value={counts.viewed} hint={counts.published ? `${Math.round((counts.viewed / counts.published) * 100)}% of published` : undefined} />
      </div>

      <Card title="Workflow" className="mb-6">
        <div className="grid gap-4 md:grid-cols-3">
          <form action={generateFeedbackAction} className="space-y-2 rounded-lg border border-slate-200 p-4">
            <h3 className="text-sm">1. Generate drafts</h3>
            <p className="text-xs text-slate-500">Builds feedback from scores, question results, CLO mapping and your notes. Published reports are not overwritten.</p>
            <input type="hidden" name="assessment_id" value={assessmentId} />
            <label className={`flex items-center gap-2 text-sm ${aiOn ? "" : "text-slate-400"}`}>
              <input type="checkbox" name="use_ai" disabled={!aiOn} /> Polish wording with AI {aiOn ? "" : "(OPENAI_API_KEY not set)"}
            </label>
            <SubmitButton pendingText="Generating…" confirm={counts.draft + counts.approved > 0 ? "Regenerate drafts? Unpublished edits will be replaced." : undefined}>
              Generate for all graded students
            </SubmitButton>
          </form>
          <form action={approveAll} className="space-y-2 rounded-lg border border-slate-200 p-4">
            <h3 className="text-sm">2. Review &amp; approve</h3>
            <p className="text-xs text-slate-500">Open each report below to edit and approve it, or approve all drafts once you have reviewed them.</p>
            <input type="hidden" name="assessment_id" value={assessmentId} />
            <SubmitButton className="btn-secondary" confirm={`Approve all ${counts.draft} draft(s)? Make sure you have reviewed them.`}>Approve all drafts ({counts.draft})</SubmitButton>
          </form>
          <form action={publishAll} className="space-y-2 rounded-lg border border-slate-200 p-4">
            <h3 className="text-sm">3. Publish &amp; notify</h3>
            <p className="text-xs text-slate-500">Makes approved feedback visible to students and emails them a link (no grades in the email).</p>
            <input type="hidden" name="assessment_id" value={assessmentId} />
            <SubmitButton pendingText="Publishing…" confirm={`Publish ${counts.approved} approved report(s) and email the students?`}>Publish approved ({counts.approved})</SubmitButton>
          </form>
        </div>
      </Card>

      <Card title="Students">
        {b.students.length === 0 ? (
          <Empty>No students enrolled.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Student</th><th>Score</th><th>Feedback</th><th>Email</th><th>Viewed</th><th /></tr></thead>
              <tbody>
                {b.students.map((s) => {
                  const r = resByStudent.get(s.id);
                  const f = fbByStudent.get(s.id);
                  const n = f ? latestNotif.get(f.id) : undefined;
                  const stale = f && r && new Date(r.updated_at) > new Date(f.generated_at);
                  const pct = r ? (r.total_score / b.assessment.max_score) * 100 : null;
                  return (
                    <tr key={s.id}>
                      <td><div className="font-medium">{s.full_name}</div><div className="text-xs text-slate-500">{s.email}</div></td>
                      <td>{r ? <Badge tone={toneForPct(pct!, b.assessment.pass_threshold)}>{pct!.toFixed(0)}%</Badge> : <span className="text-xs text-slate-400">Not graded</span>}</td>
                      <td>
                        <div className="flex flex-wrap items-center gap-1">
                          <StatusBadge status={f?.status} />
                          {f?.source === "ai" && <Badge tone="brand">AI-assisted</Badge>}
                          {stale && <Badge tone="amber">Grades changed — regenerate</Badge>}
                        </div>
                      </td>
                      <td>{n ? <span title={n.error ?? ""}><StatusBadge status={n.status} /><div className="text-xs text-slate-400">{fmtDateTime(n.created_at)}</div></span> : <span className="text-xs text-slate-400">—</span>}</td>
                      <td className="text-xs">{f?.first_viewed_at ? <>{fmtDateTime(f.first_viewed_at)}<div className="text-slate-400">{f.view_count} view(s)</div></> : <span className="text-slate-400">—</span>}</td>
                      <td className="whitespace-nowrap text-right">
                        {f && <Link href={`/instructor/feedback/${f.id}`} className="btn-secondary btn-sm mr-2">{f.status === "draft" ? "Review" : "Open"}</Link>}
                        {f?.status === "published" && (
                          <form action={resendNotification} className="inline">
                            <input type="hidden" name="id" value={f.id} />
                            <input type="hidden" name="return_to" value={path} />
                            <SubmitButton className="btn-secondary btn-sm" pendingText="Sending…">Resend email</SubmitButton>
                          </form>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
