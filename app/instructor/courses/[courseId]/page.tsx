import Link from "next/link";
import { notFound } from "next/navigation";
import { requireInstructor } from "@/lib/auth";
import { Badge, Card, Empty, Notice, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { deleteClo, deleteCourse, saveClo, updateCourse } from "@/app/instructor/actions";
import { ASSESSMENT_TYPE_LABELS, type Assessment, type Clo, type Course } from "@/lib/types";
import { fmtDate } from "@/lib/format";

export default async function CoursePage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { courseId } = await params;
  const sp = await searchParams;
  const { supabase } = await requireInstructor();
  const { data: course } = await supabase.from("courses").select("*").eq("id", courseId).maybeSingle();
  if (!course) notFound();
  const c = course as Course;
  const [{ data: clos }, { data: assessments }, { count }] = await Promise.all([
    supabase.from("clos").select("*").eq("course_id", courseId).order("code"),
    supabase.from("assessments").select("*").eq("course_id", courseId).order("held_on", { ascending: true, nullsFirst: false }),
    supabase.from("course_students").select("*", { count: "exact", head: true }).eq("course_id", courseId),
  ]);

  return (
    <>
      <PageHeader
        back={{ href: "/instructor/courses", label: "Courses" }}
        title={`${c.code} — ${c.title}`}
        subtitle={c.term || undefined}
        actions={
          <>
            <Link href={`/instructor/courses/${courseId}/students`} className="btn-secondary">Students ({count ?? 0})</Link>
            <Link href={`/instructor/analytics?course=${courseId}`} className="btn-secondary">Analytics</Link>
          </>
        }
      />
      <Notice searchParams={sp} />
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card title="Course Learning Outcomes (CLOs)">
            {(clos ?? []).length === 0 && <Empty>No CLOs defined yet. Add the learning outcomes this course assesses.</Empty>}
            <ul className="divide-y divide-slate-100">
              {((clos ?? []) as Clo[]).map((clo) => (
                <li key={clo.id} className="py-3">
                  <details>
                    <summary className="flex cursor-pointer list-none items-start gap-3">
                      <Badge tone="brand">{clo.code}</Badge>
                      <span className="flex-1 text-sm">{clo.description}</span>
                      <span className="text-xs text-slate-400">Edit</span>
                    </summary>
                    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                      <form action={saveClo} className="flex flex-1 flex-col gap-2 sm:flex-row">
                        <input type="hidden" name="course_id" value={courseId} />
                        <input type="hidden" name="id" value={clo.id} />
                        <input className="input sm:w-24" name="code" defaultValue={clo.code} required />
                        <input className="input" name="description" defaultValue={clo.description} required />
                        <SubmitButton className="btn-secondary">Save</SubmitButton>
                      </form>
                      <form action={deleteClo}>
                        <input type="hidden" name="course_id" value={courseId} />
                        <input type="hidden" name="id" value={clo.id} />
                        <SubmitButton className="btn-danger" confirm={`Delete ${clo.code}? Question mappings to it will be removed.`}>Delete</SubmitButton>
                      </form>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
            <form action={saveClo} className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row">
              <input type="hidden" name="course_id" value={courseId} />
              <input className="input sm:w-24" name="code" placeholder="CLO1" required />
              <input className="input" name="description" placeholder="Analyse the time complexity of algorithms" required />
              <SubmitButton>Add CLO</SubmitButton>
            </form>
          </Card>

          <Card title="Assessments" actions={<Link href={`/instructor/assessments?course=${courseId}`} className="btn-primary btn-sm">+ New assessment</Link>}>
            {(assessments ?? []).length === 0 ? (
              <Empty>No assessments for this course yet.</Empty>
            ) : (
              <div className="overflow-x-auto">
                <table className="table">
                  <thead><tr><th>Title</th><th>Type</th><th>Date</th><th>Max</th><th /></tr></thead>
                  <tbody>
                    {((assessments ?? []) as Assessment[]).map((a) => (
                      <tr key={a.id}>
                        <td><Link className="link" href={`/instructor/assessments/${a.id}`}>{a.title}</Link></td>
                        <td>{ASSESSMENT_TYPE_LABELS[a.type]}</td>
                        <td>{fmtDate(a.held_on)}</td>
                        <td>{Number(a.max_score)}</td>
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
        </div>

        <div className="space-y-6">
          <Card title="Course details">
            <form action={updateCourse} className="space-y-3">
              <input type="hidden" name="id" value={c.id} />
              <div className="grid grid-cols-2 gap-3">
                <div><label className="label">Code</label><input className="input" name="code" defaultValue={c.code} required /></div>
                <div><label className="label">Term</label><input className="input" name="term" defaultValue={c.term} /></div>
              </div>
              <div><label className="label">Title</label><input className="input" name="title" defaultValue={c.title} required /></div>
              <div><label className="label">Description</label><textarea className="input" name="description" rows={3} defaultValue={c.description} /></div>
              <SubmitButton className="btn-secondary">Save changes</SubmitButton>
            </form>
          </Card>
          <Card title="Danger zone">
            <form action={deleteCourse}>
              <input type="hidden" name="id" value={c.id} />
              <p className="mb-3 text-sm text-slate-600">Deleting a course permanently removes its assessments, grades and feedback.</p>
              <SubmitButton className="btn-danger" confirm={`Permanently delete ${c.code} and all its assessments, grades and feedback? This cannot be undone.`}>Delete course</SubmitButton>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}
