"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireInstructor } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { audit } from "@/lib/audit";
import { parseUpload, validateGradeRows, validateStudentRows, type StudentRow } from "@/lib/importers";
import { loadAssessmentBundle } from "@/lib/data";
import { generateForAssessment, notifyStudent, publishFeedback } from "@/lib/feedback/service";
import { ASSESSMENT_TYPES } from "@/lib/types";
import type { Profile } from "@/lib/types";

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
function back(path: string, msg: { notice?: string; error?: string }): never {
  const qs = new URLSearchParams();
  if (msg.notice) qs.set("notice", msg.notice);
  if (msg.error) qs.set("error", msg.error);
  revalidatePath(path.split("?")[0]);
  redirect(`${path}${path.includes("?") ? "&" : "?"}${qs.toString()}`);
}

const uuid = z.string().uuid();
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const idFrom = (fd: FormData, k: string) => {
  const v = uuid.safeParse(str(fd, k));
  if (!v.success) throw new Error(`Invalid ${k}`);
  return v.data;
};

// ---------------------------------------------------------------------------
// Courses
// ---------------------------------------------------------------------------
const CourseSchema = z.object({
  code: z.string().trim().min(2).max(20),
  title: z.string().trim().min(2).max(150),
  term: z.string().trim().max(40).default(""),
  description: z.string().trim().max(2000).default(""),
});

export async function createCourse(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const parsed = CourseSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) back("/instructor/courses", { error: parsed.error.issues.map((i) => `${i.path}: ${i.message}`).join("; ") });
  const { data, error } = await supabase
    .from("courses")
    .insert({ ...parsed.data, instructor_id: profile.id })
    .select("id")
    .single();
  if (error) back("/instructor/courses", { error: error.message });
  await audit(supabase, profile.id, "course.created", "course", data.id, { code: parsed.data.code });
  back(`/instructor/courses/${data.id}`, { notice: "Course created. Add CLOs and students next." });
}

export async function updateCourse(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const id = idFrom(fd, "id");
  const parsed = CourseSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) back(`/instructor/courses/${id}`, { error: parsed.error.issues[0].message });
  const { error } = await supabase.from("courses").update(parsed.data).eq("id", id);
  if (error) back(`/instructor/courses/${id}`, { error: error.message });
  await audit(supabase, profile.id, "course.updated", "course", id);
  back(`/instructor/courses/${id}`, { notice: "Course updated." });
}

export async function deleteCourse(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const id = idFrom(fd, "id");
  const { error } = await supabase.from("courses").delete().eq("id", id);
  if (error) back(`/instructor/courses/${id}`, { error: error.message });
  await audit(supabase, profile.id, "course.deleted", "course", id);
  back("/instructor/courses", { notice: "Course deleted." });
}

// ---------------------------------------------------------------------------
// CLOs
// ---------------------------------------------------------------------------
const CloSchema = z.object({
  code: z.string().trim().min(1).max(20),
  description: z.string().trim().min(3).max(500),
});

export async function saveClo(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const courseId = idFrom(fd, "course_id");
  const path = `/instructor/courses/${courseId}`;
  const parsed = CloSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) back(path, { error: parsed.error.issues[0].message });
  const cloId = str(fd, "id");
  const { error } = cloId
    ? await supabase.from("clos").update(parsed.data).eq("id", cloId).eq("course_id", courseId)
    : await supabase.from("clos").insert({ ...parsed.data, course_id: courseId });
  if (error) back(path, { error: error.code === "23505" ? `CLO code ${parsed.data.code} already exists.` : error.message });
  await audit(supabase, profile.id, cloId ? "clo.updated" : "clo.created", "course", courseId, { code: parsed.data.code });
  back(path, { notice: `CLO ${parsed.data.code} saved.` });
}

export async function deleteClo(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const courseId = idFrom(fd, "course_id");
  const id = idFrom(fd, "id");
  const { error } = await supabase.from("clos").delete().eq("id", id).eq("course_id", courseId);
  if (error) back(`/instructor/courses/${courseId}`, { error: error.message });
  await audit(supabase, profile.id, "clo.deleted", "clo", id);
  back(`/instructor/courses/${courseId}`, { notice: "CLO deleted." });
}

