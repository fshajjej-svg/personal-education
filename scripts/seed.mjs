// Seeds realistic demo data: 1 instructor, 10 students, a course with CLOs,
// three assessments with questions, CLO mappings and graded results.
//
//   npm run seed            (reads .env.local)
//
// Requires NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and SEED_DEMO_PASSWORD.
// Safe to re-run: the demo course is deleted and recreated; accounts are reused.
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const password = process.env.SEED_DEMO_PASSWORD;
if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local");
if (!password || password.length < 10) throw new Error("Set SEED_DEMO_PASSWORD (min. 10 characters) in .env.local");

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const INSTRUCTOR = { email: "instructor@example.edu", full_name: "Dr. Layla Mansour" };
const STUDENTS = [
  ["Sara Al-Qahtani", "441001", 0.93],
  ["Omar Haddad", "441002", 0.81],
  ["Noura Al-Harbi", "441003", 0.74],
  ["Daniel Okafor", "441004", 0.66],
  ["Mei Lin", "441005", 0.88],
  ["Yousef Al-Amri", "441006", 0.52],
  ["Hannah Schmidt", "441007", 0.70],
  ["Fatima Zahra", "441008", 0.97],
  ["Lucas Moreau", "441009", 0.45],
  ["Reem Al-Dosari", "441010", 0.78],
].map(([full_name, student_number, ability], i) => ({
  email: `student${String(i + 1).padStart(2, "0")}@example.edu`,
  full_name,
  student_number,
  ability,
}));

// Deterministic pseudo-random generator so the demo data is reproducible.
let seed = 20261208;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const roundTo = (v, step) => Math.round(v / step) * step;

async function ensureUser(u, role) {
  const id = await upsertAuthUser(u, role);
  // The profile trigger can run before Auth applies app_metadata; keep the role in sync.
  must(await db.from("profiles").update({ role }).eq("id", id), `role for ${u.email}`);
  return id;
}

async function upsertAuthUser(u, role) {
  const { data: existing } = await db.from("profiles").select("id").eq("email", u.email).maybeSingle();
  if (existing) {
    await db.auth.admin.updateUserById(existing.id, { password, app_metadata: { role } });
    return existing.id;
  }
  const { data, error } = await db.auth.admin.createUser({
    email: u.email,
    password,
    email_confirm: true,
    user_metadata: { full_name: u.full_name, student_number: u.student_number ?? null },
    app_metadata: { role },
  });
  if (error) throw new Error(`${u.email}: ${error.message}`);
  return data.user.id;
}

const must = ({ data, error }, what) => {
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
};

