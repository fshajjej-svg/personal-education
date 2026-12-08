import Papa from "papaparse";
import { z } from "zod";

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 2000;

export type Row = Record<string, string>;

const normaliseHeader = (h: string) => h.trim().toLowerCase().replace(/[\s-]+/g, "_");

/** Parses CSV text into rows keyed by normalised header. */
export function parseCsv(text: string): Row[] {
  const out = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ""), {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: normaliseHeader,
  });
  if (out.errors.length && out.data.length === 0) throw new Error(`CSV could not be parsed: ${out.errors[0].message}`);
  return out.data.map((r) =>
    Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "string" ? v.trim() : String(v ?? "")])),
  );
}

/** Parses an uploaded CSV or XLSX file (server-side) after validating size and type. */
export async function parseUpload(file: File): Promise<Row[]> {
  if (!file || file.size === 0) throw new Error("Please choose a file to import.");
  if (file.size > MAX_IMPORT_BYTES) throw new Error("File is larger than 2 MB.");
  const name = file.name.toLowerCase();
  let rows: Row[];
  if (name.endsWith(".csv")) {
    rows = parseCsv(await file.text());
  } else if (name.endsWith(".xlsx")) {
    const buf = Buffer.from(await file.arrayBuffer());
    // XLSX files are ZIP archives: check the magic number before parsing.
    if (buf[0] !== 0x50 || buf[1] !== 0x4b) throw new Error("File is not a valid .xlsx workbook.");
    const { default: readXlsxFile } = await import("read-excel-file/node");
    const sheet = await readXlsxFile(buf);
    if (sheet.length < 2) throw new Error("The spreadsheet has no data rows.");
    const headers = sheet[0].map((h) => normaliseHeader(String(h ?? "")));
    rows = sheet.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] == null ? "" : String(r[i]).trim()])));
    rows = rows.filter((r) => Object.values(r).some((v) => v !== ""));
  } else {
    throw new Error("Only .csv and .xlsx files are supported.");
  }
  if (rows.length === 0) throw new Error("The file has no data rows.");
  if (rows.length > MAX_IMPORT_ROWS) throw new Error(`Too many rows (max ${MAX_IMPORT_ROWS}).`);
  return rows;
}

export const StudentRowSchema = z.object({
  email: z.string().trim().toLowerCase().email("invalid email"),
  full_name: z.string().trim().min(1, "name is required").max(120),
  student_number: z
    .string()
    .trim()
    .max(40)
    .regex(/^[A-Za-z0-9_-]*$/, "student number may only contain letters, digits, - and _")
    .optional()
    .default(""),
});
export type StudentRow = z.infer<typeof StudentRowSchema>;

export function validateStudentRows(rows: Row[]) {
  const valid: StudentRow[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  rows.forEach((raw, i) => {
    const r = {
      email: raw.email ?? raw.e_mail ?? "",
      full_name: raw.full_name ?? raw.name ?? raw.student_name ?? "",
      student_number: raw.student_number ?? raw.student_id ?? raw.id ?? "",
    };
    const parsed = StudentRowSchema.safeParse(r);
    if (!parsed.success) {
      errors.push(`Row ${i + 2}: ${parsed.error.issues.map((x) => x.message).join(", ")}`);
    } else if (seen.has(parsed.data.email)) {
      errors.push(`Row ${i + 2}: duplicate email ${parsed.data.email}`);
    } else {
      seen.add(parsed.data.email);
      valid.push(parsed.data);
    }
  });
  return { valid, errors };
}

export interface GradeRow {
  email: string;
  student_number: string;
  total: number | null;
  scores: Record<number, number>;
  notes: Record<number, string>;
  responses: Record<number, string>;
}

/**
 * Grade import format: one row per student, identified by `email` or
 * `student_number`, with columns `q1`, `q2`, ... (scores) and optional
 * `q1_note`, `q1_response`. For assessments without questions use `total`.
 */
export function validateGradeRows(rows: Row[], questions: { number: number; max_score: number }[], maxScore: number) {
  const valid: GradeRow[] = [];
  const errors: string[] = [];
  const qMax = new Map(questions.map((q) => [q.number, Number(q.max_score)]));
  rows.forEach((raw, i) => {
    const line = i + 2;
    const email = (raw.email ?? "").toLowerCase();
    const sn = raw.student_number ?? raw.student_id ?? "";
    if (!email && !sn) {
      errors.push(`Row ${line}: needs an email or student_number column`);
      return;
    }
    const scores: Record<number, number> = {};
    const notes: Record<number, string> = {};
    const responses: Record<number, string> = {};
    let rowOk = true;
    for (const [key, value] of Object.entries(raw)) {
      const m = key.match(/^q(\d+)(?:_(note|response))?$/);
      if (!m) continue;
      const n = Number(m[1]);
      if (!qMax.has(n)) {
        errors.push(`Row ${line}: column ${key} does not match any question`);
        rowOk = false;
        continue;
      }
      if (m[2] === "note") notes[n] = value.slice(0, 1000);
      else if (m[2] === "response") responses[n] = value.slice(0, 2000);
      else if (value !== "") {
        const v = Number(value);
        if (!Number.isFinite(v) || v < 0 || v > qMax.get(n)!) {
          errors.push(`Row ${line}: Q${n} score "${value}" must be between 0 and ${qMax.get(n)}`);
          rowOk = false;
        } else scores[n] = v;
      }
    }
    let total: number | null = null;
    if (questions.length === 0) {
      const v = Number(raw.total ?? raw.score ?? "");
      if (raw.total === undefined && raw.score === undefined) {
        errors.push(`Row ${line}: needs a total column`);
        rowOk = false;
      } else if (!Number.isFinite(v) || v < 0 || v > maxScore) {
        errors.push(`Row ${line}: total must be between 0 and ${maxScore}`);
        rowOk = false;
      } else total = v;
    } else if (rowOk && Object.keys(scores).length === 0) {
      errors.push(`Row ${line}: no question scores found`);
      rowOk = false;
    }
    if (rowOk) valid.push({ email, student_number: sn, total, scores, notes, responses });
  });
  return { valid, errors };
}
