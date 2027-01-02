import React from 'react';
import { STAGE_LABELS, type LeadStage } from '../../utils/leadBoard.ts';
import type { HomeNumbers as Numbers } from '../../utils/exampleHome.ts';
import { Donut3d, Ring3d } from './Charts3d.tsx';
import { Icon3d, type CustomerTab, type Icon3dName } from './CustomerMenu.tsx';
import { cardCls, format, METRIC_AREA, secondaryBtnCls } from './growthUi.ts';

/** The number cards of the home page. Without `onOpen` they are the example: nothing opens, and each card says so. */
type Open = ((section: CustomerTab) => void) | undefined;

const RING_COLOR: Record<string, string> = { revenue: '#199e70', new_customers: '#9085e9', new_leads: '#3987e5' };
const METRIC_ICON: Record<string, Icon3dName> = { revenue: 'roi', new_customers: 'loyalty', new_leads: 'leads' };
const GOAL_TEXT = { no_data: 'Nothing recorded yet', reached: 'Goal reached', on_track: 'On track', behind: 'Behind', missed: 'Missed', too_early: 'Too early to say' };
const HEALTH = { problem: ['Problem', '#e0454f'], watch: ['Watch', '#dd9a1c'], good: ['Good', '#1fa877'], unknown: ['Not enough data', '#8496a6'] } as const;
const HEALTH_ORDER = ['problem', 'watch', 'good', 'unknown'];
const METRIC_PAGE: Record<string, CustomerTab> = { revenue: 'review', new_customers: 'journey', new_leads: 'leads' };

export const ExampleTag = () => <span className="example-tag">Example</span>;

/** Against the same days of last month. In words, so it never depends on color or an arrow. */
function changeText(m: Numbers['metrics'][number]): string {
  if (m.sameDaysBefore === null) return 'No record of last month';
  const diff = Math.round(((m.value ?? 0) - m.sameDaysBefore) * 100) / 100;
  if (diff === 0) return 'Same as this day last month';
  return `${format(Math.abs(diff), m.unit)} ${diff > 0 ? 'more' : 'less'} than this day last month`;
}

/** Six months as small glass columns. The exact numbers are on the big screen below. */
function MiniColumns({ points, color }: { points: Numbers['trend']['revenue']; color: string }) {
  const max = Math.max(...points.map((p) => p.value ?? 0));
  if (max <= 0) return null;
  return (
    <div aria-hidden="true" dir="ltr" className="flex h-14 items-end gap-1 sm:h-20 sm:gap-1.5">
      {points.map((p) => <span key={p.ym} className={`mini ${p.open ? '' : 'opacity-60'}`} style={{ height: `${Math.max(4, ((p.value ?? 0) / max) * 100)}%`, '--mini': color } as React.CSSProperties} />)}
    </div>
  );
}

