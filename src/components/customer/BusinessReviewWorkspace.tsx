import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Check, FileText, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import {
  GOAL_LABELS,
  GOAL_METRICS,
  shiftPeriod,
  type Contribution,
  type DataKind,
  type Finding,
  type GoalMetric,
  type GoalProgress,
  type Metric,
} from '../../utils/businessIntelligence.ts';

interface Action {
  id: string;
  findingKey: string;
  goalMetric: GoalMetric;
  periodYm: string;
  title: string;
  detail: string;
  status: 'open' | 'done' | 'dismissed';
}
interface Transaction {
  id: string;
  clientId: string | null;
  kind: 'sale' | 'refund';
  amountUsd: number;
  occurredOn: string;
  description: string;
}
interface Intelligence {
  period: { ym: string; isClosed: boolean; daysElapsed: number; daysTotal: number };
  metrics: Metric[];
  goals: GoalProgress[];
  contributions: Contribution[];
  findings: Finding[];
  dataSources: Array<{ key: string; label: string; status: 'in_use' | 'empty' | 'not_connected'; records: number; lastRecordOn: string | null; how: string }>;
  transactions: Transaction[];
  actions: Action[];
  review: { summary: string; summarySource: 'ai' | 'rules'; isFinal: boolean; generatedAt: string } | null;
}

interface BusinessReviewWorkspaceProps {
  workspaceId: string;
  leads: Array<{ id: string; name: string }>;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onOpenSection: (section: 'leads' | 'calendar' | 'roi' | 'studio') => void;
}

const KIND_LABEL: Record<DataKind, string> = {
  actual: 'Actual so far',
  historical: 'Final result',
  estimate: 'Estimate',
  projection: 'Projection',
  illustrative: 'Example',
};
const GOAL_STATUS: Record<GoalProgress['status'], { label: string; cls: string }> = {
  reached: { label: 'Reached', cls: 'text-emerald-600 dark:text-emerald-400' },
  on_track: { label: 'On track', cls: 'text-emerald-600 dark:text-emerald-400' },
  behind: { label: 'Behind', cls: 'text-amber-600 dark:text-amber-400' },
  missed: { label: 'Missed', cls: 'text-rose-600 dark:text-rose-400' },
  too_early: { label: 'Too early to say', cls: 'text-slate-500' },
  no_data: { label: 'No data yet', cls: 'text-slate-500' },
};

const format = (value: number | null, unit: Metric['unit']) =>
  value === null
    ? '—'
    : unit === 'usd'
      ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: Number.isInteger(value) ? 0 : 2 }).format(value)
      : value.toLocaleString('en-US');

const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

const cardCls = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-5';
const inputCls =
  'w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-orange-500';
const primaryBtnCls =
  'inline-flex items-center justify-center gap-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer';
const secondaryBtnCls =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer';
const mutedCls = 'text-xs text-slate-500 dark:text-slate-400';

