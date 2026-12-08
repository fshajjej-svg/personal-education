import { describe, expect, it } from "vitest";
import { parseCsv, validateGradeRows, validateStudentRows } from "@/lib/importers";

describe("student import", () => {
  it("normalises headers and validates rows", () => {
    const rows = parseCsv("Email,Full Name,Student Number\nA@Uni.edu,Ann Lee,123\nbad-email,Bob,\nA@uni.edu,Dup,\n,No Email,9");
    const { valid, errors } = validateStudentRows(rows);
    expect(valid).toEqual([{ email: "a@uni.edu", full_name: "Ann Lee", student_number: "123" }]);
    expect(errors).toHaveLength(3);
    expect(errors.join(" ")).toContain("duplicate");
  });

  it("rejects unsafe student numbers", () => {
    const { errors } = validateStudentRows(parseCsv("email,full_name,student_number\nx@y.edu,X,=CMD()"));
    expect(errors).toHaveLength(1);
  });
});

describe("grade import", () => {
  const qs = [{ number: 1, max_score: 10 }, { number: 2, max_score: 5 }];
  it("accepts valid per-question scores with notes", () => {
    const { valid, errors } = validateGradeRows(parseCsv("email,Q1,Q2,Q2_note\na@u.edu,8,4.5,Missed edge case"), qs, 15);
    expect(errors).toEqual([]);
    expect(valid[0].scores).toEqual({ 1: 8, 2: 4.5 });
    expect(valid[0].notes[2]).toBe("Missed edge case");
  });
  it("rejects out-of-range scores and unknown questions", () => {
    const { valid, errors } = validateGradeRows(parseCsv("email,Q1,Q3\na@u.edu,11,2"), qs, 15);
    expect(valid).toHaveLength(0);
    expect(errors.length).toBe(2);
  });
  it("uses total column when there are no questions", () => {
    const { valid } = validateGradeRows(parseCsv("student_number,total\n123,17"), [], 20);
    expect(valid[0].total).toBe(17);
  });
});
