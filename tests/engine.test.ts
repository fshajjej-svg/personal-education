import { describe, expect, it } from "vitest";
import { analyse, generateFeedback, type EngineInput } from "@/lib/feedback/engine";

const clos = [
  { id: "c1", code: "CLO1", description: "Analyse algorithm complexity" },
  { id: "c2", code: "CLO2", description: "Implement tree data structures" },
];
const questions = [
  { id: "q1", number: 1, prompt: "", topic: "Big-O notation", max_score: 10, correct_answer: "O(n log n)", common_mistakes: "Confusing best and worst case", lecture_reference: "Lecture 2", clo_ids: ["c1"] },
  { id: "q2", number: 2, prompt: "", topic: "BST insertion", max_score: 10, correct_answer: "", common_mistakes: "Forgetting to rebalance", lecture_reference: "Lecture 5", clo_ids: ["c2"] },
  { id: "q3", number: 3, prompt: "", topic: "Tree traversal", max_score: 10, correct_answer: "", common_mistakes: "", lecture_reference: "", clo_ids: ["c2"] },
];
const base = (scores: [number, number, number], notes: [string, string, string] = ["", "", ""]): EngineInput => ({
  assessment: { title: "Midterm", type: "midterm", max_score: 30, pass_threshold: 60, clo_target: 70 },
  questions,
  clos,
  total_score: scores.reduce((a, b) => a + b, 0),
  answers: questions.map((q, i) => ({ question_id: q.id, score: scores[i], response: "", is_correct: null, note: notes[i] })),
});

describe("analyse", () => {
  it("computes percentages, CLO achievement and band", () => {
    const a = analyse(base([10, 3, 4]));
    expect(a.pct).toBeCloseTo(56.7, 1);
    expect(a.passed).toBe(false);
    expect(a.band).toBe("below_expectations");
    expect(a.clos.find((c) => c.code === "CLO1")!.achieved).toBe(true);
    expect(a.clos.find((c) => c.code === "CLO2")!.pct).toBe(35);
    expect(a.clos.find((c) => c.code === "CLO2")!.achieved).toBe(false);
  });

  it("caps scores at the maximum", () => {
    const a = analyse({ ...base([12, 10, 10]), total_score: 40 });
    expect(a.questions[0].score).toBe(10);
    expect(a.pct).toBe(100);
  });
});

describe("generateFeedback", () => {
  it("only cites questions and CLOs that exist, grounded in scores", () => {
    const fb = generateFeedback(analyse(base([10, 3, 4], ["", "Inserted into wrong subtree", ""])), "Midterm");
    const all = [fb.overall_summary, ...fb.strengths, ...fb.improvements, ...fb.recommendations.map((r) => r.text), fb.encouragement].join(" ");
    for (const m of all.matchAll(/Q(\d+)/g)) expect([1, 2, 3]).toContain(Number(m[1]));
    for (const m of all.matchAll(/CLO\d+/g)) expect(["CLO1", "CLO2"]).toContain(m[0]);
    expect(fb.overall_summary).toContain("17 out of 30");
    expect(fb.strengths.join(" ")).toContain("CLO1");
    expect(fb.improvements.join(" ")).toContain("Inserted into wrong subtree");
    expect(fb.improvements.join(" ")).toContain("CLO2");
    expect(fb.recommendations.map((r) => r.text).join(" ")).toContain("Lecture 5");
    expect(fb.recommendations.some((r) => r.category === "support")).toBe(true);
  });

  it("does not invent weaknesses for a perfect score", () => {
    const fb = generateFeedback(analyse(base([10, 10, 10])), "Midterm");
    expect(fb.improvements).toEqual([]);
    expect(fb.strengths.length).toBeGreaterThan(0);
    expect(fb.recommendations.length).toBe(1);
    expect(fb.recommendations[0].category).toBe("extension");
  });

  it("uses the common-mistake note only where marks were lost", () => {
    const fb = generateFeedback(analyse(base([2, 10, 10])), "Midterm");
    const text = fb.improvements.join(" ");
    expect(text).toContain("Confusing best and worst case");
    expect(text).not.toContain("Forgetting to rebalance");
  });

  it("mentions improvement over previous assessment only when true", () => {
    const up = generateFeedback(analyse({ ...base([8, 8, 8]), previous_pcts: [50] }), "Midterm");
    expect(up.encouragement).toContain("improved from 50%");
    const down = generateFeedback(analyse({ ...base([8, 8, 8]), previous_pcts: [95] }), "Midterm");
    expect(down.encouragement).not.toContain("improved");
  });

  it("handles assessments graded as a single total", () => {
    const fb = generateFeedback(
      analyse({ assessment: { title: "Lab 1", type: "lab", max_score: 20, pass_threshold: 60, clo_target: 70 }, questions: [], clos, total_score: 15, answers: [] }),
      "Lab 1",
    );
    expect(fb.overall_summary).toContain("15 out of 20 (75%)");
    expect(fb.recommendations.length).toBeGreaterThan(0);
  });
});