async function main() {
  console.log("Creating accounts…");
  const instructorId = await ensureUser(INSTRUCTOR, "instructor");
  const studentIds = [];
  for (const s of STUDENTS) studentIds.push(await ensureUser(s, "student"));

  console.log("Creating course…");
  await db.from("courses").delete().eq("instructor_id", instructorId).eq("code", "CS201").eq("term", "Fall 2026");
  const course = must(
    await db
      .from("courses")
      .insert({
        instructor_id: instructorId,
        code: "CS201",
        title: "Data Structures and Algorithms",
        term: "Fall 2026",
        description: "Core data structures, algorithm analysis and problem solving.",
      })
      .select("id")
      .single(),
    "course",
  );
  must(await db.from("course_students").insert(studentIds.map((id) => ({ course_id: course.id, student_id: id }))), "enrol");

  const clos = must(
    await db
      .from("clos")
      .insert([
        { course_id: course.id, code: "CLO1", description: "Analyse the time and space complexity of algorithms" },
        { course_id: course.id, code: "CLO2", description: "Implement linear data structures (lists, stacks, queues)" },
        { course_id: course.id, code: "CLO3", description: "Implement and traverse tree-based data structures" },
        { course_id: course.id, code: "CLO4", description: "Select appropriate data structures to solve problems" },
      ])
      .select("id, code"),
    "clos",
  );
  const clo = Object.fromEntries(clos.map((c) => [c.code, c.id]));

  const assessments = [
    {
      title: "Quiz 1 — Complexity",
      type: "quiz",
      held_on: "2026-09-21",
      difficulty: 0.02,
      questions: [
        { topic: "Big-O notation", max: 4, clos: ["CLO1"], lecture: "Lecture 2 (Asymptotic analysis)", answer: "O(n²) — the nested loops each run n times.", mistake: "Adding the loop costs instead of multiplying them for nested loops." },
        { topic: "Best vs worst case", max: 3, clos: ["CLO1"], lecture: "Lecture 2 (Asymptotic analysis)", answer: "Worst case O(n), best case O(1).", mistake: "Confusing best-case and worst-case inputs for linear search." },
        { topic: "Array vs linked list", max: 3, clos: ["CLO2", "CLO4"], lecture: "Lecture 3 (Lists)", answer: "Linked list: O(1) insertion at head; array: O(n) shifting.", mistake: "Assuming linked lists support O(1) random access." },
      ],
    },
    {
      title: "Midterm Exam",
      type: "midterm",
      held_on: "2026-10-26",
      difficulty: 0.06,
      questions: [
        { topic: "Recurrence relations", max: 10, clos: ["CLO1"], lecture: "Lecture 4 (Recursion & recurrences)", answer: "T(n)=2T(n/2)+n ⇒ O(n log n) by the Master theorem.", mistake: "Applying the wrong case of the Master theorem." },
        { topic: "Stack implementation", max: 10, clos: ["CLO2"], lecture: "Lecture 5 (Stacks & queues)", answer: "", mistake: "Not handling pop() on an empty stack." },
        { topic: "Queue using two stacks", max: 10, clos: ["CLO2", "CLO4"], lecture: "Lecture 5 (Stacks & queues)", answer: "", mistake: "Transferring elements on every enqueue, making dequeue O(n) amortised." },
        { topic: "BST insertion & deletion", max: 12, clos: ["CLO3"], lecture: "Lecture 7 (Binary search trees)", answer: "", mistake: "Deleting a node with two children without using the in-order successor." },
        { topic: "Tree traversals", max: 8, clos: ["CLO3"], lecture: "Lecture 6 (Trees)", answer: "In-order: 2 5 7 10 12 15; pre-order: 10 5 2 7 15 12.", mistake: "Mixing up pre-order and in-order visiting sequence." },
      ],
    },
    {
      title: "Lab 2 — Hash Tables",
      type: "lab",
      held_on: "2026-11-16",
      difficulty: 0.0,
      questions: [
        { topic: "Hash table implementation", max: 10, clos: ["CLO2", "CLO4"], lecture: "Lecture 9 (Hashing)", answer: "", mistake: "Not resizing the table when the load factor exceeds the threshold." },
        { topic: "Collision handling & testing", max: 6, clos: ["CLO4"], lecture: "Lecture 9 (Hashing)", answer: "", mistake: "Tests only cover inserts without collisions." },
        { topic: "Complexity write-up", max: 4, clos: ["CLO1"], lecture: "Lecture 9 (Hashing)", answer: "", mistake: "Claiming O(1) worst-case lookup for chaining." },
      ],
    },
  ];

  for (const a of assessments) {
    console.log(`Creating ${a.title}…`);
    const max = a.questions.reduce((s, q) => s + q.max, 0);
    const row = must(
      await db
        .from("assessments")
        .insert({ course_id: course.id, title: a.title, type: a.type, max_score: max, held_on: a.held_on, pass_threshold: 60, clo_target: 70 })
        .select("id")
        .single(),
      "assessment",
    );
    const qs = must(
      await db
        .from("assessment_questions")
        .insert(
          a.questions.map((q, i) => ({
            assessment_id: row.id,
            number: i + 1,
            topic: q.topic,
            prompt: q.topic,
            max_score: q.max,
            correct_answer: q.answer,
            common_mistakes: q.mistake,
            lecture_reference: q.lecture,
          })),
        )
        .select("id, number, max_score"),
      "questions",
    );
    const mapping = qs.flatMap((q) => a.questions[q.number - 1].clos.map((c) => ({ question_id: q.id, clo_id: clo[c] })));
    must(await db.from("question_clo_mapping").insert(mapping), "mapping");

    for (let si = 0; si < STUDENTS.length; si++) {
      const s = STUDENTS[si];
      const answers = qs.map((q) => {
        const p = Math.max(0, Math.min(1, s.ability - a.difficulty + (rand() - 0.5) * 0.45));
        const score = Math.min(Number(q.max_score), roundTo(p * Number(q.max_score), 0.5));
        const def = a.questions[q.number - 1];
        return {
          question_id: q.id,
          score,
          is_correct: score >= Number(q.max_score),
          note: score / Number(q.max_score) < 0.5 && rand() > 0.4 ? def.mistake : "",
          response: "",
        };
      });
      const total = answers.reduce((x, y) => x + y.score, 0);
      const result = must(
        await db.from("student_results").insert({ assessment_id: row.id, student_id: studentIds[si], total_score: total }).select("id").single(),
        "result",
      );
      must(await db.from("student_answers").insert(answers.map((x) => ({ ...x, result_id: result.id }))), "answers");
    }
  }

  console.log("\nDone. Demo accounts (password = SEED_DEMO_PASSWORD):");
  console.log(`  Instructor: ${INSTRUCTOR.email}`);
  console.log(`  Students:   ${STUDENTS[0].email} … ${STUDENTS.at(-1).email}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