export function GoalsCard({ metrics, setup, onOpen, className = '' }: { metrics: Numbers['metrics']; setup?: { done: number; total: number }; onOpen?: Open; className?: string }) {
  const goals = metrics.filter((m) => m.goal);
  return (
    <section aria-label="Goals" className={`dark screen flex flex-col gap-4 p-5 sm:p-6 ${className}`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold">Goals this month</h2>
        {onOpen ? <button type="button" onClick={() => onOpen('review')} className={secondaryBtnCls}>{goals.length > 0 ? 'Change' : 'Set a goal'}</button> : <ExampleTag />}
      </div>
      <div className="my-auto flex items-start justify-center gap-4">
        {goals.length > 0 ? (
          goals.map((m) => (
            <Ring3d key={m.key} label={m.label} pct={m.value === null ? null : Math.max(0, (m.value / m.goal!.target) * 100)} center={m.value === null ? '—' : `${Math.max(0, Math.round((m.value / m.goal!.target) * 100))}%`} note={`${format(m.value, m.unit)} of ${format(m.goal!.target, m.unit)}`} color={RING_COLOR[m.key] ?? '#3987e5'} />
          ))
        ) : setup && (
          <Ring3d label="Setup steps done" pct={(setup.done / Math.max(1, setup.total)) * 100} center={`${setup.done} of ${setup.total}`} note="No goals yet. Set one to see here how far you are." color="#199e70" />
        )}
      </div>
    </section>
  );
}

export function MonthCards({ data, onOpen, children }: { data: Pick<Numbers, 'metrics' | 'trend'>; onOpen?: Open; children?: React.ReactNode }) {
  return (
    <section aria-label="This month" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold">This month so far</h2>
        {onOpen && <button type="button" onClick={() => onOpen('review')} className={secondaryBtnCls}>Business Review</button>}
      </div>
      <div className={`grid gap-4 ${children ? 'grid-cols-2 xl:grid-cols-4' : 'grid-cols-1 sm:grid-cols-3'}`}>
        {data.metrics.map((m) => (
          <div key={m.key} data-area={METRIC_AREA[m.key] ?? 'home'} className={`stat flex flex-col p-4 sm:p-5 ${onOpen ? 'stat-link' : ''}`}>
            <div className="flex min-h-14 items-start justify-between gap-3 sm:min-h-20">
              <span className="tile h-12 w-12"><Icon3d name={METRIC_ICON[m.key] ?? 'review'} className="" /></span>
              <MiniColumns points={data.trend[m.key as keyof Numbers['trend']]} color={RING_COLOR[m.key] ?? '#3987e5'} />
            </div>
            {onOpen ? <button type="button" onClick={() => onOpen(METRIC_PAGE[m.key] ?? 'review')} className="mt-3 text-start text-sm font-semibold cursor-pointer after:absolute after:inset-0 after:rounded-[22px]">{m.label}</button> : <p className="mt-3 flex flex-wrap items-center gap-2 text-sm font-semibold">{m.label} <ExampleTag /></p>}
            <p className={`mt-0.5 font-bold tabular-nums ${m.value === null ? 'text-base' : 'text-3xl 2xl:text-4xl tracking-tight'}`}>{m.value === null ? 'Not recorded yet' : format(m.value, m.unit)}</p>
            <p className="mt-1 text-xs">{changeText(m)}</p>
            {m.goal && <p className="mt-auto pt-2 text-xs font-semibold">Goal {format(m.goal.target, m.unit)}: {GOAL_TEXT[m.goal.status]}</p>}
          </div>
        ))}
        {children}
      </div>
    </section>
  );
}

export function HealthCard({ health, onOpen, className = '' }: { health: NonNullable<Numbers['health']>; onOpen?: Open; className?: string }) {
  return (
    <section aria-label="Business health" className={`${cardCls} flex flex-col gap-2 ${className}`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold">Business health</h2>
        {onOpen ? <button type="button" onClick={() => onOpen('health')} className={secondaryBtnCls}>See why</button> : <ExampleTag />}
      </div>
      <ul className={`grid flex-1 grid-cols-1 gap-x-8 sm:grid-cols-2 ${onOpen ? 'lg:grid-cols-1' : 'xl:grid-cols-3'}`}>
        {[...health].sort((a, b) => HEALTH_ORDER.indexOf(a.status) - HEALTH_ORDER.indexOf(b.status)).map((c) => (
          <li key={c.key} className="flex min-h-12 items-center gap-3 border-b border-slate-300/60 dark:border-slate-700/60 text-sm">
            <span aria-hidden="true" className="lamp" style={{ '--lamp': HEALTH[c.status][1] } as React.CSSProperties} />
            <span className="min-w-0 flex-1">{c.label}</span>
            <span className="text-xs font-semibold">{HEALTH[c.status][0]}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function LeadPanels({ data, onOpen }: { data: Pick<Numbers, 'pipeline' | 'leadSources'>; onOpen?: Open }) {
  const openLeads = data.pipeline.reduce((n, s) => n + s.leads, 0);
  const pipelineValue = data.pipeline.reduce((n, s) => n + s.valueUsd, 0);
  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
      <section aria-label="Open leads" className="dark screen flex flex-col gap-4 p-5 sm:p-6 xl:col-span-8">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold">Open leads</h2>
          {onOpen ? <button type="button" onClick={() => onOpen('leads')} className={secondaryBtnCls}>Open</button> : <ExampleTag />}
        </div>
        <p className="flex flex-wrap items-baseline gap-x-2"><span className="text-4xl font-bold tracking-tight tabular-nums">{openLeads}</span><span className="text-sm text-slate-300">{pipelineValue > 0 ? `worth about ${format(pipelineValue, 'usd')}, your own estimate` : openLeads > 0 ? 'no expected value written yet' : 'no lead is open right now'}</span></p>
        <ul className="my-auto grid grid-cols-1 gap-3 sm:grid-cols-5 sm:gap-5">
          {data.pipeline.map((s) => (
            <li key={s.stage} className="space-y-1.5">
              <div className="flex justify-between gap-2 text-sm"><span>{STAGE_LABELS[s.stage as LeadStage]}</span><span className="font-semibold tabular-nums">{s.leads}</span></div>
              <div className="groove">{s.leads > 0 && <div className="tube bg-[#3987e5]" style={{ width: `${(s.leads / openLeads) * 100}%` }} />}</div>
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Where leads come from" className="dark screen flex flex-col gap-4 p-5 sm:p-6 xl:col-span-4">
        <div className="flex items-center justify-between gap-3"><h2 className="font-display text-lg font-semibold">Where new leads come from</h2>{!onOpen && <ExampleTag />}</div>
        <div className="flex flex-1 items-center">
          {data.leadSources.length > 0 ? (
            <div className="w-full"><Donut3d title="New leads this month" unit="count" slices={data.leadSources} total={String(data.leadSources.reduce((n, s) => n + s.value, 0))} /></div>
          ) : (
            <p className="w-full text-center text-sm text-slate-300">No new leads this month yet.</p>
          )}
        </div>
      </section>
    </div>
  );
}
