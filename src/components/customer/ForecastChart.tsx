import React, { useEffect, useRef, useState } from 'react';
import { monthName, type ForecastMonth, type MonthValue } from '../../utils/forecasting.ts';
import { format, mutedCls } from './growthUi.ts';

const shortMonth = (ym: string) => monthName(ym).slice(0, 3);

interface ForecastChartProps {
  title: string;
  unit: 'usd' | 'count';
  history: MonthValue[];
  months: ForecastMonth[];
  goal: number | null;
}

const HEIGHT = 240;
const PAD = { top: 16, right: 16, bottom: 26, left: 56 };

/** 0 and three or four round steps above it. */
function ticks(max: number): number[] {
  const rough = Math.max(max, 1) / 4;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].find((m) => m * size >= rough)! * size);
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

/** Finished months as a line, then the range for the next months with the likely value as dots. */
export function ForecastChart({ title, unit, history, months, goal }: ForecastChartProps) {
  const box = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(640);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry.contentRect.width)));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const past = history.slice(-18);
  const points = [...past.map((h) => ({ ym: h.ym, value: h.value, range: null as ForecastMonth | null })), ...months.map((m) => ({ ym: m.ym, value: m.likely, range: m }))];
  const scale = ticks(Math.max(...past.map((h) => h.value), ...months.map((m) => m.high), goal ?? 0));
  const top = scale.at(-1)!;
  const x = (i: number) => PAD.left + (i * (width - PAD.left - PAD.right)) / Math.max(1, points.length - 1);
  const y = (v: number) => HEIGHT - PAD.bottom - (Math.max(0, v) / top) * (HEIGHT - PAD.top - PAD.bottom);
  const last = past.length - 1;
  const line = past.map((h, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(h.value)}`).join('');
  const next = months.map((m, i) => [last + 1 + i, m] as const);
  const start = `${x(last)},${y(past[last].value)}`;
  const band = `M${start}${next.map(([i, m]) => `L${x(i)},${y(m.high)}`).join('')}${[...next].reverse().map(([i, m]) => `L${x(i)},${y(m.low)}`).join('')}Z`;
  const ahead = `M${start}${next.map(([i, m]) => `L${x(i)},${y(m.likely)}`).join('')}`;
  const every = Math.ceil((points.length * 44) / (width - PAD.left - PAD.right));
  const axis = (v: number) => {
    const short = top >= 10_000 && v >= 1000 ? `${v / 1000}K` : v.toLocaleString('en-US');
    return unit === 'usd' ? `$${short}` : short;
  };
  const shown = at === null ? null : points[at];
  const move = (step: number) => setAt((cur) => Math.min(points.length - 1, Math.max(0, (cur ?? last) + step)));

  return (
    <div className="space-y-2">
      <ul className={`flex flex-wrap gap-x-4 gap-y-1 ${mutedCls}`}>
        <li className="flex items-center gap-1.5"><svg width="18" height="8" aria-hidden="true"><path d="M0 4H18" strokeWidth="2" className="stroke-[#257de0] dark:stroke-[#338ced]" /></svg> Recorded</li>
        <li className="flex items-center gap-1.5"><svg width="18" height="8" aria-hidden="true"><path d="M0 4H18" strokeWidth="2" strokeDasharray="4 3" className="stroke-[#257de0] dark:stroke-[#338ced]" /></svg> Most likely</li>
        <li className="flex items-center gap-1.5"><svg width="18" height="10" aria-hidden="true"><rect width="18" height="10" rx="2" className="fill-[#257de0]/20 dark:fill-[#338ced]/25" /></svg> Range</li>
      </ul>
      <div
        ref={box}
        role="img"
        tabIndex={0}
        aria-label={`${title} per month. The same numbers are in the table below. Use the arrow keys to read single months.`}
        className="relative rounded focus-visible:outline-2 focus-visible:outline-orange-500"
        onPointerMove={(e) => {
          const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
          setAt(Math.min(points.length - 1, Math.max(0, Math.round(((px - PAD.left) / (width - PAD.left - PAD.right)) * (points.length - 1)))));
        }}
        onPointerLeave={() => setAt(null)}
        onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            move(e.key === 'ArrowRight' ? 1 : -1);
          }
        }}
      >
        <svg width={width} height={HEIGHT} className="block" aria-hidden="true">
          {scale.map((v) => (
            <g key={v}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} className="stroke-slate-200 dark:stroke-slate-800" />
              <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end" className="fill-slate-500 dark:fill-slate-400 text-[11px] tabular-nums">{axis(v)}</text>
            </g>
          ))}
          {points.map((p, i) => ((points.length - 1 - i) % every === 0 ? <text key={p.ym} x={x(i)} y={HEIGHT - 8} textAnchor={i === points.length - 1 ? 'end' : 'middle'} className="fill-slate-500 dark:fill-slate-400 text-[11px]">{shortMonth(p.ym)}</text> : null))}
          {goal !== null && (
            <g>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(goal)} y2={y(goal)} strokeWidth="1.5" strokeDasharray="6 4" className="stroke-slate-500 dark:stroke-slate-400" />
              <text x={PAD.left + 6} y={y(goal) - 5} className="fill-slate-600 dark:fill-slate-300 text-[11px]">Goal this month {format(goal, unit)}</text>
            </g>
          )}
          <path d={band} className="fill-[#257de0]/15 dark:fill-[#338ced]/20" />
          <path d={line} fill="none" strokeWidth="9" strokeLinejoin="round" strokeLinecap="round" className="stroke-[#338ced] opacity-25 blur-[5px]" />
          <path d={line} fill="none" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" className="stroke-[#257de0] dark:stroke-[#338ced]" />
          <path d={ahead} fill="none" strokeWidth="2" strokeDasharray="5 4" strokeLinejoin="round" className="stroke-[#257de0] dark:stroke-[#338ced]" />
          <path d={line} fill="none" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" transform="translate(0 -1.2)" className="stroke-white/60" />
          {next.map(([i, m]) => <circle key={m.ym} cx={x(i)} cy={y(m.likely)} r="4" strokeWidth="2" className="fill-[#257de0] dark:fill-[#338ced] stroke-white dark:stroke-slate-900" />)}
          {at !== null && <line x1={x(at)} x2={x(at)} y1={PAD.top} y2={HEIGHT - PAD.bottom} className="stroke-slate-400 dark:stroke-slate-500" />}
          {shown && !shown.range && <circle cx={x(at!)} cy={y(shown.value)} r="4" strokeWidth="2" className="fill-[#257de0] dark:fill-[#338ced] stroke-white dark:stroke-slate-900" />}
        </svg>
        {shown && (
          <div role="status" className="pointer-events-none absolute top-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs shadow-lg whitespace-nowrap" style={x(at!) > width / 2 ? { right: width - x(at!) + 10 } : { left: x(at!) + 10 }}>
            <p className="font-semibold text-sm">{shown.range ? `${format(shown.range.low, unit)} to ${format(shown.range.high, unit)}` : format(shown.value, unit)}</p>
            <p className={mutedCls}>{monthName(shown.ym)}{shown.range ? `, most likely ${format(shown.value, unit)}` : ''}</p>
          </div>
        )}
      </div>
    </div>
  );
}
