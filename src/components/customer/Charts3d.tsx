import React, { useEffect, useId, useRef, useState } from 'react';
import type { TrendPoint } from '../../utils/businessIntelligence.ts';
import { format } from './growthUi.ts';

/*
 * Charts that look like solid glass on a dark screen. The depth is only decoration: the height of a
 * column and the length of an arc are exact, columns always start at 0, and every value is written out.
 */

/** Checked for color blindness and contrast on the dark screen. The order is fixed. */
const SLICE_COLORS = ['#3987e5', '#199e70', '#c98500', '#9085e9', '#d55181'];
const OTHER_COLOR = '#7c8a99';

const monthShort = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
const compact = (v: number, unit: 'usd' | 'count') =>
  Math.abs(v) < 10_000 ? format(unit === 'usd' ? Math.round(v) : v, unit) : new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1, ...(unit === 'usd' ? { style: 'currency', currency: 'USD' } : {}) }).format(v);

/** The size of the box a chart fills. */
function useSize() {
  const box = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 480, height: 250 });
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: Math.max(220, entry.contentRect.width), height: Math.max(200, entry.contentRect.height) }));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  return [box, size] as const;
}

interface Columns3dProps {
  title: string;
  unit: 'usd' | 'count';
  points: TrendPoint[];
  color: string;
}

export function Columns3d({ title, unit, points, color }: Columns3dProps) {
  const id = useId();
  const [box, { width, height }] = useSize();
  const top = 34;
  const floor = height - 40;
  const max = Math.max(1, ...points.map((p) => p.value ?? 0));
  const band = width / points.length;
  const w = Math.min(64, band * 0.56);
  const ry = Math.min(8, w * 0.14);
  const text = points.map((p) => `${monthShort(p.ym)}: ${p.value === null ? 'not recorded' : format(p.value, unit)}${p.open ? ' so far' : ''}`).join(', ');
  return (
    <div ref={box} role="img" aria-label={`${title} per month. ${text}.`} className="relative w-full min-w-0 min-h-64 flex-1 overflow-hidden">
      <svg width={width} height={height} className="absolute inset-0" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}side`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor={color} stopOpacity="0.75" />
            <stop offset="0.12" stopColor="#fff" stopOpacity="0.65" />
            <stop offset="0.2" stopColor={color} />
            <stop offset="0.62" stopColor={color} stopOpacity="0.72" />
            <stop offset="0.9" stopColor={color} />
            <stop offset="1" stopColor="#fff" stopOpacity="0.45" />
          </linearGradient>
          <linearGradient id={`${id}deep`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#0f1a26" stopOpacity="0" />
            <stop offset="1" stopColor="#0f1a26" stopOpacity="0.5" />
          </linearGradient>
          <linearGradient id={`${id}mirror`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.45" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
          <radialGradient id={`${id}glow`}>
            <stop offset="0" stopColor={color} stopOpacity="0.55" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </radialGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((s) => (
          <line key={s} x1="0" x2={width} y1={floor - s * (floor - top)} y2={floor - s * (floor - top)} stroke="#8fb0cc" strokeOpacity={s === 0 ? 0.5 : 0.12} />
        ))}
        {points.map((p, i) => {
          const cx = band * (i + 0.5);
          const h = p.value === null ? 0 : (Math.max(0, p.value) / max) * (floor - top);
          const y = floor - h;
          return (
            <g key={p.ym} className="column3d">
              <title>{`${monthShort(p.ym)}: ${p.value === null ? 'not recorded' : format(p.value, unit)}`}</title>
              <rect x={cx - band / 2} y={0} width={band} height={height} fill="transparent" />
              {p.value !== null && (
                <g opacity={p.open ? 0.78 : 1}>
                  <ellipse cx={cx} cy={floor + 3} rx={w * 0.85} ry={ry * 1.7} fill={`url(#${id}glow)`} />
                  {h > 0 && <rect x={cx - w / 2} y={floor} width={w} height={Math.min(22, h)} fill={`url(#${id}mirror)`} />}
                  <ellipse cx={cx} cy={floor} rx={w / 2} ry={ry} fill={color} />
                  {h > 0 && (
                    <>
                      <path d={`M${cx - w / 2},${y}V${floor}A${w / 2},${ry} 0 0 0 ${cx + w / 2},${floor}V${y}Z`} fill={`url(#${id}side)`} />
                      <path d={`M${cx - w / 2},${y}V${floor}A${w / 2},${ry} 0 0 0 ${cx + w / 2},${floor}V${y}Z`} fill={`url(#${id}deep)`} />
                    </>
                  )}
                  <ellipse cx={cx} cy={y} rx={w / 2} ry={ry} fill={color} stroke="#fff" strokeOpacity="0.75" strokeWidth="1.2" />
                  <ellipse cx={cx - w * 0.08} cy={y - ry * 0.15} rx={w * 0.3} ry={ry * 0.5} fill="#fff" fillOpacity="0.4" />
                </g>
              )}
              <text x={cx} y={(p.value === null ? floor : y) - ry - 8} textAnchor="middle" className={p.value === null ? 'fill-[#a9bccd] text-[13px]' : 'fill-white text-[13px] font-semibold tabular-nums'}>
                {p.value === null ? '—' : compact(p.value, unit)}
              </text>
              <text x={cx} y={height - 6} textAnchor="middle" className="fill-[#c3d2df] text-[12px]">{monthShort(p.ym)}{p.open && width > 520 ? ' so far' : ''}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const arc = (r: number, from: number, to: number) => {
  const at = (t: number) => `${60 + r * Math.sin(t * 2 * Math.PI)},${60 - r * Math.cos(t * 2 * Math.PI)}`;
  return `M${at(from)}A${r},${r} 0 ${to - from > 0.5 ? 1 : 0} 1 ${at(to)}`;
};

