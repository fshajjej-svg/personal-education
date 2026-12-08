import type { Analysis } from "@/lib/feedback/engine";
import { Badge, Progress, toneForPct } from "@/components/ui";

export function ScoreRing({ pct, label }: { pct: number; label?: string }) {
  const r = 42, c = 2 * Math.PI * r;
  const color = pct >= 85 ? "#10b981" : pct >= 70 ? "#0ea5e9" : pct >= 60 ? "#f59e0b" : "#ef4444";
  return (
    <svg viewBox="0 0 100 100" className="h-28 w-28" role="img" aria-label={`${pct.toFixed(0)} percent`}>
      <circle cx="50" cy="50" r={r} fill="none" stroke="#e2e8f0" strokeWidth="9" />
      <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="9" strokeLinecap="round" strokeDasharray={`${(pct / 100) * c} ${c}`} transform="rotate(-90 50 50)" />
      <text x="50" y="52" textAnchor="middle" fontSize="20" fontWeight="700" fill="#0f172a">{pct.toFixed(0)}%</text>
      {label && <text x="50" y="68" textAnchor="middle" fontSize="9" fill="#64748b">{label}</text>}
    </svg>
  );
}

export function CloBreakdown({ analysis }: { analysis: Analysis }) {
  if (!analysis.clos.length) return <p className="text-sm text-slate-500">No CLOs are mapped to this assessment.</p>;
  return (
    <ul className="space-y-4">
      {analysis.clos.map((c) => (
        <li key={c.clo_id}>
          <div className="mb-1 flex items-start justify-between gap-2 text-sm">
            <span><Badge tone="brand">{c.code}</Badge> <span className="text-slate-700">{c.description}</span></span>
            <Badge tone={c.achieved ? "green" : "red"}>{c.achieved ? "Achieved" : "Not yet"}</Badge>
          </div>
          <Progress value={c.pct} target={analysis.clo_target} label={`${c.question_numbers.map((n) => `Q${n}`).join(", ")}`} />
        </li>
      ))}
    </ul>
  );
}

export function QuestionBreakdown({ analysis, showClass = true }: { analysis: Analysis; showClass?: boolean }) {
  if (!analysis.questions.length) return <p className="text-sm text-slate-500">This assessment was graded as a single total score.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead>
          <tr><th>Q</th><th>Topic</th><th>CLOs</th><th>Score</th><th className="w-40">%</th>{showClass && <th>Class avg</th>}</tr>
        </thead>
        <tbody>
          {analysis.questions.map((q) => (
            <tr key={q.question_id}>
              <td className="font-semibold">Q{q.number}</td>
              <td>
                {q.topic || "—"}
                {q.note && <div className="mt-1 text-xs text-slate-500">Note: {q.note}</div>}
              </td>
              <td className="whitespace-nowrap">{q.clo_codes.map((c) => <Badge key={c} tone="brand">{c}</Badge>)}</td>
              <td className="whitespace-nowrap">{q.score}/{q.max_score} {q.correct ? <span className="text-emerald-600" aria-label="correct">✓</span> : <span className="text-red-500" aria-label="not fully correct">✗</span>}</td>
              <td><Progress value={q.pct} tone={toneForPct(q.pct)} /></td>
              {showClass && <td className="text-slate-500">{q.class_avg_pct === null ? "—" : `${q.class_avg_pct}%`}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
