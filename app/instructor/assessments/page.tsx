import Link from "next/link";
import { requireInstructor } from "@/lib/auth";
import { Card, Empty, Notice, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { AssessmentFields } from "@/components/assessment-fields";
import { createAssessment } from "@/app/instructor/actions";
import { ASSESSMENT_TYPE_LABELS, type Assessment, type Course } from "@/lib/types";
import { fmtDate } from "@/lib/format";

export const metadata = { title: "Assessments" };

export default async function AssessmentsPage({ searchParams }: { searchParams: Promise<{ notice?: string; error?: string; course?: string }> }) {
  const sp = await searchParams;
  const { profile, supabase } = await requireInstructor();
  const { data: coursesData } = await supabase.from("courses").select("*").eq("instructor_id", profile.id).order("code");
  const courses = (coursesData ?? []) as Course[];
  let query = supabase
    .from("assessments")
    .select("*, assessment_questions(count), student_results(count)")
    .in("course_id", courses.map((c) => c.id))
    .order("held_on", { ascending: false, nullsFirst: true });
  if (sp.course) query = query.eq("course_id", sp.course);
  const { data } = courses.length ? await query : { data: [] };
  const assessments = (data ?? []) as (Assessment & { assessment_questions: { count: number }[]; student_results: { count: number }[] })[];
  const cById = new Map(courses.map((c) => [c.id, c]));

  return (
    <>
      <PageHeader title="Assessments" subtitle="Quizzes, exams, assignments, projects, practical and lab assessments" />
      <Notice searchParams={sp} />
      <div className="grid gap-6 xl:grid-cols-3">
        <Card
          className="xl:col-span-2"
          title="All assessments"
          actions={
            <form className="flex gap-2">
              <select name="course" defaultValue={sp.course ?? ""} className="input">
                <option value="">All courses</option>
                {courses.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
              </select>
              <button className="btn-secondary">Filter</button>
            </form>
          }
        >
          {assessments.length === 0 ? (
            <Empty>No assessments yet.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr><th>Title</th><th>Course</th><th>Type</th><th>Date</th><th>Questions</th><th>Graded</th><th /></tr></thead>
                <tbody>
                  {assessments.map((a) => (
                    <tr key={a.id}>
                      <td><Link className="link" href={`/instructor/assessments/${a.id}`}>{a.title}</Link></td>
                      <td>{cById.get(a.course_id)?.code}</td>
                      <td>{ASSESSMENT_TYPE_LABELS[a.type]}</td>
                      <td>{fmtDate(a.held_on)}</td>
                      <td>{a.assessment_questions[0]?.count ?? 0}</td>
                      <td>{a.student_results[0]?.count ?? 0}</td>
                      <td className="whitespace-nowrap text-right">
                        <Link className="link mr-3 text-xs" href={`/instructor/assessments/${a.id}/grades`}>Grades</Link>
                        <Link className="link text-xs" href={`/instructor/assessments/${a.id}/feedback`}>Feedback</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="New assessment">
          {courses.length === 0 ? (
            <Empty><Link className="link" href="/instructor/courses">Create a course</Link> first.</Empty>
          ) : (
            <form action={createAssessment} className="space-y-3">
              <div>
                <label className="label">Course</label>
                <select className="input" name="course_id" defaultValue={sp.course ?? courses[0].id} required>
                  {courses.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.title}</option>)}
                </select>
              </div>
              <AssessmentFields />
              <SubmitButton>Create assessment</SubmitButton>
            </form>
          )}
        </Card>
      </div>
    </>
  );
}
