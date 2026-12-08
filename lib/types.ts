export type Role = "instructor" | "student";

export const ASSESSMENT_TYPES = [
  "quiz",
  "midterm",
  "final",
  "assignment",
  "individual_project",
  "group_project",
  "practical",
  "lab",
] as const;
export type AssessmentType = (typeof ASSESSMENT_TYPES)[number];

export const ASSESSMENT_TYPE_LABELS: Record<AssessmentType, string> = {
  quiz: "Quiz",
  midterm: "Midterm exam",
  final: "Final exam",
  assignment: "Assignment",
  individual_project: "Individual project",
  group_project: "Group project",
  practical: "Practical assessment",
  lab: "Laboratory assessment",
};

export type FeedbackStatus = "draft" | "approved" | "published";
export type NotificationStatus = "queued" | "sent" | "failed" | "skipped";

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  student_number: string | null;
  created_at: string;
}

export interface Course {
  id: string;
  instructor_id: string;
  code: string;
  title: string;
  term: string;
  description: string;
  created_at: string;
}

export interface Clo {
  id: string;
  course_id: string;
  code: string;
  description: string;
}

export interface Assessment {
  id: string;
  course_id: string;
  title: string;
  type: AssessmentType;
  max_score: number;
  pass_threshold: number;
  clo_target: number;
  held_on: string | null;
  description: string;
  created_at: string;
}

export interface Question {
  id: string;
  assessment_id: string;
  number: number;
  prompt: string;
  topic: string;
  max_score: number;
  correct_answer: string;
  common_mistakes: string;
  lecture_reference: string;
}

export interface StudentResult {
  id: string;
  assessment_id: string;
  student_id: string;
  total_score: number;
  updated_at: string;
}

export interface StudentAnswer {
  id: string;
  result_id: string;
  question_id: string;
  score: number;
  response: string;
  is_correct: boolean | null;
  note: string;
}

export interface Feedback {
  id: string;
  assessment_id: string;
  student_id: string;
  result_id: string;
  status: FeedbackStatus;
  source: "rules" | "ai" | "manual";
  overall_summary: string;
  strengths: string[];
  improvements: string[];
  encouragement: string;
  generated_at: string;
  updated_at: string;
  approved_at: string | null;
  published_at: string | null;
  first_viewed_at: string | null;
  last_viewed_at: string | null;
  view_count: number;
}

export interface Recommendation {
  id: string;
  feedback_id: string;
  position: number;
  text: string;
  category: string;
}

export interface Notification {
  id: string;
  feedback_id: string;
  student_id: string;
  recipient: string;
  status: NotificationStatus;
  error: string | null;
  created_at: string;
  sent_at: string | null;
}
