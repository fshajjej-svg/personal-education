import Link from "next/link";
import { requireInstructor } from "@/lib/auth";
import { Badge, Card, Empty, PageHeader, Progress, Stat, toneForPct } from "@/components/ui";
import { ASSESSMENT_TYPE_LABELS, type Assessment, type Course } from "@/lib/types";
import { fmtDate } from "@/lib/format";
import { integrations } from "@/lib/env";

export const metadata = { title: "Instructor dashboard" };

export default async function InstructorDashboard() {
  const { profile, supabase } = await requireInstructor();
  const { data: coursesData } = await supabase.from("courses").select("*").eq("instructor_id", profile.id);
  const courses = (coursesData ?? []) as Course[];
  const courseIds = courses.map((c) => c.id);

  const [assessRes, enrolRes, feedbackRes, resultsRes] = courseIds.length
    ? await Promise.all([
        supabase.from("assessments").select("*").in("course_id", courseIds).order("created_at", { ascending: false }),
        supabase.from("course_students").select("course_id, student_id").in("course_id", courseIds),
        supabase.from("feedback").select("id, status, view_count, assessment_id"),
        supabase.from("student_results").select("assessment_id, student_id, total_score, student:profiles(full_name)"),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];

  const assessments = (assessRes.data ?? []) as Assessment[];
  const feedback = (feedbackRes.data ?? []) as { id: string; status: string; view_count: number; assessment_id: string }[];
  const results = (resultsRes.data ?? []) as unknown as { assessment_id: string; student_id: string; total_score: number; student: { full_name: string } }[];
  const students = new Set((enrolRes.data ?? []).map((r) => r.student_id as string));
  const published = feedback.filter((f) => f.status === "published");
  const viewed = published.filter((f) => f.view_count > 0);
  const pending = feedback.filter((f) => f.status !== "published").length;
  const aById = new Map(assessments.map((a) => [a.id, a]));
  const cById = new Map(courses.map((c) => [c.id, c]));

  // Students needing support: below pass threshold on their most recent graded assessment.
  const latest = new Map<string, { pct: number; a: Assessment; name: string }>();
  for (const r of results) {
    const a = aById.get(r.assessment_id);
    if (!a) continue;
    const pct = (Number(r.total_score) / Number(a.max_score)) * 100;
    const prev = latest.get(r.student_id);
    const date = a.held_on ?? a.created_at;
    if (!prev || (prev.a.held_on ?? prev.a.created_at) < date) latest.set(r.student_id, { pct, a, name: r.student.full_name });
  }
  const atRisk = [...latest.entries()].filter(([, v]) => v.pct < Number(v.a.pass_threshold)).sort((x, y) => x[1].pct - y[1].pct);

  return (
    <>
      <PageHeader
        title={`Welcome back${profile.full_name ? `, ${profile.full_name.split(" ")[0]}` : ""}`}
        subtitle="Overview of your courses, assessments and feedback delivery"
        actions={
          <>
            <Link href="/instructor/assessments" className="btn-primary">+ New assessment</Link>
            <Link href="/instructor/courses" className="btn-secondary">Manage courses</Link>
          </>
        }
      />
      {(!integrations.email() || !integrations.ai()) && (
        <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {!integrations.email() && <p><strong>Email notifications are not configured</strong> — set RESEND_API_KEY to email students when feedback is published.</p>}
          {!integrations.ai() && <p><strong>AI-assisted feedback is off</strong> — set OPENAI_API_KEY to enable it. Rule-based, data-grounded feedback works without it.</p>}
        </div>
      )}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Courses" value={courses.length} />
        <Stat label="Students" value={students.size} />
        <Stat label="Assessments" value={assessments.length} />
        <Stat label="Feedback awaiting review" value={pending} hint={`${published.length} published · ${viewed.length} viewed`} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card title="Recent assessments" className="xl:col-span-2">
          {assessments.length === 0 ? (
            <Empty>No assessments yet. Create a course, then add an assessment.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr><th>Assessment</th><th>Course</th><th>Graded</th><th className="w-40">Average</th><th>Feedback</th></tr>
                </thead>
                <tbody>
                  {assessments.slice(0, 8).map((a) => {
                    const rs = results.filter((r) => r.assessment_id === a.id);
                    const avg = rs.length ? rs.reduce((s, r) => s + Number(r.total_score), 0) / rs.length / Number(a.max_score) * 100 : null;
                    const fb = feedback.filter((f) => f.assessment_id === a.id);
                    const pub = fb.filter((f) => f.status === "published").length;
                    return (
                      <tr key={a.id}>
                        <td>
                          <Link href={`/instructor/assessments/${a.id}`} className="link">{a.title}</Link>
                          <div className="text-xs text-slate-500">{ASSESSMENT_TYPE_LABELS[a.type]} · {fmtDate(a.held_on)}</div>
                        </td>
                        <td className="text-slate-600">{cById.get(a.course_id)?.code}</td>
                        <td>{rs.length}</td>
                        <td>{avg === null ? "—" : <Progress value={avg} label={" "} />}</td>
                        <td>
                          <Link href={`/instructor/assessments/${a.id}/feedback`}>
                            <Badge tone={pub && pub === rs.length ? "green" : fb.length ? "amber" : "slate"}>{pub}/{rs.length} published</Badge>
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Students needing support">
          {atRisk.length === 0 ? (
            <Empty>No students are below the pass threshold on their latest assessment.</Empty>
          ) : (
            <ul className="space-y-3">
              {atRisk.slice(0, 8).map(([id, v]) => (
                <li key={id}>
                  <Link href={`/instructor/analytics?course=${v.a.course_id}&student=${id}`} className="block rounded-lg p-2 hover:bg-slate-50">
                    <div className="flex justify-between text-sm"><span className="font-medium">{v.name}</span><Badge tone={toneForPct(v.pct)}>{v.pct.toFixed(0)}%</Badge></div>
                    <p className="text-xs text-slate-500">{v.a.title} · {cById.get(v.a.course_id)?.code}</p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
