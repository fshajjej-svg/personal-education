import Link from "next/link";
import { requireInstructor } from "@/lib/auth";
import { loadAssessmentBundle, type AssessmentBundle } from "@/lib/data";
import { assessmentStats } from "@/lib/analytics";
import { Badge, BarChart, Card, Empty, LineChart, PageHeader, Progress, Stat, toneForPct } from "@/components/ui";
import type { Course } from "@/lib/types";

export const metadata = { title: "Analytics" };

type SP = { course?: string; assessment?: string; student?: string; clo?: string };

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { profile, supabase } = await requireInstructor();
  const { data: coursesData } = await supabase.from("courses").select("*").eq("instructor_id", profile.id).order("code");
  const courses = (coursesData ?? []) as Course[];
  if (!courses.length) {
    return (
      <>
        <PageHeader title="Analytics" />
        <Empty>Create a course and grade an assessment to see analytics.</Empty>
      </>
    );
  }
  const course = courses.find((c) => c.id === sp.course) ?? courses[0];
  const { data: aList } = await supabase
    .from("assessments")
    .select("id")
    .eq("course_id", course.id)
    .order("held_on", { ascending: true, nullsFirst: false })
    .order("created_at");
  const bundles = (await Promise.all((aList ?? []).map((a) => loadAssessmentBundle(supabase, a.id as string)))).filter(
    (b): b is AssessmentBundle => b !== null,
  );
  const graded = bundles.filter((b) => b.results.length > 0);
  const students = bundles[0]?.students ?? [];
  const clos = bundles[0]?.clos ?? [];
  const selected = bundles.find((b) => b.assessment.id === sp.assessment) ?? graded.at(-1) ?? null;
  const student = students.find((s) => s.id === sp.student) ?? null;
  const clo = clos.find((c) => c.id === sp.clo) ?? null;
  const stats = selected ? assessmentStats(selected) : null;
  const allStats = new Map(graded.map((b) => [b.assessment.id, assessmentStats(b)]));

  // Course-level CLO achievement (weighted across all graded assessments).
  const cloCourse = clos.map((c) => {
    const perStudent = new Map<string, { got: number; max: number }>();
    for (const b of graded) {
      const qs = b.questions.filter((q) => q.clo_ids.includes(c.id));
      if (!qs.length) continue;
      for (const r of b.results) {
        const e = perStudent.get(r.student_id) ?? { got: 0, max: 0 };
        for (const q of qs) {
          e.max += q.max_score;
          e.got += b.answers.find((x) => x.result_id === r.id && x.question_id === q.id)?.score ?? 0;
        }
        perStudent.set(r.student_id, e);
      }
    }
    const target = graded[0]?.assessment.clo_target ?? 70;
    const pcts = [...perStudent.entries()].map(([sid, v]) => ({ sid, pct: v.max ? (v.got / v.max) * 100 : 0 }));
    return {
      clo: c,
      target,
      avg: pcts.length ? pcts.reduce((s, p) => s + p.pct, 0) / pcts.length : null,
      rate: pcts.length ? (pcts.filter((p) => p.pct >= target).length / pcts.length) * 100 : null,
      perStudent: new Map(pcts.map((p) => [p.sid, p.pct])),
    };
  });

  // Students needing support: course average below pass threshold, or ≥1 CLO below target.
  const support = students
    .map((s) => {
      const pcts = graded
        .map((b) => {
          const r = b.results.find((r) => r.student_id === s.id);
          return r ? { pct: (r.total_score / b.assessment.max_score) * 100, pass: b.assessment.pass_threshold } : null;
        })
        .filter((x): x is { pct: number; pass: number } => x !== null);
      if (!pcts.length) return null;
      const avg = pcts.reduce((a, x) => a + x.pct, 0) / pcts.length;
      const weakClos = cloCourse.filter((c) => (c.perStudent.get(s.id) ?? 100) < c.target).map((c) => c.clo.code);
      const pass = pcts[0].pass;
      return { s, avg, weakClos, flagged: avg < pass || weakClos.length > 0, failing: avg < pass };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null && x.flagged)
    .sort((a, b) => a.avg - b.avg);

  const trend = graded.map((b) => ({ label: b.assessment.title, value: allStats.get(b.assessment.id)!.avg ?? 0 }));
  const studentTrend = student
    ? graded
        .map((b) => {
          const r = b.results.find((r) => r.student_id === student.id);
          return r ? { label: b.assessment.title, value: (r.total_score / b.assessment.max_score) * 100 } : null;
        })
        .filter((x): x is { label: string; value: number } => x !== null)
    : [];

  const qs = (over: Partial<SP>) => {
    const p = new URLSearchParams();
    const merged = { course: course.id, assessment: selected?.assessment.id, student: student?.id, clo: clo?.id, ...over };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return `/instructor/analytics?${p.toString()}`;
  };

  return (
    <>
      <PageHeader title="Assessment & CLO analytics" subtitle={`${course.code} — ${course.title}`} />
      <form className="card mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <label className="label">Course</label>
          <select className="input" name="course" defaultValue={course.id}>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Assessment</label>
          <select className="input" name="assessment" defaultValue={selected?.assessment.id ?? ""}>
            {bundles.map((b) => <option key={b.assessment.id} value={b.assessment.id}>{b.assessment.title}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Student</label>
          <select className="input" name="student" defaultValue={student?.id ?? ""}>
            <option value="">All students</option>
            {students.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
          </select>
        </div>
        <div>
          <label className="label">CLO</label>
          <select className="input" name="clo" defaultValue={clo?.id ?? ""}>
            <option value="">All CLOs</option>
            {clos.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
          </select>
        </div>
        <div className="flex items-end gap-2">
          <button className="btn-primary w-full">Apply</button>
          <Link href="/instructor/analytics" className="btn-secondary">Reset</Link>
        </div>
      </form>

      {!selected || !stats || stats.count === 0 ? (
        <Empty>No graded results for this course yet.</Empty>
      ) : (
        <div className="space-y-6">
          <div>
            <h2 className="mb-3">{selected.assessment.title}</h2>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
              <Stat label="Average" value={`${stats.avg}%`} hint={`Median ${stats.median}%`} />
              <Stat label="Highest" value={`${stats.highest}%`} tone="green" />
              <Stat label="Lowest" value={`${stats.lowest}%`} tone={stats.lowest! < selected.assessment.pass_threshold ? "red" : undefined} />
              <Stat label="Pass rate" value={`${stats.passRate}%`} hint={`Pass mark ${selected.assessment.pass_threshold}%`} />
              <Stat label="Graded" value={`${stats.count}/${stats.enrolled}`} />
            </div>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card title="Grade distribution">
              <BarChart
                data={stats.distribution.map((d, i) => ({ label: d.label, value: d.count, tone: (["green", "green", "blue", "amber", "red", "red"] as const)[i] }))}
              />
            </Card>
            <Card title="Performance by question">
              {stats.byQuestion.length === 0 ? (
                <Empty>Graded as a single total — no per-question data.</Empty>
              ) : (
                <BarChart
                  max={100}
                  unit="%"
                  data={stats.byQuestion.map((q) => ({ label: `Q${q.number}`, value: q.avgPct, tone: toneForPct(q.avgPct), hint: `${q.topic}: avg ${q.avgPct}%, full marks ${q.fullMarksRate}%` }))}
                />
              )}
            </Card>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card title="CLO achievement — this assessment">
              {stats.byClo.length === 0 ? (
                <Empty>No questions in this assessment are mapped to CLOs.</Empty>
              ) : (
                <ul className="space-y-4">
                  {stats.byClo.filter((c) => !clo || c.id === clo.id).map((c) => (
                    <li key={c.id}>
                      <div className="mb-1 flex justify-between gap-2 text-sm">
                        <span><Badge tone="brand">{c.code}</Badge> <span className="text-slate-600">{c.description}</span></span>
                        <span className="whitespace-nowrap text-xs text-slate-500">avg {c.avgPct}%</span>
                      </div>
                      <Progress value={c.achievementRate} label={`Students achieving ≥ ${selected.assessment.clo_target}%`} tone={toneForPct(c.achievementRate)} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="CLO achievement — whole course">
              <ul className="space-y-4">
                {cloCourse.filter((c) => !clo || c.clo.id === clo.id).map((c) => (
                  <li key={c.clo.id}>
                    <div className="mb-1 flex justify-between gap-2 text-sm">
                      <span><Badge tone="brand">{c.clo.code}</Badge> <span className="text-slate-600">{c.clo.description}</span></span>
                      <span className="whitespace-nowrap text-xs text-slate-500">{c.avg === null ? "not assessed" : `avg ${c.avg.toFixed(0)}%`}</span>
                    </div>
                    {c.rate !== null && <Progress value={c.rate} label="Achievement rate" tone={toneForPct(c.rate)} />}
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card title={student ? `Trend — ${student.full_name} vs class` : "Class average across assessments"}>
              <LineChart points={student ? studentTrend : trend} target={selected.assessment.pass_threshold} />
              {student && (
                <p className="mt-2 text-xs text-slate-500">
                  Class averages: {trend.map((t) => `${t.label} ${t.value.toFixed(0)}%`).join(" · ")}
                </p>
              )}
            </Card>
            <Card title={`Students needing additional support (${support.length})`}>
              {support.length === 0 ? (
                <Empty>All students are above the pass mark and meeting CLO targets.</Empty>
              ) : (
                <div className="max-h-80 overflow-auto">
                  <table className="table">
                    <thead><tr><th>Student</th><th>Course avg</th><th>CLOs below target</th></tr></thead>
                    <tbody>
                      {support.map((x) => (
                        <tr key={x.s.id}>
                          <td><Link className="link" href={qs({ student: x.s.id })}>{x.s.full_name}</Link></td>
                          <td><Badge tone={x.failing ? "red" : "amber"}>{x.avg.toFixed(0)}%</Badge></td>
                          <td className="text-xs">{x.weakClos.join(", ") || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          {(student || clo) && (
            <Card title={student ? `${student.full_name} — CLO profile` : `${clo!.code} — student achievement`}>
              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr><th>{student ? "CLO" : "Student"}</th><th className="w-64">Course-level achievement</th>{student && <th>Target</th>}</tr>
                  </thead>
                  <tbody>
                    {student
                      ? cloCourse.filter((c) => !clo || c.clo.id === clo.id).map((c) => {
                          const v = c.perStudent.get(student.id);
                          return (
                            <tr key={c.clo.id}>
                              <td><Badge tone="brand">{c.clo.code}</Badge> {c.clo.description}</td>
                              <td>{v === undefined ? "—" : <Progress value={v} target={c.target} label=" " />}</td>
                              <td>{v === undefined ? "" : v >= c.target ? <Badge tone="green">Achieved</Badge> : <Badge tone="red">Below</Badge>}</td>
                            </tr>
                          );
                        })
                      : students.map((s) => {
                          const c = cloCourse.find((x) => x.clo.id === clo!.id)!;
                          const v = c.perStudent.get(s.id);
                          return (
                            <tr key={s.id}>
                              <td><Link className="link" href={qs({ student: s.id, clo: undefined })}>{s.full_name}</Link></td>
                              <td>{v === undefined ? "—" : <Progress value={v} target={c.target} label=" " />}</td>
                            </tr>
                          );
                        })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          <Card title="All assessments in course">
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr><th>Assessment</th><th>Graded</th><th>Average</th><th>High</th><th>Low</th><th>Pass rate</th>{student && <th>{student.full_name.split(" ")[0]}</th>}</tr></thead>
                <tbody>
                  {bundles.map((b) => {
                    const s = allStats.get(b.assessment.id);
                    const r = student ? b.results.find((r) => r.student_id === student.id) : null;
                    return (
                      <tr key={b.assessment.id}>
                        <td><Link className="link" href={qs({ assessment: b.assessment.id })}>{b.assessment.title}</Link></td>
                        <td>{s?.count ?? 0}</td>
                        <td>{s?.avg ?? "—"}{s ? "%" : ""}</td>
                        <td>{s?.highest ?? "—"}{s ? "%" : ""}</td>
                        <td>{s?.lowest ?? "—"}{s ? "%" : ""}</td>
                        <td>{s?.passRate ?? "—"}{s ? "%" : ""}</td>
                        {student && <td>{r ? `${((r.total_score / b.assessment.max_score) * 100).toFixed(0)}%` : "—"}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