// ---------------------------------------------------------------------------
// Students
// ---------------------------------------------------------------------------
/** Finds or creates the student's auth account (service role, account admin only). */
async function ensureStudentAccount(row: StudentRow): Promise<{ id: string } | { error: string }> {
  const admin = createAdminClient();
  const { data: existing } = await admin.from("profiles").select("id, role").eq("email", row.email).maybeSingle();
  if (existing) {
    if (existing.role !== "student") return { error: `${row.email} belongs to an instructor account` };
    return { id: existing.id as string };
  }
  const { data, error } = await admin.auth.admin.createUser({
    email: row.email,
    email_confirm: true,
    user_metadata: { full_name: row.full_name, student_number: row.student_number || null },
    app_metadata: { role: "student" },
  });
  if (error || !data.user) return { error: `${row.email}: ${error?.message ?? "could not create account"}` };
  return { id: data.user.id };
}

async function enrol(supabase: Awaited<ReturnType<typeof requireInstructor>>["supabase"], courseId: string, rows: StudentRow[]) {
  const errors: string[] = [];
  let added = 0;
  for (const row of rows) {
    const acct = await ensureStudentAccount(row);
    if ("error" in acct) {
      errors.push(acct.error);
      continue;
    }
    const { error } = await supabase
      .from("course_students")
      .upsert({ course_id: courseId, student_id: acct.id }, { onConflict: "course_id,student_id", ignoreDuplicates: true });
    if (error) errors.push(`${row.email}: ${error.message}`);
    else added++;
  }
  return { added, errors };
}

export async function addStudent(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const courseId = idFrom(fd, "course_id");
  const path = `/instructor/courses/${courseId}/students`;
  const { valid, errors } = validateStudentRows([
    { email: str(fd, "email"), full_name: str(fd, "full_name"), student_number: str(fd, "student_number") },
  ]);
  if (errors.length) back(path, { error: errors.join("\n").replace("Row 2: ", "") });
  // Confirm ownership through RLS before touching accounts.
  const { data: course } = await supabase.from("courses").select("id").eq("id", courseId).maybeSingle();
  if (!course) back("/instructor/courses", { error: "Course not found." });
  const res = await enrol(supabase, courseId, valid);
  if (res.errors.length) back(path, { error: res.errors.join("\n") });
  await audit(supabase, profile.id, "student.enrolled", "course", courseId, { count: 1 });
  back(path, { notice: `${valid[0].full_name} added to the course.` });
}

export async function importStudents(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const courseId = idFrom(fd, "course_id");
  const path = `/instructor/courses/${courseId}/students`;
  const { data: course } = await supabase.from("courses").select("id").eq("id", courseId).maybeSingle();
  if (!course) back("/instructor/courses", { error: "Course not found." });
  let rows;
  try {
    rows = await parseUpload(fd.get("file") as File);
  } catch (e) {
    back(path, { error: (e as Error).message });
  }
  const { valid, errors } = validateStudentRows(rows);
  if (valid.length === 0) back(path, { error: `No valid rows.\n${errors.slice(0, 15).join("\n")}` });
  const res = await enrol(supabase, courseId, valid);
  const allErrors = [...errors, ...res.errors];
  await audit(supabase, profile.id, "student.imported", "course", courseId, { added: res.added, rejected: allErrors.length });
  if (allErrors.length)
    back(path, { error: `Imported ${res.added} student(s); ${allErrors.length} row(s) rejected:\n${allErrors.slice(0, 15).join("\n")}` });
  back(path, { notice: `Imported ${res.added} student(s).` });
}

export async function removeStudent(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const courseId = idFrom(fd, "course_id");
  const studentId = idFrom(fd, "student_id");
  const { error } = await supabase.from("course_students").delete().eq("course_id", courseId).eq("student_id", studentId);
  if (error) back(`/instructor/courses/${courseId}/students`, { error: error.message });
  await audit(supabase, profile.id, "student.removed", "course", courseId, { student_id: studentId });
  back(`/instructor/courses/${courseId}/students`, { notice: "Student removed from course." });
}

