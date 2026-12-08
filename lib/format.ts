export function pct(value: number, digits = 0): string {
  return `${value.toFixed(digits)}%`;
}

export function round(value: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

export function fmtDate(value: string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function fmtDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function band(percentage: number): { label: string; tone: "green" | "blue" | "amber" | "red" } {
  if (percentage >= 90) return { label: "Excellent", tone: "green" };
  if (percentage >= 75) return { label: "Good", tone: "blue" };
  if (percentage >= 60) return { label: "Satisfactory", tone: "amber" };
  return { label: "Needs support", tone: "red" };
}
