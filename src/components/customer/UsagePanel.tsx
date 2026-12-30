import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { GOAL_LABELS, type GoalProgress, type Metric } from '../../utils/businessIntelligence.ts';
import type { UsageMonth, UsageNotice } from '../../utils/usageInsights.ts';
import { cardCls, format, mutedCls, secondaryBtnCls } from './growthUi.ts';

interface Allowance {
  used: number;
  limit: number;
  projection: number | null;
}
interface Usage {
  period: { ym: string; daysElapsed: number; daysTotal: number };
  planId: string;
  posts: Allowance;
  aiCredits: Allowance;
  seats: { used: number; limit: number };
  months: UsageMonth[];
  fit: { planId: string | null; planName: string | null; posts: number; aiCredits: number; monthsCompared: number } | null;
  notices: UsageNotice[];
  results: Metric[];
  goals: GoalProgress[];
}

interface UsagePanelProps {
  workspaceId: string;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
}

function Meter({ label, used, limit, note }: { label: string; used: number; limit: number; note?: string }) {
  return (
    <div className="space-y-1.5" data-usage={label}>
      <div className="flex justify-between gap-2 text-sm">
        <span>{label}</span>
        <span className="font-mono tabular-nums">
          {used.toLocaleString('en-US')} of {limit.toLocaleString('en-US')}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
        <div className={`h-full ${used >= limit * 0.8 ? 'bg-amber-500' : 'bg-orange-500'}`} style={{ width: `${Math.min(100, (used / Math.max(1, limit)) * 100)}%` }} />
      </div>
      {note && <p className={mutedCls}>{note}</p>}
    </div>
  );
}

export function UsagePanel({ workspaceId, liveRefreshTick, apiCall }: UsagePanelProps) {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setUsage(await apiCall(`/api/customer/usage?workspaceId=${encodeURIComponent(workspaceId)}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your usage.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);

  if (error) {
    return (
      <div role="alert" className={`${cardCls} flex flex-wrap items-center justify-between gap-3 text-sm`}>
        {error}
        <button type="button" onClick={() => void load()} className={secondaryBtnCls}>
          <RefreshCw className="h-3.5 w-3.5" /> Try again
        </button>
      </div>
    );
  }
  if (!usage) {
    return (
      <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>
        Loading your usage…
      </div>
    );
  }
  const projected = (a: Allowance) => (a.projection === null ? undefined : `Projection: about ${a.projection.toLocaleString('en-US')} by month end, at the current daily rate`);
  return (
    <div className="space-y-5">
      {usage.notices.map((n) => (
        <p key={n.text} role={n.level === 'warning' ? 'alert' : undefined} className={`rounded-xl border p-3 text-sm ${n.level === 'warning' ? 'border-amber-500/40 bg-amber-500/10' : 'border-slate-200 dark:border-slate-800'}`}>
          {n.text}
        </p>
      ))}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className={`${cardCls} space-y-4`}>
          <h2 className="font-display text-base font-semibold">Used this month</h2>
          <Meter label="Posts" {...usage.posts} note={projected(usage.posts)} />
          <Meter label="AI credits" {...usage.aiCredits} note={projected(usage.aiCredits)} />
          <Meter label="Team seats" {...usage.seats} note="Includes the owner and open invitations" />
          <p className={mutedCls}>
            {!usage.fit
              ? 'After your first full month, you will see here which plan fits your real use.'
              : usage.fit.planName
                ? `Your busiest month of the last ${usage.fit.monthsCompared}: ${usage.fit.posts} posts and ${usage.fit.aiCredits} AI credits. The smallest plan that covers this and your team is ${usage.fit.planName}${usage.fit.planId === usage.planId ? ', the one you have' : ''}.`
                : `Your busiest month of the last ${usage.fit.monthsCompared}: ${usage.fit.posts} posts and ${usage.fit.aiCredits} AI credits. No plan covers this fully.`}
          </p>
        </section>
        <section className={`${cardCls} space-y-3`}>
          <h2 className="font-display text-base font-semibold">What you got this month</h2>
          <ul className="space-y-2 text-sm">
            {usage.results.map((m) => {
              const goal = usage.goals.find((g) => g.metric === m.key);
              return (
                <li key={m.key} className="flex justify-between gap-3">
                  <span>{GOAL_LABELS[m.key as GoalProgress['metric']]}</span>
                  <span className="font-mono tabular-nums">
                    {format(m.value, m.unit)}
                    {goal && ` of ${format(goal.target, goal.unit)}`}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className={mutedCls}>Actual results so far, from the same records as your Business Review. "—" means not recorded.</p>
        </section>
      </div>
      <section className={`${cardCls} space-y-3`}>
        <h2 className="font-display text-base font-semibold">Usage by month</h2>
        <table className="w-full text-left text-sm">
          <thead className={mutedCls}>
            <tr>
              <th className="py-1.5 font-medium">Month</th>
              <th className="py-1.5 font-medium text-right">Posts</th>
              <th className="py-1.5 font-medium text-right">AI credits</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {usage.months.map((m) => (
              <tr key={m.ym}>
                <td className="py-2">
                  {m.ym}
                  {m.ym === usage.period.ym && <span className={mutedCls}> (so far)</span>}
                </td>
                <td className="py-2 text-right font-mono tabular-nums">{m.posts}</td>
                <td className="py-2 text-right font-mono tabular-nums">{m.aiCredits}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