// ---------------------------------------------------------------------------
// Assessments & questions
// ---------------------------------------------------------------------------
const AssessmentSchema = z.object({
  course_id: uuid,
  title: z.string().trim().min(2).max(150),
  type: z.enum(ASSESSMENT_TYPES),
  max_score: z.coerce.number().positive().max(10000),
  pass_threshold: z.coerce.number().min(0).max(100).default(60),
  clo_target: z.coerce.number().min(0).max(100).default(70),
  held_on: z
    .string()
    .trim()
    .transform((v) => (v ? v : null))
    .pipe(z.string().date().nullable()),
  description: z.string().trim().max(2000).default(""),
});

export async function createAssessment(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const parsed = AssessmentSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) back("/instructor/assessments", { error: parsed.error.issues.map((i) => `${i.path}: ${i.message}`).join("; ") });
  const { data, error } = await supabase.from("assessments").insert(parsed.data).select("id").single();
  if (error) back("/instructor/assessments", { error: error.message });
  await audit(supabase, profile.id, "assessment.created", "assessment", data.id, { title: parsed.data.title });
  back(`/instructor/assessments/${data.id}`, { notice: "Assessment created. Add questions/criteria and map them to CLOs." });
}

export async function updateAssessment(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const id = idFrom(fd, "id");
  const path = `/instructor/assessments/${id}`;
  const parsed = AssessmentSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) back(path, { error: parsed.error.issues.map((i) => `${i.path}: ${i.message}`).join("; ") });
  const { course_id: _ignored, ...rest } = parsed.data;
  const { error } = await supabase.from("assessments").update(rest).eq("id", id);
  if (error) back(path, { error: error.message });
  await audit(supabase, profile.id, "assessment.updated", "assessment", id);
  back(path, { notice: "Assessment updated." });
}

export async function deleteAssessment(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const id = idFrom(fd, "id");
  const { error } = await supabase.from("assessments").delete().eq("id", id);
  if (error) back(`/instructor/assessments/${id}`, { error: error.message });
  await audit(supabase, profile.id, "assessment.deleted", "assessment", id);
  back("/instructor/assessments", { notice: "Assessment deleted." });
}

const QuestionSchema = z.object({
  number: z.coerce.number().int().positive().max(500),
  prompt: z.string().trim().max(2000).default(""),
  topic: z.string().trim().max(150).default(""),
  max_score: z.coerce.number().positive().max(10000),
  correct_answer: z.string().trim().max(2000).default(""),
  common_mistakes: z.string().trim().max(2000).default(""),
  lecture_reference: z.string().trim().max(200).default(""),
});

export async function saveQuestion(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const assessmentId = idFrom(fd, "assessment_id");
  const path = `/instructor/assessments/${assessmentId}`;
  const parsed = QuestionSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) back(path, { error: parsed.error.issues.map((i) => `${i.path}: ${i.message}`).join("; ") });
  const qid = str(fd, "id");
  const cloIds = fd.getAll("clo_ids").map(String).filter((v) => uuid.safeParse(v).success);

  let questionId = qid;
  if (qid) {
    const { error } = await supabase.from("assessment_questions").update(parsed.data).eq("id", qid).eq("assessment_id", assessmentId);
    if (error) back(path, { error: error.message });
  } else {
    const { data, error } = await supabase
      .from("assessment_questions")
      .insert({ ...parsed.data, assessment_id: assessmentId })
      .select("id")
      .single();
    if (error) back(path, { error: error.code === "23505" ? `Question ${parsed.data.number} already exists.` : error.message });
    questionId = data.id;
  }
  await supabase.from("question_clo_mapping").delete().eq("question_id", questionId);
  if (cloIds.length) {
    const { error } = await supabase.from("question_clo_mapping").insert(cloIds.map((clo_id) => ({ question_id: questionId, clo_id })));
    if (error) back(path, { error: `Question saved but CLO mapping failed: ${error.message}` });
  }
  await audit(supabase, profile.id, qid ? "question.updated" : "question.created", "assessment", assessmentId, {
    number: parsed.data.number,
    clos: cloIds.length,
  });
  back(path, { notice: `Question ${parsed.data.number} saved.` });
}

