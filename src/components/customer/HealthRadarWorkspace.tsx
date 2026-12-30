import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, MessageSquare, Plus, RefreshCw, Sparkles, X } from 'lucide-react';
import type { HealthChange, HealthCheck, HealthLimits, HealthStatus } from '../../utils/businessHealth.ts';
import { GOAL_LABELS, type GoalMetric, type Section } from '../../utils/businessIntelligence.ts';
import type { ActionOutcome, Opportunity } from '../../utils/opportunityRadar.ts';
import { cardCls, format, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';

interface Health {
  checks: HealthCheck[];
  limits: HealthLimits;
  changes: HealthChange[];
  daysMonitored: number;
  lastSavedOn: string | null;
}
interface RadarAction {
  id: string;
  title: string;
  goalMetric: GoalMetric;
  clientId: string | null;
  status: 'open' | 'done';
  createdAt: string;
  outcome: ActionOutcome | null;
}
interface Radar {
  opportunities: Opportunity[];
  total: number;
  actions: RadarAction[];
}
interface Draft {
  clientId: string;
  subject: string;
  message: string;
  source: 'ai' | 'blueprint';
}

interface HealthRadarWorkspaceProps {
  workspaceId: string;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onOpenSection: (section: Section) => void;
}

const STATUS: Record<HealthStatus, { label: string; cls: string }> = {
  problem: { label: 'Problem', cls: 'border-rose-500/40 text-rose-600 dark:text-rose-400' },
  watch: { label: 'Watch', cls: 'border-amber-500/40 text-amber-600 dark:text-amber-400' },
  good: { label: 'Good', cls: 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400' },
  unknown: { label: 'Not enough data', cls: 'border-slate-400/40 text-slate-500' },
};
const STATUS_ORDER: HealthStatus[] = ['problem', 'watch', 'good', 'unknown'];

function describeOutcome(a: RadarAction): string {
  if (!a.outcome) return 'Not tied to one customer, so no result is shown here. Follow the goal in Business Review.';
  const parts = [
    ...(a.outcome.movedTo ? [`moved to "${a.outcome.movedTo.replace('_', ' ')}"`] : []),
    ...(a.outcome.salesUsd !== null ? [`${format(a.outcome.salesUsd, 'usd')} in recorded sales`] : []),
  ];
  return parts.length > 0 ? `Since you added this: ${parts.join(', ')}.` : 'No change recorded since you added this.';
}

export function HealthRadarWorkspace({ workspaceId, liveRefreshTick, apiCall, notify, onOpenSection }: HealthRadarWorkspaceProps) {
  const [data, setData] = useState<{ health: Health; radar: Radar } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [explanation, setExplanation] = useState<{ text: string; source: 'ai' | 'rules' } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [limits, setLimits] = useState<{ leadWaitDays: string; postGapDays: string } | null>(null);
  const latestRequest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latestRequest.current;
    setError('');
    const query = `?workspaceId=${encodeURIComponent(workspaceId)}`;
    try {
      const [health, radar] = await Promise.all([apiCall(`/api/customer/health${query}`), apiCall(`/api/customer/radar${query}`)]);
      if (request === latestRequest.current) setData({ health, radar });
    } catch (err) {
      if (request === latestRequest.current) setError(err instanceof Error ? err.message : 'Could not load your business health.');
    }
  }, [apiCall, workspaceId]);

  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);

  /** Sends one request with the buttons locked, and shows any error. */
  const send = async (url: string, method: string, body: Record<string, unknown>): Promise<any | null> => {
    setBusy(true);
    try {
      return await apiCall(url, { method, body: JSON.stringify({ workspaceId, ...body }) });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };
  const change = async (url: string, method: string, body: Record<string, unknown>, success: string) => {
    const res = await send(url, method, body);
    if (!res) return false;
    notify(success, 'success');
    await load();
    return true;
  };

  const decide = (o: Opportunity, status: 'open' | 'dismissed') =>
    change('/api/customer/actions', 'POST', { period: new Date().toISOString().slice(0, 7), findingKey: o.key, status }, status === 'open' ? 'Added to your actions.' : 'Hidden for 30 days.');

  const writeMessage = async (clientId: string) => {
    const res = await send(`/api/customer/leads/${clientId}/ai-followup`, 'POST', { channel: 'email' });
    if (res) setDraft({ clientId, subject: res.subject, message: res.message, source: res.source });
  };
  const copyDraft = async (d: Draft) => {
    try {
      await navigator.clipboard.writeText(d.subject ? `Subject: ${d.subject}\n\n${d.message}` : d.message);
      notify('Message copied.', 'success');
    } catch {
      notify('Copying is blocked in this browser. Select the text instead.', 'error');
    }
  };
  const saveLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await change('/api/customer/health/limits', 'PUT', { leadWaitDays: Number(limits!.leadWaitDays), postGapDays: Number(limits!.postGapDays) }, 'Limits saved.');
    if (ok) {
      setLimits(null);
      setExplanation(null); // It described the checks under the old limits.
    }
  };

  const header = (
    <div>
      <h1 className="font-display text-2xl font-bold tracking-tight">Health & Opportunities</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">What is working, what needs attention, and where you can grow.</p>
    </div>
  );
  if (!data) {
    return (
      <div className="space-y-5">
        {header}
        {error ? (
          <div role="alert" className={`${cardCls} text-center space-y-3`}>
            <p className="text-sm">{error}</p>
            <button type="button" onClick={() => void load()} className={secondaryBtnCls}>
              <RefreshCw className="h-3.5 w-3.5" /> Try again
            </button>
          </div>
        ) : (
          <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>
            Checking your records…
          </div>
        )}
      </div>
    );
  }

  const { health, radar } = data;
  const checks = [...health.checks].sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status));
  const labelOf = (key: string) => health.checks.find((c) => c.key === key)?.label ?? key;
  const draftBox = (clientId: string) =>
    draft?.clientId === clientId && (
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2 text-sm">
        {draft.subject && <div className="font-semibold">Subject: {draft.subject}</div>}
        <p className="whitespace-pre-wrap">{draft.message}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void copyDraft(draft)} className={secondaryBtnCls}>
            <Copy className="h-3.5 w-3.5" /> Copy
          </button>
          <button type="button" onClick={() => setDraft(null)} className={secondaryBtnCls}>
            Close
          </button>
          <span className={mutedCls}>{draft.source === 'ai' ? 'Written by AI.' : 'From a template, without AI.'} Not sent: copy it and send it yourself.</span>
        </div>
      </div>
    );

  return (
    <div className="space-y-5">
      {header}
      {error && (
        <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
          Could not refresh: {error}
        </p>
      )}

      <section className={`${cardCls} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold">Business health</h2>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setLimits(limits ? null : { leadWaitDays: String(health.limits.leadWaitDays), postGapDays: String(health.limits.postGapDays) })}
              className={secondaryBtnCls}
            >
              Change limits
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void send('/api/customer/health/explain', 'POST', {}).then((r) => r && setExplanation(r))}
              className={primaryBtnCls}
            >
              <Sparkles className="h-3.5 w-3.5" /> Explain this (up to 2 credits)
            </button>
          </div>
        </div>
        {limits && (
          <form onSubmit={saveLimits} className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3">
            <label className={mutedCls}>
              Days a new lead may wait
              <input type="number" required min={1} max={60} step={1} value={limits.leadWaitDays} onChange={(e) => setLimits({ ...limits, leadWaitDays: e.target.value })} className={`${inputCls} mt-1`} />
            </label>
            <label className={mutedCls}>
              Days between posts
              <input type="number" required min={1} max={90} step={1} value={limits.postGapDays} onChange={(e) => setLimits({ ...limits, postGapDays: e.target.value })} className={`${inputCls} mt-1`} />
            </label>
            <button type="submit" disabled={busy} className={primaryBtnCls}>
              Save limits
            </button>
          </form>
        )}
        {explanation && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
            <p className="whitespace-pre-line text-sm leading-relaxed">{explanation.text}</p>
            <p className={mutedCls}>{explanation.source === 'ai' ? 'Written by AI from the checks below.' : 'Built directly from the checks below, without AI.'}</p>
          </div>
        )}
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {checks.map((c) => (
            <li key={c.key} data-check={c.key} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">{c.label}</span>
                <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${STATUS[c.status].cls}`}>{STATUS[c.status].label}</span>
              </div>
              <p className="text-sm">{c.evidence}</p>
              <p className={mutedCls}>{c.rule}</p>
              {(c.status === 'problem' || c.status === 'watch') && (
                <button type="button" onClick={() => onOpenSection(c.section)} className={secondaryBtnCls}>
                  Open
                </button>
              )}
            </li>
          ))}
        </ul>
        <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-1.5">
          <h3 className="text-sm font-medium">Recent changes</h3>
          {health.changes.length === 0 ? (
            <p className={mutedCls}>
              {health.daysMonitored < 2 ? 'Checked once a day. Changes appear from the second day.' : `No change in the ${health.daysMonitored} days checked.`}
            </p>
          ) : (
            <ul className="space-y-1 text-sm">
              {health.changes.map((c) => (
                <li key={`${c.day}-${c.key}`}>
                  <span className="font-mono text-xs text-slate-500">{c.day}</span> {labelOf(c.key)}: {STATUS[c.from].label} → {STATUS[c.to].label}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className={`${cardCls} space-y-4`}>
        <div>
          <h2 className="font-display text-base font-semibold">Growth opportunities</h2>
          <p className={mutedCls}>Found in your own records. The most urgent come first.</p>
        </div>
        {radar.opportunities.length === 0 && <p className={mutedCls}>No opportunities right now. They appear as you add leads, sales and campaigns.</p>}
        {radar.opportunities.map((o) => (
          <div key={o.key} data-opportunity={o.kind} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">{o.title}</span>
              {o.estimateUsd !== null && (
                <span className="rounded-md border border-amber-500/40 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                  Estimate: {format(o.estimateUsd, 'usd')}, the value you entered
                </span>
              )}
            </div>
            <p className={mutedCls}>
              {o.evidence} Helps: {GOAL_LABELS[o.goalMetric]}.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => void decide(o, 'open')} className={secondaryBtnCls}>
                <Plus className="h-3.5 w-3.5" /> Add to my actions
              </button>
              {o.clientId ? (
                <button type="button" disabled={busy} onClick={() => void writeMessage(o.clientId!)} className={secondaryBtnCls}>
                  <MessageSquare className="h-3.5 w-3.5" /> Draft a message
                </button>
              ) : (
                <button type="button" onClick={() => onOpenSection(o.section)} className={secondaryBtnCls}>
                  Open
                </button>
              )}
              <button type="button" disabled={busy} onClick={() => void decide(o, 'dismissed')} className={secondaryBtnCls}>
                <X className="h-3.5 w-3.5" /> Not now
              </button>
            </div>
            {o.clientId && draftBox(o.clientId)}
          </div>
        ))}
        {radar.total > radar.opportunities.length && (
          <p className={mutedCls}>
            Showing {radar.opportunities.length} of {radar.total}.
          </p>
        )}
      </section>

      {radar.actions.length > 0 && (
        <section className={`${cardCls} space-y-2`}>
          <h2 className="font-display text-base font-semibold">Your actions and what happened next</h2>
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {radar.actions.map((a) => (
              <li key={a.id} className="py-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium">{a.title}</div>
                    <div className={mutedCls}>
                      Added {a.createdAt.slice(0, 10)} · Goal: {GOAL_LABELS[a.goalMetric]} · {a.status === 'done' ? 'Done' : 'Open'}
                    </div>
                    <div className="text-sm">{describeOutcome(a)}</div>
                  </div>
                  <span className="flex gap-1.5">
                    {a.clientId && (
                      <button type="button" disabled={busy} onClick={() => void writeMessage(a.clientId!)} className={secondaryBtnCls}>
                        <MessageSquare className="h-3.5 w-3.5" /> Draft a message
                      </button>
                    )}
                    {a.status === 'open' && (
                      <button type="button" disabled={busy} onClick={() => void change(`/api/customer/actions/${a.id}`, 'PATCH', { status: 'done' }, 'Action done.')} className={secondaryBtnCls}>
                        <Check className="h-3.5 w-3.5" /> Done
                      </button>
                    )}
                  </span>
                </div>
                {a.clientId && draftBox(a.clientId)}
              </li>
            ))}
          </ul>
          <p className={mutedCls}>Shows what was recorded after you added the action. It does not prove the action caused it.</p>
        </section>
      )}
    </div>
  );
}
