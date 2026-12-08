import Link from "next/link";
import { requireStudent } from "@/lib/auth";
import { loadStudentFeedback, pctOf } from "@/lib/student-data";
import { Badge, Card, Empty, PageHeader, Progress, toneForPct } from "@/components/ui";
import { ASSESSMENT_TYPE_LABELS } from "@/lib/types";
import { fmtDate } from "@/lib/format";

export const metadata = { title: "Feedback history" };

export default async function FeedbackHistory({ searchParams }: { searchParams: Promise<{ course?: string }> }) {
  const sp = await searchParams;
  const { profile, supabase } = await requireStudent();
  const all = await loadStudentFeedback(supabase, profile.id);
  const courses = [...new Map(all.map((f) => [f.assessment.course.id, f.assessment.course])).values()];
  const items = sp.course ? all.filter((f) => f.assessment.course.id === sp.course) : all;

  return (
    <>
      <PageHeader title="Feedback history" subtitle="All published feedback for your assessments" />
      <Card
        actions={
          courses.length > 1 ? (
            <form className="flex gap-2">
              <select className="input" name="course" defaultValue={sp.course ?? ""}>
                <option value="">All courses</option>
                {courses.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
              </select>
              <button className="btn-secondary">Filter</button>
            </form>
          ) : undefined
        }
      >
        {items.length === 0 ? <Empty>No feedback yet.</Empty> : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Assessment</th><th>Course</th><th>Type</th><th>Published</th><th className="w-48">Result</th><th /></tr></thead>
              <tbody>
                {items.map((f) => {
                  const p = pctOf(f);
                  return (
                    <tr key={f.id}>
                      <td className="font-medium">{f.assessment.title} {!f.first_viewed_at && <Badge tone="brand">New</Badge>}</td>
                      <td>{f.assessment.course.code}</td>
                      <td>{ASSESSMENT_TYPE_LABELS[f.assessment.type]}</td>
                      <td>{fmtDate(f.published_at)}</td>
                      <td>{p === null ? "—" : <Progress value={p} tone={toneForPct(p, Number(f.assessment.pass_threshold))} label={`${f.result!.total_score}/${Number(f.assessment.max_score)}`} />}</td>
                      <td className="text-right"><Link className="btn-secondary btn-sm" href={`/student/feedback/${f.id}`}>Open</Link></td>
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
