import { useState } from 'react';
import type { AccentColor } from '../types/os';
import type { TimeSeriesPoint, WorkforceBreakdown } from '../utils/metrics';
import { formatCurrency } from '../utils/metrics';

const ACCENT_HEX: Record<AccentColor, { line: string; fill: string }> = {
  orange: { line: '#f97316', fill: 'rgba(249,115,22,0.28)' },
  purple: { line: '#a855f7', fill: 'rgba(168,85,247,0.28)' },
  green: { line: '#22c55e', fill: 'rgba(34,197,94,0.26)' },
  blue: { line: '#3b82f6', fill: 'rgba(59,130,246,0.28)' },
  pink: { line: '#d946ef', fill: 'rgba(217,70,239,0.28)' },
  cyan: { line: '#06b6d4', fill: 'rgba(6,182,212,0.26)' },
};

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    const cx = (prev.x + curr.x) / 2;
    d += ` C ${cx} ${prev.y}, ${cx} ${curr.y}, ${curr.x} ${curr.y}`;
  }
  return d;
}

export function Sparkline({
  data,
  color,
  height = 28,
  idSuffix = 'sp',
}: {
  data: number[];
  color: AccentColor;
  height?: number;
  idSuffix?: string;
}) {
  const width = 180;
  const max = Math.max(...data, 1);
  const rawMin = Math.min(...data);
  const pad = Math.max(1, (max - rawMin) * 0.22);
  const min = rawMin - pad;
  const span = Math.max(1, max + pad * 0.25 - min);

  const pts = data.map((v, i) => ({
    x: (i / Math.max(1, data.length - 1)) * width,
    y: height - 3 - ((v - min) / span) * (height - 6),
  }));

  const linePath = buildSmoothPath(pts);
  const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;
  const palette = ACCENT_HEX[color];
  const gradId = `sg-${idSuffix}-${color}`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full overflow-visible"
      style={{ height }}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={palette.line} stopOpacity="0.32" />
          <stop offset="100%" stopColor={palette.line} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path d={linePath} fill="none" stroke={palette.line} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function BusinessPerformanceChart({
  data,
}: {
  data: TimeSeriesPoint[];
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [visible, setVisible] = useState({
    revenue: true,
    expenses: true,
    profit: true,
  });

  const width = 620;
  const height = 166;
  const padLeft = 36;
  const padRight = 12;
  const padTop = 10;
  const padBottom = 22;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(
    25000,
    ...data.flatMap((d) => [
      visible.revenue ? d.revenue : 0,
      visible.expenses ? d.expenses : 0,
      visible.profit ? d.profit : 0,
    ])
  );
  const yMax = Math.ceil(maxVal / 5000) * 5000;
  const ticks = [0, 5000, 10000, 15000, 20000, yMax].filter(
    (v, i, arr) => v <= yMax && arr.indexOf(v) === i
  );

  const xAt = (i: number) => padLeft + (i / Math.max(1, data.length - 1)) * plotW;
  const yAt = (v: number) => padTop + plotH - (v / Math.max(1, yMax)) * plotH;

  const revPts = data.map((d, i) => ({ x: xAt(i), y: yAt(d.revenue) }));
  const expPts = data.map((d, i) => ({ x: xAt(i), y: yAt(d.expenses) }));
  const profPts = data.map((d, i) => ({ x: xAt(i), y: yAt(d.profit) }));

  const revLine = buildSmoothPath(revPts);
  const expLine = buildSmoothPath(expPts);
  const profLine = buildSmoothPath(profPts);

  const activePoint = hoverIdx !== null ? data[hoverIdx] : null;

  return (
    <div className="flex flex-col h-full">
      {/* Legend toggles */}
      <div className="flex items-center justify-center gap-5 mb-1.5 text-[11px]">
        <button
          type="button"
          onClick={() => setVisible((v) => ({ ...v, revenue: !v.revenue }))}
          className={`flex items-center gap-1.5 transition-opacity cursor-pointer whitespace-nowrap shrink-0 ${
            visible.revenue ? 'opacity-100 text-slate-700 dark:text-slate-200' : 'opacity-40 text-slate-500'
          }`}
        >
          <span className="w-2 h-2 rounded-[2px] bg-[#f97316]" />
          Revenue
        </button>
        <button
          type="button"
          onClick={() => setVisible((v) => ({ ...v, expenses: !v.expenses }))}
          className={`flex items-center gap-1.5 transition-opacity cursor-pointer whitespace-nowrap shrink-0 ${
            visible.expenses ? 'opacity-100 text-slate-700 dark:text-slate-200' : 'opacity-40 text-slate-500'
          }`}
        >
          <span className="w-2 h-2 rounded-[2px] bg-[#3b82f6]" />
          Expenses
        </button>
        <button
          type="button"
          onClick={() => setVisible((v) => ({ ...v, profit: !v.profit }))}
          className={`flex items-center gap-1.5 transition-opacity cursor-pointer whitespace-nowrap shrink-0 ${
            visible.profit ? 'opacity-100 text-slate-700 dark:text-slate-200' : 'opacity-40 text-slate-500'
          }`}
        >
          <span className="w-2 h-2 rounded-[2px] bg-[#22c55e]" />
          Profit
        </button>
      </div>

      <div className="relative flex-1 min-h-[155px]">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full overflow-visible">
          <defs>
            <linearGradient id="revArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f97316" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#f97316" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="expArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#3b82f6" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="profArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#22c55e" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#22c55e" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Horizontal gridlines */}
          {ticks.map((t) => {
            const y = yAt(t);
            return (
              <g key={t}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800/90"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono tabular-nums"
                >
                  {t === 0 ? '0' : `${Math.round(t / 1000)}K`}
                </text>
              </g>
            );
          })}

          {/* Vertical subtle guide lines */}
          {data.map((d, i) => (
            <line
              key={`vl-${d.label}`}
              x1={xAt(i)}
              y1={padTop}
              x2={xAt(i)}
              y2={padTop + plotH}
              stroke="currentColor"
              className={
                hoverIdx === i
                  ? 'text-orange-400/50'
                  : 'text-slate-200/40 dark:text-slate-800/40'
              }
              strokeWidth={hoverIdx === i ? '1.5' : '1'}
            />
          ))}

          {/* Series paths */}
          {visible.revenue && (
            <>
              <path d={`${revLine} L ${xAt(data.length - 1)} ${padTop + plotH} L ${xAt(0)} ${padTop + plotH} Z`} fill="url(#revArea)" />
              <path d={revLine} fill="none" stroke="#f97316" strokeWidth="2.5" />
              {revPts.map((p, i) => (
                <circle
                  key={`rv-${i}`}
                  cx={p.x}
                  cy={p.y}
                  r={hoverIdx === i ? 5 : 3.5}
                  fill="#0c1322"
                  stroke="#f97316"
                  strokeWidth="2.2"
                />
              ))}
            </>
          )}

          {visible.expenses && (
            <>
              <path d={`${expLine} L ${xAt(data.length - 1)} ${padTop + plotH} L ${xAt(0)} ${padTop + plotH} Z`} fill="url(#expArea)" />
              <path d={expLine} fill="none" stroke="#3b82f6" strokeWidth="2.5" />
              {expPts.map((p, i) => (
                <circle
                  key={`ex-${i}`}
                  cx={p.x}
                  cy={p.y}
                  r={hoverIdx === i ? 5 : 3.5}
                  fill="#0c1322"
                  stroke="#3b82f6"
                  strokeWidth="2.2"
                />
              ))}
            </>
          )}

          {visible.profit && (
            <>
              <path d={`${profLine} L ${xAt(data.length - 1)} ${padTop + plotH} L ${xAt(0)} ${padTop + plotH} Z`} fill="url(#profArea)" />
              <path d={profLine} fill="none" stroke="#22c55e" strokeWidth="2.5" />
              {profPts.map((p, i) => (
                <circle
                  key={`pr-${i}`}
                  cx={p.x}
                  cy={p.y}
                  r={hoverIdx === i ? 5 : 3.5}
                  fill="#0c1322"
                  stroke="#22c55e"
                  strokeWidth="2.2"
                />
              ))}
            </>
          )}

          {/* X-axis labels */}
          {data.map((d, i) => (
            <text
              key={`xl-${d.label}`}
              x={xAt(i)}
              y={height - 6}
              textAnchor="middle"
              className="fill-slate-500 dark:fill-slate-400 text-[10px] font-medium"
            >
              {d.label}
            </text>
          ))}

          {/* Interactive hover columns */}
          {data.map((d, i) => {
            const colW = plotW / Math.max(1, data.length);
            return (
              <rect
                key={`hit-${d.label}`}
                x={xAt(i) - colW / 2}
                y={padTop}
                width={colW}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
                onMouseLeave={() => setHoverIdx(null)}
                className="cursor-pointer"
              />
            );
          })}
        </svg>

        {activePoint && hoverIdx !== null && (
          <div
            className="pointer-events-none absolute top-2 z-10 rounded-lg border border-slate-200 dark:border-slate-700/90 bg-white/95 dark:bg-[#090f1d]/95 px-3 py-2 text-xs shadow-lg"
            style={{
              left: `${Math.min(72, Math.max(6, (hoverIdx / Math.max(1, data.length - 1)) * 75))}%`,
            }}
          >
            <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">{activePoint.label}</div>
            {visible.revenue && (
              <div className="flex justify-between gap-4 font-mono tabular-nums text-[#f97316]">
                <span>Revenue</span>
                <span>{formatCurrency(activePoint.revenue)}</span>
              </div>
            )}
            {visible.expenses && (
              <div className="flex justify-between gap-4 font-mono tabular-nums text-[#3b82f6]">
                <span>Expenses</span>
                <span>{formatCurrency(activePoint.expenses)}</span>
              </div>
            )}
            {visible.profit && (
              <div className="flex justify-between gap-4 font-mono tabular-nums text-[#22c55e]">
                <span>Profit</span>
                <span>{formatCurrency(activePoint.profit)}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function WorkforceDonut({ breakdown }: { breakdown: WorkforceBreakdown }) {
  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  const activeRatio = Math.max(0.05, Math.min(1, breakdown.activePct / 100));
  const strokeDashoffset = circumference * (1 - activeRatio);

  return (
    <div className="relative flex items-center justify-center w-[124px] h-[124px] shrink-0">
      <svg viewBox="0 0 124 124" className="w-full h-full -rotate-90">
        <defs>
          <linearGradient id="wfRing" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#4ade80" />
            <stop offset="65%" stopColor="#22c55e" />
            <stop offset="100%" stopColor="#16a34a" />
          </linearGradient>
        </defs>
        <circle
          cx="62"
          cy="62"
          r={radius}
          fill="none"
          stroke="currentColor"
          className="text-slate-200 dark:text-slate-700/60"
          strokeWidth="10"
        />
        <circle
          cx="62"
          cy="62"
          r={radius}
          fill="none"
          stroke="url(#wfRing)"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          style={{ transition: 'stroke-dashoffset 450ms cubic-bezier(0.16,1,0.3,1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-[28px] font-bold leading-none font-display tabular-nums text-slate-900 dark:text-white">
          {breakdown.totalAgents}
        </span>
        <span className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
          Total AI Agents
        </span>
      </div>
    </div>
  );
}
