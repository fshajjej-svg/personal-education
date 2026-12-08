import { notFound } from "next/navigation";
import { requireInstructor } from "@/lib/auth";
import { loadCourseStudents } from "@/lib/data";
import { Card, Empty, Notice, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { addStudent, importStudents, removeStudent } from "@/app/instructor/actions";
import { fmtDate } from "@/lib/format";

export default async function StudentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<{ notice?: string; error?: string; q?: string }>;
}) {
  const { courseId } = await params;
  const sp = await searchParams;
  const { supabase } = await requireInstructor();
  const { data: course } = await supabase.from("courses").select("id, code, title").eq("id", courseId).maybeSingle();
  if (!course) notFound();
  let students = await loadCourseStudents(supabase, courseId);
  const q = (sp.q ?? "").toLowerCase().trim();
  if (q) students = students.filter((s) => `${s.full_name} ${s.email} ${s.student_number ?? ""}`.toLowerCase().includes(q));

  return (
    <>
      <PageHeader back={{ href: `/instructor/courses/${courseId}`, label: course.code }} title="Students" subtitle={`${course.code} — ${course.title}`} />
      <Notice searchParams={sp} />
      <div className="grid gap-6 xl:grid-cols-3">
        <Card title={`Enrolled students (${students.length})`} className="xl:col-span-2" actions={
          <form className="flex gap-2"><input className="input" name="q" defaultValue={sp.q} placeholder="Search…" /></form>
        }>
          {students.length === 0 ? (
            <Empty>No students enrolled. Add them manually or import a CSV/Excel list.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr><th>Name</th><th>Email</th><th>Student no.</th><th>Account created</th><th /></tr></thead>
                <tbody>
                  {students.map((s) => (
                    <tr key={s.id}>
                      <td className="font-medium">{s.full_name}</td>
                      <td className="text-slate-600">{s.email}</td>
                      <td>{s.student_number ?? "—"}</td>
                      <td className="text-slate-500">{fmtDate(s.created_at)}</td>
                      <td className="text-right">
                        <form action={removeStudent}>
                          <input type="hidden" name="course_id" value={courseId} />
                          <input type="hidden" name="student_id" value={s.id} />
                          <SubmitButton className="btn-danger btn-sm" confirm={`Remove ${s.full_name} from ${course.code}? Their account and past results are kept.`}>Remove</SubmitButton>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <div className="space-y-6">
          <Card title="Add a student">
            <form action={addStudent} className="space-y-3">
              <input type="hidden" name="course_id" value={courseId} />
              <div><label className="label">Full name</label><input className="input" name="full_name" required /></div>
              <div><label className="label">University email</label><input className="input" name="email" type="email" required /></div>
              <div><label className="label">Student number</label><input className="input" name="student_number" /></div>
              <SubmitButton>Add student</SubmitButton>
            </form>
          </Card>
          <Card title="Import from CSV / Excel">
            <form action={importStudents} className="space-y-3">
              <input type="hidden" name="course_id" value={courseId} />
              <input className="input" type="file" name="file" accept=".csv,.xlsx" required />
              <p className="text-xs text-slate-500">
                Columns: <code>email</code>, <code>full_name</code>, <code>student_number</code> (optional). Max 2 MB / 2,000 rows.{" "}
                <a className="link" href="/templates/students-template.csv" download>Download template</a>
              </p>
              <SubmitButton pendingText="Importing…">Import students</SubmitButton>
            </form>
          </Card>
          <p className="text-xs text-slate-500">
            New students get an account automatically. They sign in from the login page with “Email me a sign-in link” and can then set a password.
          </p>
        </div>
      </div>
    </>
  );
}