export function BusinessReviewWorkspace({ workspaceId, leads, liveRefreshTick, apiCall, notify, onOpenSection }: BusinessReviewWorkspaceProps) {
  const thisMonth = new Date().toISOString().slice(0, 7);
  const today = new Date().toISOString().slice(0, 10);
  const [period, setPeriod] = useState(thisMonth);
  const [data, setData] = useState<Intelligence | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const latestRequest = useRef(0);

  const [goalMetric, setGoalMetric] = useState<GoalMetric>('revenue');
  const [goalTarget, setGoalTarget] = useState('');
  const [sale, setSale] = useState({ kind: 'sale', amountUsd: '', occurredOn: today, clientId: '', description: '' });

  const load = useCallback(async () => {
    const request = ++latestRequest.current;
    setError('');
    try {
      const res = (await apiCall(`/api/customer/intelligence?workspaceId=${encodeURIComponent(workspaceId)}&period=${period}`)) as Intelligence;
      // Ignore an answer for a month the user has already left.
      if (request === latestRequest.current) setData(res);
    } catch (err) {
      if (request === latestRequest.current) setError(err instanceof Error ? err.message : 'Could not load your business review.');
    }
  }, [apiCall, period, workspaceId]);

  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);

  const changePeriod = (ym: string) => {
    setData(null);
    setPeriod(ym);
  };

  /** Runs one change, reports the outcome and reloads the numbers. */
  const run = async (url: string, method: string, body: Record<string, unknown> | null, success: string): Promise<boolean> => {
    setBusy(true);
    try {
      await apiCall(body ? url : `${url}?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method,
        ...(body ? { body: JSON.stringify({ workspaceId, ...body }) } : {}),
      });
      notify(success, 'success');
      await load();
      return true;
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run('/api/customer/goals', 'PUT', { metric: goalMetric, period, targetValue: Number(goalTarget) }, 'Goal saved.')) setGoalTarget('');
  };
  const saveSale = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await run('/api/customer/transactions', 'POST', { ...sale, amountUsd: Number(sale.amountUsd) }, sale.kind === 'refund' ? 'Refund recorded.' : 'Sale recorded.');
    if (ok) setSale((s) => ({ ...s, amountUsd: '', clientId: '', description: '' }));
  };

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">Business Review</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Your goals, what really happened, and what to do next.</p>
      </div>
      <select aria-label="Month" value={period} onChange={(e) => changePeriod(e.target.value)} className={`${inputCls} !w-auto`}>
        {Array.from({ length: 12 }, (_, i) => shiftPeriod(thisMonth, -i)).map((ym) => (
          <option key={ym} value={ym}>
            {monthLabel(ym)}
          </option>
        ))}
      </select>
    </div>
  );

  if (error && !data) {
    return (
      <div className="space-y-5">
        {header}
        <div role="alert" className={`${cardCls} text-center space-y-3`}>
          <p className="text-sm">{error}</p>
          <button type="button" onClick={() => void load()} className={secondaryBtnCls}>
            <RefreshCw className="h-3.5 w-3.5" /> Try again
          </button>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="space-y-5">
        {header}
        <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>
          Loading {monthLabel(period)}…
        </div>
      </div>
    );
  }

  const open = !data.period.isClosed;
  const findings = data.findings.filter((f) => !data.actions.some((a) => a.findingKey === f.key && a.periodYm === period));
  const actions = data.actions.filter((a) => a.status !== 'dismissed');

  return (
    <div className="space-y-5">
      {header}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {data.metrics.map((m) => {
          const change = m.value !== null && m.previous !== null ? Math.round((m.value - m.previous) * 100) / 100 : null;
          return (
            <div key={m.key} className={cardCls} data-metric={m.key}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{m.label}</span>
                <span
                  className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                    m.kind === 'estimate' ? 'border-amber-500/40 text-amber-600 dark:text-amber-400' : 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {KIND_LABEL[m.kind]}
                </span>
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums">{format(m.value, m.unit)}</div>
              <div className={`mt-1 ${mutedCls}`}>{m.note ?? m.source}</div>
              {change !== null && (
                <div className={`mt-1 inline-flex items-center gap-1 ${mutedCls}`}>
                  {change > 0 && <ArrowUpRight className="h-3 w-3" />}
                  {change < 0 && <ArrowDownRight className="h-3 w-3" />}
                  {format(m.previous, m.unit)} {open ? 'in all of last month' : 'the month before'}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className={`${cardCls} space-y-4`}>
          <h2 className="font-display text-base font-semibold">Goals for {monthLabel(period)}</h2>
          {data.goals.length === 0 && <p className={mutedCls}>{open ? 'No goals yet. Set one to see if you are on track.' : 'No goals were set for this month.'}</p>}
          {data.goals.map((g) => (
            <div key={g.id} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="font-medium">{g.label}</span>
                <span className="flex items-center gap-2">
                  <span className={`text-xs font-semibold ${GOAL_STATUS[g.status].cls}`}>{GOAL_STATUS[g.status].label}</span>
                  {open && (
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Remove ${g.label} goal`}
                      onClick={() => void run(`/api/customer/goals/${g.id}`, 'DELETE', null, 'Goal removed.')}
                      className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div className="h-full bg-orange-500" style={{ width: `${Math.min(100, g.pct ?? 0)}%` }} />
              </div>
              <div className={mutedCls}>
                {format(g.actual, g.unit)} of {format(g.target, g.unit)}
                {g.projection !== null && g.status !== 'reached' && ` · Projection: about ${format(g.projection, g.unit)} by month end, at the current daily rate`}
              </div>
            </div>
          ))}
          {open && (
            <form onSubmit={saveGoal} className="flex flex-wrap gap-2 border-t border-slate-200 dark:border-slate-800 pt-4">
              <select aria-label="Goal type" value={goalMetric} onChange={(e) => setGoalMetric(e.target.value as GoalMetric)} className={`${inputCls} !w-auto`}>
                {GOAL_METRICS.map((m) => (
                  <option key={m} value={m}>
                    {GOAL_LABELS[m]}
                    {m === 'revenue' ? ' ($)' : ''}
                  </option>
                ))}
              </select>
              <input aria-label="Goal target" type="number" required min={1} step={goalMetric === 'revenue' ? 'any' : 1} value={goalTarget} onChange={(e) => setGoalTarget(e.target.value)} placeholder="Target" className={`${inputCls} !w-28`} />
              <button type="submit" disabled={busy} className={primaryBtnCls}>
                Save goal
              </button>
            </form>
          )}
        </section>

        <section className={`${cardCls} space-y-4`}>
          <h2 className="font-display text-base font-semibold">What to do next</h2>
          {findings.length === 0 && actions.length === 0 && <p className={mutedCls}>Nothing needs attention in the records we have.</p>}
          {findings.map((f) => (
            <div key={f.key} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2">
              <div className="text-sm font-medium">{f.title}</div>
              <p className={mutedCls}>
                {f.detail} Helps: {GOAL_LABELS[f.goalMetric]}.
              </p>
              <div className="flex gap-2">
                <button type="button" disabled={busy} onClick={() => void run('/api/customer/actions', 'POST', { period, findingKey: f.key }, 'Added to your actions.')} className={secondaryBtnCls}>
                  <Plus className="h-3.5 w-3.5" /> Add to my actions
                </button>
                {f.section !== 'review' && (
                  <button type="button" onClick={() => onOpenSection(f.section as Exclude<Finding['section'], 'review'>)} className={secondaryBtnCls}>
                    Open
                  </button>
                )}
              </div>
            </div>
          ))}
          {actions.length > 0 && (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800" aria-label="My actions">
              {actions.map((a) => (
                <li key={a.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <div className={`text-sm ${a.status === 'done' ? 'line-through text-slate-400' : ''}`}>{a.title}</div>
                    <div className={mutedCls}>
                      Goal: {GOAL_LABELS[a.goalMetric]}
                      {a.periodYm !== period && ` · from ${monthLabel(a.periodYm)}`}
                    </div>
                  </div>
                  {a.status === 'open' && (
                    <span className="flex gap-1.5">
                      <button type="button" disabled={busy} onClick={() => void run(`/api/customer/actions/${a.id}`, 'PATCH', { status: 'done' }, 'Action done.')} className={secondaryBtnCls}>
                        <Check className="h-3.5 w-3.5" /> Done
                      </button>
                      <button type="button" disabled={busy} aria-label={`Dismiss ${a.title}`} onClick={() => void run(`/api/customer/actions/${a.id}`, 'PATCH', { status: 'dismissed' }, 'Action dismissed.')} className={secondaryBtnCls}>
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className={`${cardCls} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold">Written review</h2>
          <button type="button" disabled={busy} onClick={() => void run('/api/customer/reviews/generate', 'POST', { period }, 'Review written.')} className={primaryBtnCls}>
            <FileText className="h-3.5 w-3.5" /> {busy ? 'Working…' : data.review ? 'Write again' : 'Write review'}
          </button>
        </div>
        {data.review ? (
          <>
            <p className="whitespace-pre-line text-sm leading-relaxed">{data.review.summary}</p>
            <p className={mutedCls}>
              {data.review.summarySource === 'ai' ? 'Written by AI from the numbers on this page.' : 'Built directly from your records, without AI.'} Saved{' '}
              {new Date(data.review.generatedAt).toLocaleString()}
              {!data.review.isFinal && ', before the month ended'}. Later changes are not included until you write it again.
            </p>
          </>
        ) : (
          <p className={mutedCls}>No review saved for {monthLabel(period)}. It uses up to 3 AI credits.</p>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className={`${cardCls} space-y-4`}>
          <h2 className="font-display text-base font-semibold">Sales and refunds</h2>
          <form onSubmit={saveSale} className="grid grid-cols-2 gap-2">
            <select aria-label="Type" value={sale.kind} onChange={(e) => setSale({ ...sale, kind: e.target.value })} className={inputCls}>
              <option value="sale">Sale</option>
              <option value="refund">Refund</option>
            </select>
            <input aria-label="Amount in USD" type="number" required min={0.01} step="any" value={sale.amountUsd} onChange={(e) => setSale({ ...sale, amountUsd: e.target.value })} placeholder="Amount ($)" className={inputCls} />
            <input aria-label="Date" type="date" required value={sale.occurredOn} onChange={(e) => setSale({ ...sale, occurredOn: e.target.value })} className={inputCls} />
            <select aria-label="Customer" value={sale.clientId} onChange={(e) => setSale({ ...sale, clientId: e.target.value })} className={inputCls}>
              <option value="">No linked lead</option>
              {leads.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            <input aria-label="Description" maxLength={200} value={sale.description} onChange={(e) => setSale({ ...sale, description: e.target.value })} placeholder="What was it for? (optional)" className={inputCls} />
            <button type="submit" disabled={busy} className={primaryBtnCls}>
              Record
            </button>
          </form>
          {data.transactions.length === 0 ? (
            <p className={mutedCls}>Nothing recorded for {monthLabel(period)}.</p>
          ) : (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {data.transactions.map((t) => (
                <li key={t.id} className="py-2 flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate">
                    <span className="font-mono text-xs text-slate-500">{t.occurredOn}</span> {t.description || (t.kind === 'refund' ? 'Refund' : 'Sale')}
                  </span>
                  <span className="flex items-center gap-2 font-mono tabular-nums">
                    {t.kind === 'refund' ? '−' : ''}
                    {format(t.amountUsd, 'usd')}
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Remove ${t.kind} of ${t.amountUsd}`}
                      onClick={() => {
                        if (window.confirm('Remove this from your results?')) void run(`/api/customer/transactions/${t.id}`, 'DELETE', null, 'Removed.');
                      }}
                      className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={`${cardCls} space-y-3`}>
          <h2 className="font-display text-base font-semibold">Where results came from</h2>
          {data.contributions.length === 0 ? (
            <p className={mutedCls}>No leads or sales in {monthLabel(period)}.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className={mutedCls}>
                <tr>
                  <th className="py-1.5 font-medium">Source</th>
                  <th className="py-1.5 font-medium text-right">New leads</th>
                  <th className="py-1.5 font-medium text-right">Recorded sales</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {data.contributions.map((c) => (
                  <tr key={c.source}>
                    <td className="py-2">{c.source}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{c.leads}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{format(c.revenueUsd, 'usd')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className={mutedCls}>Shows the source saved on each lead. It does not prove the channel caused the sale.</p>
        </section>
      </div>

      <section className={`${cardCls} space-y-3`}>
        <h2 className="font-display text-base font-semibold">Where these numbers come from</h2>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2">
          {data.dataSources.map((s) => (
            <li key={s.key} className="flex items-start justify-between gap-3 text-sm">
              <span>
                {s.label}
                <span className={`block ${mutedCls}`}>
                  {s.how}
                  {s.lastRecordOn && ` · last added ${s.lastRecordOn}`}
                </span>
              </span>
              <span className={`text-xs font-medium whitespace-nowrap ${s.status === 'in_use' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}>
                {s.status === 'in_use' ? 'In use' : s.status === 'empty' ? 'No records yet' : 'Not connected'}
              </span>
            </li>
          ))}
        </ul>
        <p className={mutedCls}>Months run from the 1st to the last day, in UTC. Amounts are in US dollars.</p>
      </section>
    </div>
  );
}