/** A groove with a glass tube in it: how much of something is reached or used. */
export function Ring3d({ label, pct, center, note, color }: { label: string; pct: number | null; center: string; note?: React.ReactNode; color: string }) {
  const id = useId();
  const share = Math.min(0.9999, Math.max(0, (pct ?? 0) / 100));
  return (
    <div className="flex min-w-0 flex-col items-center text-center">
      <svg viewBox="0 0 120 120" className="w-full max-w-36" role="img" aria-label={`${label}: ${center}${pct === null ? '' : `, ${Math.round(pct)}%`}`}>
        <defs>
          <linearGradient id={`${id}t`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={`color-mix(in srgb, ${color} 55%, #fff)`} />
            <stop offset="0.5" stopColor={color} />
            <stop offset="1" stopColor={`color-mix(in srgb, ${color} 70%, #06101a)`} />
          </linearGradient>
          <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#03080d" />
            <stop offset="1" stopColor="#33495c" />
          </linearGradient>
          <filter id={`${id}b`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3" /></filter>
        </defs>
        <circle cx="60" cy="60" r="47" fill="none" stroke={`url(#${id}g)`} strokeWidth="17" />
        <circle cx="60" cy="60" r="47" fill="none" stroke="#0b141d" strokeWidth="14" />
        {share > 0 && (
          <>
            <path d={arc(47, 0, share)} fill="none" stroke={color} strokeWidth="13" strokeLinecap="round" opacity="0.6" filter={`url(#${id}b)`} />
            <path d={arc(47, 0, share)} fill="none" stroke={`url(#${id}t)`} strokeWidth="12" strokeLinecap="round" />
            <path d={arc(50, 0, share)} fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="1.6" strokeLinecap="round" />
          </>
        )}
        <text x="60" y="66" textAnchor="middle" className="fill-white font-bold tabular-nums" fontSize={center.length > 6 ? 15 : 21}>{center}</text>
      </svg>
      <p className="mt-2 text-sm font-semibold">{label}</p>
      {note && <p className="text-xs text-slate-400">{note}</p>}
    </div>
  );
}

/** Parts of a whole. More than five parts: the small ones become "Other". */
export function Donut3d({ title, unit, slices, total }: { title: string; unit: 'usd' | 'count'; slices: Array<{ label: string; value: number }>; total: string }) {
  const id = useId();
  const sorted = [...slices].filter((s) => s.value > 0).sort((a, b) => b.value - a.value);
  const rest = sorted.length > 5 ? sorted.slice(4) : [];
  const parts = [...(rest.length > 0 ? sorted.slice(0, 4) : sorted).map((s, i) => ({ ...s, color: SLICE_COLORS[i]! })), ...(rest.length > 0 ? [{ label: 'Other', value: rest.reduce((n, s) => n + s.value, 0), color: OTHER_COLOR }] : [])];
  const sum = parts.reduce((n, s) => n + s.value, 0);
  let from = 0;
  return (
    <div className="flex flex-wrap items-center gap-5">
      <svg viewBox="0 0 120 126" className="w-36 shrink-0" role="img" aria-label={`${title}: ${parts.map((p) => `${p.label} ${format(p.value, unit)}`).join(', ')}`}>
        <defs>
          <linearGradient id={`${id}s`} x1="0" y1="0" x2="0.7" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0.45" />
            <stop offset="0.4" stopColor="#fff" stopOpacity="0" />
            <stop offset="1" stopColor="#000" stopOpacity="0.35" />
          </linearGradient>
        </defs>
        {parts.map((p) => {
          const start = from;
          const end = (from += p.value / sum);
          const gap = parts.length > 1 ? 0.006 : 0;
          const d = arc(42, start + gap, Math.min(start + 0.9999, end - gap));
          return (
            <g key={p.label} fill="none" strokeWidth="24">
              <path d={d} stroke={`color-mix(in srgb, ${p.color} 45%, #000)`} transform="translate(0 6)" />
              <path d={d} stroke={p.color} />
            </g>
          );
        })}
        <circle cx="60" cy="60" r="42" fill="none" stroke={`url(#${id}s)`} strokeWidth="24" />
        <circle cx="60" cy="60" r="53.4" fill="none" stroke="#fff" strokeOpacity="0.4" />
        <text x="60" y="66" textAnchor="middle" className="fill-white font-bold tabular-nums" fontSize={total.length > 5 ? 12 : 19}>{total}</text>
      </svg>
      <ul className="min-w-32 flex-1 space-y-2 text-sm">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-2.5">
            <span className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: `radial-gradient(circle at 35% 28%, #fff, ${p.color} 45%)` }} />
            <span className="min-w-0 flex-1 truncate">{p.label}</span>
            <span className="font-semibold tabular-nums">{format(p.value, unit)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const TREND_COLOR = { revenue: '#199e70', new_customers: '#9085e9', new_leads: '#3987e5' };
const TREND_LABEL = { revenue: 'Revenue', new_customers: 'New customers', new_leads: 'New leads' };
type TrendKey = keyof typeof TREND_COLOR;

/** The last six months on one screen, one number at a time. */
export function TrendScreen({ trend, example = false, className = '' }: { trend: Record<TrendKey, TrendPoint[]>; example?: boolean; className?: string }) {
  const keys = Object.keys(TREND_LABEL) as TrendKey[];
  // Start with a number that has something to show.
  const [key, setKey] = useState<TrendKey>(() => keys.find((k) => trend[k].some((p) => (p.value ?? 0) > 0)) ?? 'revenue');
  const empty = trend[key].every((p) => p.value === null);
  return (
    <section aria-label="Last six months" className={`dark screen min-w-0 flex flex-col gap-4 p-5 sm:p-6 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-3 font-display text-lg font-semibold">Last six months{example && <span className="example-tag">Example</span>}</h2>
        <div role="group" aria-label="Number to show" className="flex max-w-full gap-1 rounded-xl bg-black/40 p-1">
          {keys.map((k) => (
            <button key={k} type="button" aria-pressed={k === key} onClick={() => setKey(k)} className={`min-h-9 rounded-lg px-2.5 text-xs font-semibold whitespace-nowrap cursor-pointer sm:px-3 sm:text-[13px] ${k === key ? 'seg-on' : 'text-slate-300 hover:text-white'}`}>{TREND_LABEL[k]}</button>
          ))}
        </div>
      </div>
      {empty ? (
        <p className="grid flex-1 min-h-52 place-items-center text-center text-sm text-slate-300">Nothing recorded yet. The columns appear with your first {key === 'revenue' ? 'sale' : key === 'new_leads' ? 'lead' : 'won customer'}.</p>
      ) : (
        <Columns3d title={TREND_LABEL[key]} unit={key === 'revenue' ? 'usd' : 'count'} points={trend[key]} color={TREND_COLOR[key]} />
      )}
      <p className="text-xs text-slate-400">{example ? 'Made-up numbers of a shop that does not exist.' : 'Actual numbers from your records. — means not recorded.'}</p>
    </section>
  );
}
