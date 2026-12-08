import Link from "next/link";
import type { ReactNode } from "react";

export function PageHeader({ title, subtitle, actions, back }: { title: string; subtitle?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {back && (
          <Link href={back.href} className="mb-1 inline-block text-xs font-medium text-slate-500 hover:text-brand-600">
            ← {back.label}
          </Link>
        )}
        <h1>{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

const TONES = {
  slate: "bg-slate-100 text-slate-700",
  green: "bg-emerald-100 text-emerald-700",
  blue: "bg-sky-100 text-sky-700",
  amber: "bg-amber-100 text-amber-800",
  red: "bg-red-100 text-red-700",
  brand: "bg-brand-100 text-brand-700",
} as const;
export type Tone = keyof typeof TONES;

export function Badge({ tone = "slate", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>{children}</span>;
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone }) {
  const color = tone === "red" ? "text-red-600" : tone === "green" ? "text-emerald-600" : "text-slate-900";
  return (
    <div className="card">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${color}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function toneForPct(p: number, target = 60): Tone {
  if (p >= 85) return "green";
  if (p >= 70) return "blue";
  if (p >= target) return "amber";
  return "red";
}

const BAR = { green: "bg-emerald-500", blue: "bg-sky-500", amber: "bg-amber-500", red: "bg-red-500", slate: "bg-slate-400", brand: "bg-brand-500" };

export function Progress({ value, tone, label, target }: { value: number; tone?: Tone; label?: ReactNode; target?: number }) {
  const t = tone ?? toneForPct(value);
  const v = Math.max(0, Math.min(100, value));
  return (
    <div>
      {label && (
        <div className="mb-1 flex justify-between text-xs text-slate-600">
          <span className="truncate pr-2">{label}</span>
          <span className="font-medium">{value.toFixed(0)}%</span>
        </div>
      )}
      <div className="relative h-2 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full rounded-full ${BAR[t]}`} style={{ width: `${v}%` }} />
        {target !== undefined && <div className="absolute top-0 h-full w-0.5 bg-slate-700/60" style={{ left: `${target}%` }} title={`Target ${target}%`} />}
      </div>
    </div>
  );
}

export function BarChart({ data, max, unit = "" }: { data: { label: string; value: number; tone?: Tone; hint?: string }[]; max?: number; unit?: string }) {
  const m = max ?? Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="flex h-48 items-end gap-2" role="img" aria-label="Bar chart">
      {data.map((d) => (
        <div key={d.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={d.hint ?? `${d.label}: ${d.value}${unit}`}>
          <span className="text-xs font-medium text-slate-600">
            {Number.isInteger(d.value) ? d.value : d.value.toFixed(1)}
            {unit}
          </span>
          <div className={`w-full max-w-12 rounded-t-md ${BAR[d.tone ?? "brand"]}`} style={{ height: `${(d.value / m) * 100}%`, minHeight: d.value > 0 ? 4 : 0 }} />
          <span className="w-full truncate text-center text-[11px] text-slate-500">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

export function LineChart({ points, target }: { points: { label: string; value: number }[]; target?: number }) {
  if (points.length === 0) return <Empty>No data yet.</Empty>;
  const W = 600, H = 200, P = 28;
  const x = (i: number) => (points.length === 1 ? W / 2 : P + (i * (W - 2 * P)) / (points.length - 1));
  const y = (v: number) => H - P - (v / 100) * (H - 2 * P);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.value)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Performance trend">
      {[0, 25, 50, 75, 100].map((g) => (
        <g key={g}>
          <line x1={P} x2={W - P} y1={y(g)} y2={y(g)} stroke="#e2e8f0" />
          <text x={4} y={y(g) + 4} fontSize="10" fill="#94a3b8">{g}</text>
        </g>
      ))}
      {target !== undefined && <line x1={P} x2={W - P} y1={y(target)} y2={y(target)} stroke="#f59e0b" strokeDasharray="4 4" />}
      <path d={d} fill="none" stroke="#4f46e5" strokeWidth="2.5" />
      {points.map((p, i) => (
        <g key={i}>
          <circle cx={x(i)} cy={y(p.value)} r="4" fill="#4f46e5" />
          <text x={x(i)} y={y(p.value) - 9} fontSize="11" textAnchor="middle" fill="#334155">{p.value.toFixed(0)}%</text>
          <text x={x(i)} y={H - 8} fontSize="10" textAnchor="middle" fill="#64748b">{p.label.length > 14 ? p.label.slice(0, 13) + "…" : p.label}</text>
        </g>
      ))}
    </svg>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{children}</div>;
}

export function Notice({ searchParams }: { searchParams: { notice?: string; error?: string } }) {
  if (searchParams.error)
    return <div className="mb-4 whitespace-pre-line rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{searchParams.error}</div>;
  if (searchParams.notice)
    return <div className="mb-4 whitespace-pre-line rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{searchParams.notice}</div>;
  return null;
}

export function StatusBadge({ status }: { status: string | null | undefined }) {
  if (!status) return <Badge>Not generated</Badge>;
  const tone: Tone = status === "published" || status === "sent" ? "green" : status === "approved" ? "blue" : status === "failed" ? "red" : status === "skipped" ? "amber" : "slate";
  return <Badge tone={tone}>{status[0].toUpperCase() + status.slice(1)}</Badge>;
}

export function Card({ title, actions, children, className = "" }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {title && <h2>{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}
