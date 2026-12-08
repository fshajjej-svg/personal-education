import Link from "next/link";
import { requireInstructor } from "@/lib/auth";
import { Card, Empty, PageHeader, Progress } from "@/components/ui";
import type { Assessment, Course } from "@/lib/types";
import { fmtDate } from "@/lib/format";

export const metadata = { title: "Feedback" };

export default async function FeedbackOverview() {
  const { profile, supabase } = await requireInstructor();
  const { data: coursesData } = await supabase.from("courses").select("*").eq("instructor_id", profile.id);
  const courses = (coursesData ?? []) as Course[];
  const ids = courses.map((c) => c.id);
  const { data } = ids.length
    ? await supabase
        .from("assessments")
        .select("*, student_results(count), feedback(status, view_count)")
        .in("course_id", ids)
        .order("held_on", { ascending: false, nullsFirst: true })
    : { data: [] };
  const rows = (data ?? []) as (Assessment & { student_results: { count: number }[]; feedback: { status: string; view_count: number }[] })[];
  const cById = new Map(courses.map((c) => [c.id, c]));

  return (
    <>
      <PageHeader title="Feedback" subtitle="Generation, approval, publication and access tracking for every assessment" />
      <Card>
        {rows.length === 0 ? (
          <Empty>No assessments yet.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Assessment</th><th>Graded</th><th>Draft</th><th>Approved</th><th className="w-48">Published</th><th className="w-48">Viewed</th></tr></thead>
              <tbody>
                {rows.map((a) => {
                  const graded = a.student_results[0]?.count ?? 0;
                  const c = (s: string) => a.feedback.filter((f) => f.status === s).length;
                  const pub = c("published");
                  const viewed = a.feedback.filter((f) => f.status === "published" && f.view_count > 0).length;
                  return (
                    <tr key={a.id}>
                      <td>
                        <Link className="link" href={`/instructor/assessments/${a.id}/feedback`}>{a.title}</Link>
                        <div className="text-xs text-slate-500">{cById.get(a.course_id)?.code} · {fmtDate(a.held_on)}</div>
                      </td>
                      <td>{graded}</td>
                      <td>{c("draft")}</td>
                      <td>{c("approved")}</td>
                      <td>{graded ? <Progress value={(pub / graded) * 100} tone="green" label={`${pub}/${graded}`} /> : "—"}</td>
                      <td>{pub ? <Progress value={(viewed / pub) * 100} tone="blue" label={`${viewed}/${pub}`} /> : "—"}</td>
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
