import Link from "next/link";
import { requireStudent } from "@/lib/auth";
import { dateOf, loadStudentFeedback, pctOf } from "@/lib/student-data";
import { Badge, Card, Empty, LineChart, PageHeader, Stat, toneForPct } from "@/components/ui";
import { ASSESSMENT_TYPE_LABELS } from "@/lib/types";
import { fmtDate } from "@/lib/format";

export const metadata = { title: "My dashboard" };

export default async function StudentDashboard() {
  const { profile, supabase } = await requireStudent();
  const items = await loadStudentFeedback(supabase, profile.id);
  const { data: enrol } = await supabase.from("course_students").select("course:courses(id, code, title, term)").eq("student_id", profile.id);
  const courses = ((enrol ?? []) as unknown as { course: { id: string; code: string; title: string; term: string } }[]).map((e) => e.course);
  const chrono = [...items].sort((a, b) => (dateOf(a) ?? "").localeCompare(dateOf(b) ?? ""));
  const pcts = chrono.map(pctOf).filter((p): p is number => p !== null);
  const avg = pcts.length ? pcts.reduce((s, x) => s + x, 0) / pcts.length : null;
  const unread = items.filter((f) => !f.first_viewed_at);
  const latest = pcts.at(-1);
  const prev = pcts.at(-2);

  return (
    <>
      <PageHeader title={`Hello, ${profile.full_name.split(" ")[0] || "there"}`} subtitle="Your results, feedback and progress" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Courses" value={courses.length} />
        <Stat label="Feedback received" value={items.length} hint={unread.length ? `${unread.length} new` : "All read"} />
        <Stat label="Average score" value={avg === null ? "—" : `${avg.toFixed(0)}%`} />
        <Stat
          label="Latest vs previous"
          value={latest === undefined ? "—" : `${latest.toFixed(0)}%`}
          hint={prev === undefined || latest === undefined ? undefined : `${latest - prev >= 0 ? "▲" : "▼"} ${Math.abs(latest - prev).toFixed(0)} pts`}
          tone={prev !== undefined && latest !== undefined ? (latest >= prev ? "green" : "red") : undefined}
        />
      </div>

      {unread.length > 0 && (
        <div className="mt-6 rounded-xl border border-brand-100 bg-brand-50 p-4">
          <p className="text-sm font-medium text-brand-700">You have {unread.length} new feedback report{unread.length > 1 ? "s" : ""}:</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {unread.map((f) => (
              <li key={f.id}><Link href={`/student/feedback/${f.id}`} className="btn-primary btn-sm">{f.assessment.course.code} · {f.assessment.title}</Link></li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card title="Progress across assessments" className="xl:col-span-2">
          {chrono.length < 1 ? <Empty>Your progress chart appears once feedback is published.</Empty> : (
            <LineChart points={chrono.filter((f) => pctOf(f) !== null).map((f) => ({ label: f.assessment.title, value: pctOf(f)! }))} target={60} />
          )}
        </Card>
        <Card title="My courses">
          {courses.length === 0 ? <Empty>You are not enrolled in any course yet.</Empty> : (
            <ul className="space-y-3">
              {courses.map((c) => {
                const cs = items.filter((f) => f.assessment.course.id === c.id).map(pctOf).filter((p): p is number => p !== null);
                const cavg = cs.length ? cs.reduce((s, x) => s + x, 0) / cs.length : null;
                return (
                  <li key={c.id} className="flex items-center justify-between gap-2">
                    <div><p className="text-sm font-medium">{c.code}</p><p className="text-xs text-slate-500">{c.title}</p></div>
                    {cavg === null ? <span className="text-xs text-slate-400">No results yet</span> : <Badge tone={toneForPct(cavg)}>{cavg.toFixed(0)}% avg</Badge>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Recent feedback" className="mt-6" actions={<Link href="/student/feedback" className="link text-sm">View all →</Link>}>
        {items.length === 0 ? <Empty>No feedback has been published for you yet. You&apos;ll get an email when it is.</Empty> : (
          <ul className="divide-y divide-slate-100">
            {items.slice(0, 5).map((f) => {
              const p = pctOf(f);
              return (
                <li key={f.id}>
                  <Link href={`/student/feedback/${f.id}`} className="flex items-center justify-between gap-3 py-3 hover:bg-slate-50">
                    <div>
                      <p className="text-sm font-medium">{f.assessment.title} {!f.first_viewed_at && <Badge tone="brand">New</Badge>}</p>
                      <p className="text-xs text-slate-500">{f.assessment.course.code} · {ASSESSMENT_TYPE_LABELS[f.assessment.type]} · {fmtDate(f.published_at)}</p>
                    </div>
                    {p !== null && <Badge tone={toneForPct(p, Number(f.assessment.pass_threshold))}>{p.toFixed(0)}%</Badge>}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
