import React, { useState } from 'react';
import type { TimestampPoint } from '../../utils/timeSeriesHelpers.ts';
import { formatCurrency } from '../../utils/bosMetrics.ts';

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;
const shortDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * Small line from stored records. A day further away in time is further away on the line, and a
 * total keeps its value until the next record changes it.
 */
export function HistoryLine({ points, caption, stroke }: { points: TimestampPoint[]; caption: string; stroke: string }) {
  if (points.length < 2) {
    return (
      <div className="mt-2 flex h-11 items-center text-[10px] text-slate-500 dark:text-slate-400">
        {points.length === 0 ? 'No history yet' : 'History starts today'}
      </div>
    );
  }
  const first = dayNumber(points[0].date);
  const span = dayNumber(points[points.length - 1].date) - first;
  const values = points.map((p) => p.value);
  const min = Math.min(0, ...values);
  const range = Math.max(...values, min + 1) - min;
  const x = (p: TimestampPoint) => (((dayNumber(p.date) - first) / span) * 100).toFixed(2);
  const y = (p: TimestampPoint) => (28 - ((p.value - min) / range) * 24).toFixed(2);
  const path = points.map((p, i) => (i === 0 ? `M ${x(p)} ${y(p)}` : `H ${x(p)} V ${y(p)}`)).join(' ');
  const range2 = `${shortDate(points[0].date)} – ${shortDate(points[points.length - 1].date)}`;
  return (
    <div className="mt-2">
      <svg viewBox="0 0 100 30" className="h-7 w-full overflow-visible" preserveAspectRatio="none" role="img" aria-label={`${caption}, ${range2}`}>
        <path d={path} fill="none" stroke={stroke} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <div className="flex justify-between gap-2 text-[9px] text-slate-500 dark:text-slate-400">
        <span className="truncate">{caption}</span>
        <span className="shrink-0 tabular-nums">{range2}</span>
      </div>
    </div>
  );
}

export interface LedgerPoint {
  date: string;
  rev: number;
  exp: number;
  net: number;
}

const SERIES = [
  { key: 'rev', label: 'Revenue', color: '#f97316' },
  { key: 'exp', label: 'Expenses', color: '#0ea5e9' },
  { key: 'net', label: 'Net profit', color: '#16a34a' },
] as const;

/** Running totals of the posted ledger entries. A loss goes below the zero line. */
export function LedgerChart({ points }: { points: LedgerPoint[] }) {
  const [active, setActive] = useState<number | null>(null);
  const first = dayNumber(points[0].date);
  const span = Math.max(1, dayNumber(points[points.length - 1].date) - first);
  const values = points.flatMap((p) => [p.rev, p.exp, p.net]);
  const low = Math.min(0, ...values);
  const high = Math.max(...values, low + 1);
  const x = (date: string) => 62 + ((dayNumber(date) - first) / span) * 484;
  const y = (value: number) => 150 - ((value - low) / (high - low)) * 136;
  const shown = points[active ?? points.length - 1];
  const ticks = Array.from(new Set([low, 0, high]));

  const pick = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * 560;
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(x(p.date) - at) < Math.abs(x(points[best].date) - at)) best = i;
    });
    setActive(best);
  };

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
        <span className="tabular-nums text-slate-500 dark:text-slate-400">{shortDate(shown.date)}</span>
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />
            {s.label} <strong className="tabular-nums">{formatCurrency(shown[s.key])}</strong>
          </span>
        ))}
      </div>
      <svg
        viewBox="0 0 560 172"
        className="h-44 w-full"
        role="img"
        aria-label="Running totals of revenue, expenses and net profit"
        onPointerMove={pick}
        onPointerLeave={() => setActive(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1="62" x2="546" y1={y(t)} y2={y(t)} stroke="rgba(148,163,184,0.25)" />
            <text x="56" y={y(t) + 3} textAnchor="end" className="fill-slate-500 text-[9px] tabular-nums">
              {Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(t)}
            </text>
          </g>
        ))}
        {SERIES.map((s) => (
          <g key={s.key}>
            <path
              d={points.map((p, i) => (i === 0 ? `M ${x(p.date)} ${y(p[s.key])}` : `H ${x(p.date)} V ${y(p[s.key])}`)).join(' ')}
              fill="none"
              stroke={s.color}
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <circle cx={x(shown.date)} cy={y(shown[s.key])} r="4" fill={s.color} className="stroke-white dark:stroke-[#0c1322]" strokeWidth="2" />
          </g>
        ))}
        {active !== null && <line x1={x(shown.date)} x2={x(shown.date)} y1="14" y2="150" stroke="rgba(148,163,184,0.5)" />}
        <text x="62" y="168" className="fill-slate-500 text-[9px]">{shortDate(points[0].date)}</text>
        {points.length > 1 && (
          <text x="546" y="168" textAnchor="end" className="fill-slate-500 text-[9px]">{shortDate(points[points.length - 1].date)}</text>
        )}
      </svg>
    </div>
  );
}
