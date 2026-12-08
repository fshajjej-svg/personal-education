import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Assessment, Feedback } from "@/lib/types";

export type StudentFeedbackRow = Feedback & {
  assessment: Assessment & { course: { id: string; code: string; title: string } };
  result: { total_score: number } | null;
  created_at?: string;
};

/** Published feedback for the signed-in student (RLS restricts rows to their own). */
export async function loadStudentFeedback(supabase: SupabaseClient, studentId: string): Promise<StudentFeedbackRow[]> {
  const { data, error } = await supabase
    .from("feedback")
    .select("*, assessment:assessments(*, course:courses(id, code, title)), result:student_results(total_score)")
    .eq("student_id", studentId)
    .eq("status", "published")
    .order("published_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as StudentFeedbackRow[];
}

export const pctOf = (f: StudentFeedbackRow) =>
  f.result ? (Number(f.result.total_score) / Number(f.assessment.max_score)) * 100 : null;

export const dateOf = (f: StudentFeedbackRow) => f.assessment.held_on ?? f.published_at ?? f.created_at;