export async function deleteQuestion(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const assessmentId = idFrom(fd, "assessment_id");
  const id = idFrom(fd, "id");
  const { error } = await supabase.from("assessment_questions").delete().eq("id", id).eq("assessment_id", assessmentId);
  if (error) back(`/instructor/assessments/${assessmentId}`, { error: error.message });
  await audit(supabase, profile.id, "question.deleted", "assessment", assessmentId, { question_id: id });
  back(`/instructor/assessments/${assessmentId}`, { notice: "Question deleted." });
}

// ---------------------------------------------------------------------------
// Grades
// ---------------------------------------------------------------------------
type Supa = Awaited<ReturnType<typeof requireInstructor>>["supabase"];

async function upsertResult(
  supabase: Supa,
  assessmentId: string,
  studentId: string,
  questions: { id: string; number: number; max_score: number }[],
  scores: Record<string, number>,
  notes: Record<string, string>,
  responses: Record<string, string>,
  total: number | null,
) {
  const sum = questions.length ? questions.reduce((s, q) => s + (scores[q.id] ?? 0), 0) : (total ?? 0);
  const { data, error } = await supabase
    .from("student_results")
    .upsert(
      { assessment_id: assessmentId, student_id: studentId, total_score: sum, updated_at: new Date().toISOString() },
      { onConflict: "assessment_id,student_id" },
    )
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "could not save result");
  if (questions.length) {
    const rows = questions
      .filter((q) => scores[q.id] !== undefined)
      .map((q) => ({
        result_id: data.id,
        question_id: q.id,
        score: scores[q.id],
        is_correct: scores[q.id] >= q.max_score,
        note: notes[q.id] ?? "",
        response: responses[q.id] ?? "",
      }));
    if (rows.length) {
      const { error: aErr } = await supabase.from("student_answers").upsert(rows, { onConflict: "result_id,question_id" });
      if (aErr) throw new Error(aErr.message);
    }
  }
}

export async function saveGrades(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const assessmentId = idFrom(fd, "assessment_id");
  const path = `/instructor/assessments/${assessmentId}/grades`;
  const b = await loadAssessmentBundle(supabase, assessmentId);
  if (!b) back("/instructor/assessments", { error: "Assessment not found." });
  const errors: string[] = [];
  let saved = 0;
  for (const s of b.students) {
    const scores: Record<string, number> = {};
    const notes: Record<string, string> = {};
    let total: number | null = null;
    let any = false;
    let bad = false;
    if (b.questions.length) {
      for (const q of b.questions) {
        const raw = str(fd, `score_${s.id}_${q.id}`);
        const note = str(fd, `note_${s.id}_${q.id}`);
        if (note) notes[q.id] = note.slice(0, 1000);
        if (raw === "") continue;
        const v = Number(raw);
        if (!Number.isFinite(v) || v < 0 || v > q.max_score) {
          errors.push(`${s.full_name}: Q${q.number} must be between 0 and ${q.max_score}`);
          bad = true;
          continue;
        }
        scores[q.id] = v;
        any = true;
      }
    } else {
      const raw = str(fd, `total_${s.id}`);
      if (raw !== "") {
        const v = Number(raw);
        if (!Number.isFinite(v) || v < 0 || v > b.assessment.max_score) {
          errors.push(`${s.full_name}: total must be between 0 and ${b.assessment.max_score}`);
          bad = true;
        } else {
          total = v;
          any = true;
        }
      }
    }
    if (!any || bad) continue;
    try {
      await upsertResult(supabase, assessmentId, s.id, b.questions, scores, notes, {}, total);
      saved++;
    } catch (e) {
      errors.push(`${s.full_name}: ${(e as Error).message}`);
    }
  }
  await audit(supabase, profile.id, "grades.saved", "assessment", assessmentId, { saved, errors: errors.length });
  if (errors.length) back(path, { error: `Saved ${saved} student(s). Problems:\n${errors.slice(0, 15).join("\n")}` });
  back(path, { notice: `Saved grades for ${saved} student(s).` });
}

