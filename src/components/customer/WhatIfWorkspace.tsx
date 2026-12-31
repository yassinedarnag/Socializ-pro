import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Play, RefreshCw, RotateCcw, Save, Sparkles, Trash2 } from 'lucide-react';
import { roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import type { Finding, Section } from '../../utils/businessIntelligence.ts';
import { monthName, type ForecastMonth } from '../../utils/forecasting.ts';
import { BASE_KEYS, BASE_LABELS, CHANGE_KEYS, CHANGE_LIMITS, describeChanges, NO_CHANGES, simulate, type Base, type BaseKey, type Changes, type Measured, type Range, type Typed, type WhatIfResult } from '../../utils/whatIf.ts';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { SuggestionList } from './SuggestionList.tsx';

interface Plan {
  id: string;
  name: string;
  changes: Changes;
  typed: Typed;
  result: WhatIfResult;
  startedIn: string | null;
  measuredBefore: Measured | null;
  planned: Measured | null;
  actual: Measured | null;
  months: number;
}
interface Data {
  base: Base;
  nextMonth: ForecastMonth | null;
  plans: Plan[];
  suggestions: Finding[];
}
interface WhatIfWorkspaceProps {
  workspaceId: string;
  role: CustomerRole;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onOpenSection: (section: Section) => void;
}

const QUESTIONS: Array<{ label: string; changes: Partial<Changes> }> = [
  { label: '20% more visitors', changes: { visits: 20 } },
  { label: 'My page turns 50% more visits into requests', changes: { pageRate: 50 } },
  { label: '20% more leads become customers', changes: { closeRate: 20 } },
  { label: 'Prices up 10%, but 10% fewer leads buy', changes: { value: 10, closeRate: -10 } },
  { label: '$500 more for ads', changes: { adSpend: 500 } },
];
const FIELDS: Array<{ key: keyof Changes; label: string; unit: '%' | '$' }> = [
  { key: 'visits', label: 'Visits to my pages', unit: '%' },
  { key: 'pageRate', label: 'Visits that become requests', unit: '%' },
  { key: 'closeRate', label: 'Leads that become customers', unit: '%' },
  { key: 'value', label: 'Sales per new customer', unit: '%' },
  { key: 'adSpend', label: 'More money for ads, per month', unit: '$' },
  { key: 'otherCost', label: 'Other extra costs, per month', unit: '$' },
];
const usd = (n: number) => `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US')}`;
const plain = (n: number) => n.toLocaleString('en-US');
const signed = (fmt: (n: number) => string) => (n: number) => `${n > 0 ? '+' : ''}${fmt(n)}`;
const show = (n: number | null, fmt: (n: number) => string) => (n === null ? '—' : fmt(n));
const spanText = (r: Range, fmt: (n: number) => string) => (r.low === r.high ? 'no range' : `${fmt(r.low)} to ${fmt(r.high)}`);
const withUnit = (key: BaseKey, n: number) => ({ count: plain(n), percent: `${n}%`, usd: usd(n) })[BASE_LABELS[key].unit];

function ResultTable({ result }: { result: WhatIfResult }) {
  const rows = [
    ['New leads', 'leads', plain],
    ['New customers', 'customers', plain],
    ['Sales from new customers', 'revenue', usd],
  ] as const;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm text-left">
        <thead className={mutedCls}><tr><th className="py-1 font-medium">Per month</th><th className="font-medium text-right pl-3">Now</th><th className="font-medium text-right pl-3">Then</th><th className="font-medium text-right pl-3">Difference</th></tr></thead>
        <tbody className="tabular-nums">
          {rows.map(([label, key, fmt]) => {
            const d = result.difference[key];
            return (
              <tr key={key} className="border-t border-slate-200 dark:border-slate-800">
                <td className="py-2">{label}</td>
                <td className="text-right pl-3">{show(result.before[key], fmt)}</td>
                <td className="text-right pl-3">{show(result.after[key], fmt)}</td>
                <td className="text-right pl-3">{d ? <>{signed(fmt)(d.likely)}{d.low !== d.high && <span className={`block ${mutedCls}`}>{spanText(d, signed(fmt))}</span>}</> : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PlanCard({ plan, mayDecide, busy, onStart, onDelete, onOpen }: { plan: Plan; mayDecide: boolean; busy: boolean; onStart: () => void; onDelete: () => void; onOpen: () => void }) {
  const { measuredBefore: before, planned, actual, result } = plan;
  const rows = [['Page visits', 'visits', plain], ['New leads', 'leads', plain], ['New customers', 'customers', plain], ['All recorded sales', 'revenue', usd]] as const;
  return (
    <section aria-label={plan.name} className={`${cardCls} space-y-3`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-base font-semibold break-words">{plan.name}</h3>
          <p className={mutedCls}>{describeChanges(plan.changes)}{result.typed.length > 0 && '. Uses numbers you typed'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onOpen} className={secondaryBtnCls}>Use these numbers</button>
          {mayDecide && !plan.startedIn && <button type="button" disabled={busy} onClick={onStart} className={secondaryBtnCls}><Play className="h-3.5 w-3.5" /> We are doing this</button>}
          {mayDecide && <button type="button" disabled={busy} aria-label={`Delete ${plan.name}`} onClick={onDelete} className="p-1.5 text-slate-400 hover:text-rose-500 cursor-pointer"><Trash2 className="h-4 w-4" /></button>}
        </div>
      </div>
      {result.net ? <p className="text-sm">Estimate when saved: {signed(usd)(result.net.likely)} a month{result.costs > 0 && ' after extra costs'}{result.net.low !== result.net.high && ` (${spanText(result.net, signed(usd))})`}.</p> : result.difference.leads && <p className="text-sm">Estimate when saved: {signed(plain)(result.difference.leads.likely)} leads a month.</p>}
      {plan.startedIn && before && planned && (
        <>
          <p className="text-sm">Started in {monthName(plan.startedIn)}. {plan.months === 0 ? 'Real results appear here after the first full month.' : `Real results of ${plan.months} full month${plan.months === 1 ? '' : 's'} since then.`}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className={mutedCls}><tr><th className="py-1 font-medium">Monthly average</th><th className="font-medium text-right pl-3">Before</th><th className="font-medium text-right pl-3">Plan</th><th className="font-medium text-right pl-3">Real</th></tr></thead>
              <tbody className="tabular-nums">
                {rows.map(([label, key, fmt]) => <tr key={key} className="border-t border-slate-200 dark:border-slate-800"><td className="py-2">{label}</td><td className="text-right pl-3">{show(before[key], fmt)}</td><td className="text-right pl-3">{show(planned[key], fmt)}</td><td className="text-right pl-3">{show(actual?.[key] ?? null, fmt)}</td></tr>)}
              </tbody>
            </table>
          </div>
          <p className={mutedCls}>Before: the 3 full months before the start. Other things change too, so a difference is not proof that the plan caused it.</p>
        </>
      )}
    </section>
  );
}

const toText = (changes: Partial<Changes>) => Object.fromEntries(CHANGE_KEYS.map((k) => [k, changes[k] ? String(changes[k]) : ''])) as Record<keyof Changes, string>;

export function WhatIfWorkspace({ workspaceId, role, liveRefreshTick, apiCall, notify, onOpenSection }: WhatIfWorkspaceProps) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState(() => toText({}));
  const [typedText, setTypedText] = useState<Partial<Record<BaseKey, string>>>({});
  const [name, setName] = useState('');
  const [explanation, setExplanation] = useState<{ text: string; source: 'ai' | 'rules' } | null>(null);
  const mayDecide = roleCan(role, 'results');

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await apiCall(`/api/customer/what-if?workspaceId=${encodeURIComponent(workspaceId)}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your numbers.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);

  const inLimits = (n: number, [min, max]: [number, number]) => Number.isFinite(n) && n >= min && n <= max;
  const wrong = FIELDS.find((f) => text[f.key] !== '' && !inLimits(Number(text[f.key]), CHANGE_LIMITS[f.key]));
  const wrongTyped = BASE_KEYS.find((k) => typedText[k] && !inLimits(Number(typedText[k]), [k === 'costPerLead' ? 0.01 : 0, BASE_LABELS[k].max]));
  const changes = useMemo(() => (wrong ? NO_CHANGES : (Object.fromEntries(CHANGE_KEYS.map((k) => [k, Number(text[k] || 0)])) as Changes)), [text, wrong]);
  const typed = useMemo(() => (wrongTyped ? {} : (Object.fromEntries(BASE_KEYS.filter((k) => typedText[k]).map((k) => [k, Number(typedText[k])])) as Typed)), [typedText, wrongTyped]);
  const hasChange = CHANGE_KEYS.some((k) => changes[k] !== 0);
  const result = useMemo(() => (data && hasChange && !wrongTyped ? simulate(data.base, typed, changes) : null), [data, typed, changes, hasChange, wrongTyped]);

  const set = (next: Record<keyof Changes, string>) => {
    setText(next);
    setExplanation(null);
  };
  const setAssumption = (key: BaseKey, value: string) => {
    setTypedText({ ...typedText, [key]: value });
    setExplanation(null);
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const send = (path: string, method: string, body: object = {}) => apiCall(`/api/customer/what-if${path}`, { method, body: JSON.stringify({ workspaceId, ...body }) });
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await send('/plans', 'POST', { name, changes, typed });
      setName('');
      notify('Plan saved.', 'success');
      await load();
    });
  };

  const header = (
    <div>
      <h1 className="font-display text-2xl font-bold tracking-tight">What If</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Try a change and see what would follow for leads, customers and sales, from your own numbers.</p>
    </div>
  );
  if (!data) {
    return (
      <div className="space-y-5">
        {header}
        {error ? (
          <div role="alert" className={`${cardCls} text-center space-y-3`}>
            <p className="text-sm">{error}</p>
            <button type="button" onClick={() => void load()} className={secondaryBtnCls}><RefreshCw className="h-3.5 w-3.5" /> Try again</button>
          </div>
        ) : (
          <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>Loading your numbers…</div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {header}
      <SuggestionList workspaceId={workspaceId} suggestions={data.suggestions} canDecide={mayDecide} apiCall={apiCall} notify={notify} onChanged={load} onOpenSection={onOpenSection} />
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        <div className="space-y-5 min-w-0">
          <section aria-label="Your change" className={`${cardCls} space-y-4`}>
            <h2 className="font-display text-base font-semibold">What if…</h2>
            <div className="flex flex-wrap gap-2">
              {QUESTIONS.map((q) => <button key={q.label} type="button" onClick={() => set(toText(q.changes))} className={`${secondaryBtnCls} !whitespace-normal text-left`}>{q.label}</button>)}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {FIELDS.map((f) => (
                <label key={f.key} className={`block ${mutedCls}`}>
                  {f.label}
                  <span className="mt-1 flex items-center gap-2">{f.unit === '$' && '$'}<input type="number" step="any" min={CHANGE_LIMITS[f.key][0]} max={CHANGE_LIMITS[f.key][1]} placeholder="0" value={text[f.key]} onChange={(e) => set({ ...text, [f.key]: e.target.value })} className={inputCls} />{f.unit === '%' && '%'}</span>
                </label>
              ))}
            </div>
            <p className={mutedCls}>Percent means compared with now: 5 of 100 with +20% becomes 6 of 100. Use a minus for less.</p>
            {wrong && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{wrong.label}: use a number from {plain(CHANGE_LIMITS[wrong.key][0])} to {plain(CHANGE_LIMITS[wrong.key][1])}.</p>}
            <button type="button" onClick={() => { set(toText({})); setTypedText({}); }} className={secondaryBtnCls}><RotateCcw className="h-3.5 w-3.5" /> Start over</button>
          </section>
          <section aria-label="Your usual numbers" className={`${cardCls} space-y-3`}>
            <h2 className="font-display text-base font-semibold">Your usual numbers</h2>
            <p className={mutedCls}>Counted from your records. Where they are not enough, or you know better, type your own.</p>
            {BASE_KEYS.map((k) => {
              const b = data.base[k];
              return (
                <div key={k} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-slate-200 dark:border-slate-800 pt-3 text-sm">
                  <div className="min-w-0 flex-1 basis-48">
                    <p>{BASE_LABELS[k].label}: <strong className="font-semibold tabular-nums">{b.value === null ? 'not known' : withUnit(k, b.value)}</strong></p>
                    <p className={mutedCls}>{b.basis}</p>
                  </div>
                  <input type="number" step="any" min={0} max={BASE_LABELS[k].max} aria-label={`Your own number: ${BASE_LABELS[k].label}`} placeholder={BASE_LABELS[k].unit === 'percent' ? 'Your own %' : BASE_LABELS[k].unit === 'usd' ? 'Your own $' : 'Your own'} value={typedText[k] ?? ''} onChange={(e) => setAssumption(k, e.target.value)} className={`${inputCls} !w-32`} />
                </div>
              );
            })}
            {wrongTyped && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{BASE_LABELS[wrongTyped].label}: this number is not possible.</p>}
          </section>
        </div>
        <section aria-label="Result" aria-live="polite" className={`${cardCls} min-w-0 space-y-4 xl:sticky xl:top-20`}>
          <h2 className="font-display text-base font-semibold">What would follow</h2>
          {!result ? (
            <p className="text-sm text-slate-500">Choose a question or type a change.</p>
          ) : (
            <>
              <p className="text-sm">If this happens: {describeChanges(changes)}.</p>
              {result.missing.length > 0 && <p role="status" className="text-sm text-amber-700 dark:text-amber-400">To calculate everything, we also need: {result.missing.map((k) => BASE_LABELS[k].label.toLowerCase()).join(', ')}. Type your own number to continue.</p>}
              <ResultTable result={result} />
              {result.costs > 0 && (
                <div className="space-y-1 text-sm">
                  <p>Extra costs: {usd(result.costs)} a month.{result.breakEven !== null && ` ${plain(result.breakEven)} new customer${result.breakEven === 1 ? '' : 's'} a month pay${result.breakEven === 1 ? 's' : ''} for them.`}</p>
                  {result.net && <p className="font-semibold">After these costs: {signed(usd)(result.net.likely)} a month{result.net.low !== result.net.high && ` (${spanText(result.net, signed(usd))})`}</p>}
                </div>
              )}
              {result.difference.revenue && data.nextMonth && <p className="text-sm">Your forecast for {monthName(data.nextMonth.ym)} without this change is {usd(data.nextMonth.low)} to {usd(data.nextMonth.high)} in sales (projection). The difference above would come on top once the change works fully.</p>}
              <ul className={`list-disc pl-5 space-y-1 ${mutedCls}`}>
                <li>An estimate that holds only if the change really happens. It does not say how likely that is.</li>
                <li>{result.typed.length > 0 ? `You typed: ${result.typed.map((k) => BASE_LABELS[k].label.toLowerCase()).join(', ')}. The range does not include that these may be wrong.` : 'The range shows how much your usual numbers may be off, because they come from a limited number of records.'}</li>
                {changes.adSpend > 0 && <li>It assumes the same cost per lead. More ad money usually makes each lead more expensive.</li>}
                {changes.value > 0 && changes.closeRate >= 0 && <li>Higher prices can mean fewer buyers. Try a minus at "Leads that become customers" too.</li>}
                <li>Sales are not profit. What it costs you to deliver is not included.</li>
              </ul>
              {mayDecide && (
                <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
                  {explanation && <><p className="text-sm whitespace-pre-line">{explanation.text}</p><p className={mutedCls}>{explanation.source === 'ai' ? 'Written by AI from the numbers on this page.' : 'Built from the numbers on this page. AI text is not available right now.'}</p></>}
                  <button type="button" disabled={busy || (!result.difference.leads && !result.difference.revenue)} onClick={() => void run(async () => setExplanation(await send('/explain', 'POST', { changes, typed })))} className={secondaryBtnCls}><Sparkles className="h-3.5 w-3.5" /> Explain in plain words (2 AI credits)</button>
                  <form onSubmit={save} className="flex flex-wrap gap-2">
                    <input aria-label="Name of the plan" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, for example: Spring ads" className={`${inputCls} flex-1 min-w-[10rem]`} />
                    <button type="submit" disabled={busy || (!result.difference.leads && !result.difference.revenue)} className={primaryBtnCls}><Save className="h-3.5 w-3.5" /> Save as plan</button>
                  </form>
                </div>
              )}
            </>
          )}
        </section>
      </div>
      {data.plans.length > 0 && <h2 className="font-display text-lg font-semibold">Saved plans</h2>}
      {data.plans.map((p) => (
        <PlanCard
          key={p.id}
          plan={p}
          mayDecide={mayDecide}
          busy={busy}
          onOpen={() => { set(toText(p.changes)); setTypedText(Object.fromEntries(Object.entries(p.typed).map(([k, v]) => [k, String(v)]))); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
          onStart={() => void run(async () => { await send(`/plans/${p.id}/start`, 'POST'); notify('We will compare this plan with your real results.', 'success'); await load(); })}
          onDelete={() => { if (window.confirm(`Delete the plan "${p.name}"?`)) void run(async () => { await send(`/plans/${p.id}`, 'DELETE'); notify('Plan deleted.', 'success'); await load(); }); }}
        />
      ))}
    </div>
  );
}
