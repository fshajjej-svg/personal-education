import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  Assessment,
  Clo,
  Course,
  Feedback,
  Profile,
  Question,
  StudentAnswer,
  StudentResult,
} from "@/lib/types";

export type QuestionWithClos = Question & { clo_ids: string[] };

export interface AssessmentBundle {
  assessment: Assessment;
  course: Course;
  questions: QuestionWithClos[];
  clos: Clo[];
  students: Profile[];
  results: StudentResult[];
  answers: StudentAnswer[];
  feedback: Feedback[];
}

function must<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`Could not load ${what}: ${res.error.message}`);
  return (res.data ?? ([] as unknown as T)) as T;
}

export async function loadCourseStudents(supabase: SupabaseClient, courseId: string): Promise<Profile[]> {
  const rows = must(
    await supabase
      .from("course_students")
      .select("student:profiles(*)")
      .eq("course_id", courseId),
    "students",
  ) as unknown as { student: Profile }[];
  return rows
    .map((r) => r.student)
    .filter(Boolean)
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
}

export async function loadQuestions(supabase: SupabaseClient, assessmentId: string): Promise<QuestionWithClos[]> {
  const rows = must(
    await supabase
      .from("assessment_questions")
      .select("*, question_clo_mapping(clo_id)")
      .eq("assessment_id", assessmentId)
      .order("number"),
    "questions",
  ) as unknown as (Question & { question_clo_mapping: { clo_id: string }[] })[];
  return rows.map(({ question_clo_mapping, ...q }) => ({
    ...q,
    max_score: Number(q.max_score),
    clo_ids: question_clo_mapping.map((m) => m.clo_id),
  }));
}

export async function loadAssessmentBundle(supabase: SupabaseClient, assessmentId: string): Promise<AssessmentBundle | null> {
  const { data: assessment } = await supabase.from("assessments").select("*").eq("id", assessmentId).maybeSingle();
  if (!assessment) return null;
  const a = assessment as Assessment;
  const [courseRes, questions, closRes, students, resultsRes, feedbackRes] = await Promise.all([
    supabase.from("courses").select("*").eq("id", a.course_id).single(),
    loadQuestions(supabase, a.id),
    supabase.from("clos").select("*").eq("course_id", a.course_id).order("code"),
    loadCourseStudents(supabase, a.course_id),
    supabase.from("student_results").select("*").eq("assessment_id", a.id),
    supabase.from("feedback").select("*").eq("assessment_id", a.id),
  ]);
  const results = must(resultsRes, "results") as StudentResult[];
  const resultIds = results.map((r) => r.id);
  const answers = resultIds.length
    ? (must(await supabase.from("student_answers").select("*").in("result_id", resultIds), "answers") as StudentAnswer[])
    : [];
  return {
    assessment: { ...a, max_score: Number(a.max_score), pass_threshold: Number(a.pass_threshold), clo_target: Number(a.clo_target) },
    course: must(courseRes, "course") as Course,
    questions,
    clos: must(closRes, "CLOs") as Clo[],
    students,
    results: results.map((r) => ({ ...r, total_score: Number(r.total_score) })),
    answers: answers.map((x) => ({ ...x, score: Number(x.score) })),
    feedback: must(feedbackRes, "feedback") as Feedback[],
  };
}

export async function loadInstructorCourses(supabase: SupabaseClient, instructorId: string): Promise<Course[]> {
  return must(
    await supabase.from("courses").select("*").eq("instructor_id", instructorId).order("created_at", { ascending: false }),
    "courses",
  ) as Course[];
}