export async function importGrades(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const assessmentId = idFrom(fd, "assessment_id");
  const path = `/instructor/assessments/${assessmentId}/grades`;
  const b = await loadAssessmentBundle(supabase, assessmentId);
  if (!b) back("/instructor/assessments", { error: "Assessment not found." });
  let rows;
  try {
    rows = await parseUpload(fd.get("file") as File);
  } catch (e) {
    back(path, { error: (e as Error).message });
  }
  const { valid, errors } = validateGradeRows(rows, b.questions, b.assessment.max_score);
  const byEmail = new Map(b.students.map((s) => [s.email.toLowerCase(), s]));
  const bySn = new Map(b.students.filter((s) => s.student_number).map((s) => [s.student_number!, s]));
  const qByNum = new Map(b.questions.map((q) => [q.number, q]));
  let saved = 0;
  for (const r of valid) {
    const student = (r.email && byEmail.get(r.email)) || (r.student_number && bySn.get(r.student_number)) || null;
    if (!student) {
      errors.push(`${r.email || r.student_number}: not enrolled in this course`);
      continue;
    }
    const scores: Record<string, number> = {};
    const notes: Record<string, string> = {};
    const responses: Record<string, string> = {};
    for (const [n, v] of Object.entries(r.scores)) scores[qByNum.get(Number(n))!.id] = v;
    for (const [n, v] of Object.entries(r.notes)) notes[qByNum.get(Number(n))!.id] = v;
    for (const [n, v] of Object.entries(r.responses)) responses[qByNum.get(Number(n))!.id] = v;
    try {
      await upsertResult(supabase, assessmentId, student.id, b.questions, scores, notes, responses, r.total);
      saved++;
    } catch (e) {
      errors.push(`${student.email}: ${(e as Error).message}`);
    }
  }
  await audit(supabase, profile.id, "grades.imported", "assessment", assessmentId, { saved, rejected: errors.length });
  if (errors.length) back(path, { error: `Imported ${saved} result(s); ${errors.length} problem(s):\n${errors.slice(0, 15).join("\n")}` });
  back(path, { notice: `Imported results for ${saved} student(s).` });
}

// ---------------------------------------------------------------------------
// Feedback
// ---------------------------------------------------------------------------
export async function generateFeedbackAction(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const assessmentId = idFrom(fd, "assessment_id");
  const studentId = str(fd, "student_id");
  const useAi = fd.get("use_ai") === "on" || fd.get("use_ai") === "1";
  const returnTo = str(fd, "return_to") || `/instructor/assessments/${assessmentId}/feedback`;
  const safeReturn = returnTo.startsWith("/instructor/") ? returnTo : `/instructor/assessments/${assessmentId}/feedback`;
  if (useAi && !process.env.OPENAI_API_KEY) back(safeReturn, { error: "AI generation requires OPENAI_API_KEY to be configured." });
  let s;
  try {
    s = await generateForAssessment(supabase, profile as Profile, assessmentId, {
      studentIds: studentId ? [idFrom(fd, "student_id")] : undefined,
      useAi,
      includePublished: Boolean(studentId) && fd.get("include_published") === "1",
    });
  } catch (e) {
    back(safeReturn, { error: (e as Error).message });
  }
  const parts = [`Generated ${s.generated} draft(s).`];
  if (s.skippedPublished) parts.push(`${s.skippedPublished} already published (unchanged).`);
  if (s.noResult) parts.push(`${s.noResult} student(s) have no grades yet.`);
  if (useAi) parts.push(`AI used for ${s.aiUsed}${s.aiFailed ? `; ${s.aiFailed} fell back to rule-based drafts` : ""}.`);
  back(safeReturn, { notice: parts.join(" ") });
}

const lines = (v: string) =>
  v
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*[-•*]\s*/, "").trim())
    .filter(Boolean)
    .slice(0, 20);

