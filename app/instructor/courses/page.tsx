import Link from "next/link";
import { requireInstructor } from "@/lib/auth";
import { Card, Empty, Notice, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { createCourse } from "@/app/instructor/actions";
import type { Course } from "@/lib/types";

export const metadata = { title: "Courses" };

export default async function CoursesPage({ searchParams }: { searchParams: Promise<{ notice?: string; error?: string }> }) {
  const sp = await searchParams;
  const { profile, supabase } = await requireInstructor();
  const { data } = await supabase
    .from("courses")
    .select("*, course_students(count), assessments(count), clos(count)")
    .eq("instructor_id", profile.id)
    .order("created_at", { ascending: false });
  const courses = (data ?? []) as (Course & { course_students: { count: number }[]; assessments: { count: number }[]; clos: { count: number }[] })[];

  return (
    <>
      <PageHeader title="Courses" subtitle="Create courses, define CLOs and manage enrolment" />
      <Notice searchParams={sp} />
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          {courses.length === 0 && <Empty>No courses yet — create your first course.</Empty>}
          <div className="grid gap-4 md:grid-cols-2">
            {courses.map((c) => (
              <Link key={c.id} href={`/instructor/courses/${c.id}`} className="card block transition hover:border-brand-500 hover:shadow">
                <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">{c.code} {c.term && `· ${c.term}`}</p>
                <h3 className="mt-1">{c.title}</h3>
                <div className="mt-4 flex gap-4 text-xs text-slate-500">
                  <span>{c.course_students[0]?.count ?? 0} students</span>
                  <span>{c.assessments[0]?.count ?? 0} assessments</span>
                  <span>{c.clos[0]?.count ?? 0} CLOs</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
        <Card title="New course">
          <form action={createCourse} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label" htmlFor="code">Code</label><input className="input" id="code" name="code" placeholder="CS201" required /></div>
              <div><label className="label" htmlFor="term">Term</label><input className="input" id="term" name="term" placeholder="Fall 2026" /></div>
            </div>
            <div><label className="label" htmlFor="title">Title</label><input className="input" id="title" name="title" placeholder="Data Structures" required /></div>
            <div><label className="label" htmlFor="description">Description</label><textarea className="input" id="description" name="description" rows={3} /></div>
            <SubmitButton>Create course</SubmitButton>
          </form>
        </Card>
      </div>
    </>
  );
}