export async function saveFeedback(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const id = idFrom(fd, "id");
  const path = `/instructor/feedback/${id}`;
  const { data: current } = await supabase.from("feedback").select("status").eq("id", id).single();
  if (!current) back("/instructor/feedback", { error: "Feedback not found." });
  const overall = str(fd, "overall_summary").slice(0, 3000);
  const encouragement = str(fd, "encouragement").slice(0, 1000);
  if (!overall) back(path, { error: "Overall performance summary cannot be empty." });
  const intent = str(fd, "intent");
  // Edits to a draft/approved report require (re-)approval; published reports stay published.
  const nextStatus = current.status === "published" ? "published" : intent === "approve" ? "approved" : "draft";
  const { error } = await supabase
    .from("feedback")
    .update({
      overall_summary: overall,
      strengths: lines(str(fd, "strengths")).map((l) => l.slice(0, 600)),
      improvements: lines(str(fd, "improvements")).map((l) => l.slice(0, 800)),
      encouragement,
      status: nextStatus,
      updated_at: new Date().toISOString(),
      ...(nextStatus === "approved" ? { approved_by: profile.id, approved_at: new Date().toISOString() } : {}),
    })
    .eq("id", id);
  if (error) back(path, { error: error.message });
  await supabase.from("feedback_recommendations").delete().eq("feedback_id", id);
  const recs = lines(str(fd, "recommendations"));
  if (recs.length) {
    await supabase
      .from("feedback_recommendations")
      .insert(recs.map((text, i) => ({ feedback_id: id, position: i, text: text.slice(0, 600), category: "instructor" })));
  }
  await audit(supabase, profile.id, nextStatus === "approved" ? "feedback.approved" : "feedback.edited", "feedback", id);
  back(path, { notice: nextStatus === "approved" ? "Feedback saved and approved." : "Feedback saved." });
}

export async function approveAll(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const assessmentId = idFrom(fd, "assessment_id");
  const path = `/instructor/assessments/${assessmentId}/feedback`;
  const { data, error } = await supabase
    .from("feedback")
    .update({ status: "approved", approved_by: profile.id, approved_at: new Date().toISOString() })
    .eq("assessment_id", assessmentId)
    .eq("status", "draft")
    .select("id");
  if (error) back(path, { error: error.message });
  await audit(supabase, profile.id, "feedback.approved_bulk", "assessment", assessmentId, { count: data.length });
  back(path, { notice: `Approved ${data.length} feedback report(s).` });
}

function publishMessage(c: { published: number; notApproved: number; emailed: number; emailFailed: number; emailSkipped: number }) {
  const parts = [`Published ${c.published} report(s).`];
  if (c.emailed) parts.push(`${c.emailed} email notification(s) sent.`);
  if (c.emailSkipped) parts.push(`${c.emailSkipped} email(s) not sent — RESEND_API_KEY is not configured.`);
  if (c.emailFailed) parts.push(`${c.emailFailed} email(s) failed — see delivery status and resend.`);
  if (c.notApproved) parts.push(`${c.notApproved} skipped because they are not approved.`);
  return parts.join(" ");
}

export async function publishOne(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const id = idFrom(fd, "id");
  const c = await publishFeedback(supabase, profile as Profile, [id]);
  back(`/instructor/feedback/${id}`, c.published ? { notice: publishMessage(c) } : { error: "Approve the feedback before publishing." });
}

export async function publishAll(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const assessmentId = idFrom(fd, "assessment_id");
  const { data } = await supabase.from("feedback").select("id").eq("assessment_id", assessmentId).eq("status", "approved");
  const ids = (data ?? []).map((r) => r.id as string);
  const path = `/instructor/assessments/${assessmentId}/feedback`;
  if (!ids.length) back(path, { error: "No approved feedback to publish. Review and approve drafts first." });
  const c = await publishFeedback(supabase, profile as Profile, ids);
  back(path, { notice: publishMessage(c) });
}

export async function unpublish(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const id = idFrom(fd, "id");
  const { error } = await supabase.from("feedback").update({ status: "approved", published_at: null }).eq("id", id);
  if (error) back(`/instructor/feedback/${id}`, { error: error.message });
  await audit(supabase, profile.id, "feedback.unpublished", "feedback", id);
  back(`/instructor/feedback/${id}`, { notice: "Feedback withdrawn. The student can no longer see it." });
}

export async function resendNotification(fd: FormData) {
  const { profile, supabase } = await requireInstructor();
  const id = idFrom(fd, "id");
  const returnTo = str(fd, "return_to");
  const path = returnTo.startsWith("/instructor/") ? returnTo : `/instructor/feedback/${id}`;
  let r;
  try {
    r = await notifyStudent(supabase, profile as Profile, id);
  } catch (e) {
    back(path, { error: (e as Error).message });
  }
  if (r.status === "sent") back(path, { notice: "Notification email sent." });
  back(path, { error: `Email ${r.status}: ${r.error ?? "unknown error"}` });
}
