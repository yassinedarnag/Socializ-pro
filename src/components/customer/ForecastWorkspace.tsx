import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Sparkles, Target } from 'lucide-react';
import { roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import { GOAL_LABELS, type Finding, type Section } from '../../utils/businessIntelligence.ts';
import { METHOD_TEXT, MIN_MONTHS, monthName, type ForecastMetric, type MetricForecast } from '../../utils/forecasting.ts';
import { ForecastChart } from './ForecastChart.tsx';
import { cardCls, format, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { SuggestionList } from './SuggestionList.tsx';

interface Checked {
  id: string;
  madeIn: string;
  metric: ForecastMetric;
  targetYm: string;
  low: number;
  likely: number;
  high: number;
  actual: number | null;
  inRange: boolean | null;
}
interface Data {
  ym: string;
  forecasts: MetricForecast[];
  goals: Array<{ metric: ForecastMetric; target: number; verdict: 'above' | 'within' | 'below' | null }>;
  checked: Checked[];
  suggestions: Finding[];
}
interface ForecastWorkspaceProps {
  workspaceId: string;
  role: CustomerRole;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onOpenSection: (section: Section) => void;
}

/** Later in the month a goal would only repeat what already happened. */
const LAST_DAY_FOR_GOAL = 20;
const VERDICT = {
  above: 'Your goal is above this range. It needs something you did not do in past months.',
  within: 'Your goal is inside this range.',
  below: 'Your goal is below this range. You could aim higher.',
};
const HOW_TO: Record<ForecastMetric, { text: string; section: Section; button: string }> = {
  revenue: { text: 'You can add earlier sales with their dates in the Business Review, or import an order file from your online shop.', section: 'shop', button: 'Import orders' },
  new_leads: { text: 'Leads are counted from the day they reach your inbox.', section: 'leads', button: 'Open Leads Inbox' },
  new_customers: { text: 'Customers are counted when you move a lead to Won, or import orders.', section: 'leads', button: 'Open Leads Inbox' },
};
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function ForecastWorkspace({ workspaceId, role, liveRefreshTick, apiCall, notify, onOpenSection }: ForecastWorkspaceProps) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [explanation, setExplanation] = useState<{ text: string; source: 'ai' | 'rules' } | null>(null);
  const mayDecide = roleCan(role, 'results');

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await apiCall(`/api/customer/forecast?workspaceId=${encodeURIComponent(workspaceId)}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your forecast.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);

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
  const setGoal = (metric: ForecastMetric, targetValue: number) =>
    void run(async () => {
      await apiCall('/api/customer/goals', { method: 'PUT', body: JSON.stringify({ workspaceId, metric, period: data!.ym, targetValue }) });
      notify('Goal saved. You can change it in the Business Review.', 'success');
      await load();
    });

  const header = (
    <div>
      <h1 className="font-display text-2xl font-bold tracking-tight">Forecast</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">What this month and the next two may bring if things go on as before, from your own finished months.</p>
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
          <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>Loading your forecast…</div>
        )}
      </div>
    );
  }
  const anyReady = data.forecasts.some((f) => f.status === 'ready');
  const judged = data.checked.filter((c) => c.inRange !== null);

  return (
    <div className="space-y-5">
      {header}
      {anyReady && mayDecide && (
        <section aria-label="Explanation" className={`${cardCls} space-y-2`}>
          {explanation && (
            <>
              <p className="text-sm whitespace-pre-line">{explanation.text}</p>
              <p className={mutedCls}>{explanation.source === 'ai' ? 'Written by AI from the numbers on this page.' : 'Built from the numbers on this page. AI text is not available right now.'}</p>
            </>
          )}
          <button type="button" disabled={busy} onClick={() => void run(async () => setExplanation(await apiCall('/api/customer/forecast/explain', { method: 'POST', body: JSON.stringify({ workspaceId }) })))} className={secondaryBtnCls}>
            <Sparkles className="h-3.5 w-3.5" /> {busy ? 'Working…' : 'Explain in plain words (2 AI credits)'}
          </button>
        </section>
      )}
      <SuggestionList workspaceId={workspaceId} suggestions={data.suggestions} canDecide={mayDecide} apiCall={apiCall} notify={notify} onChanged={load} onOpenSection={onOpenSection} />
      {data.forecasts.map((f) => {
        const goal = data.goals.find((g) => g.metric === f.metric);
        if (f.status !== 'ready') {
          return (
            <section key={f.metric} aria-label={f.label} className={`${cardCls} space-y-3`}>
              <h2 className="font-display text-base font-semibold">{f.label}</h2>
              <p className="text-sm">
                Not enough history for a forecast. We need {MIN_MONTHS} full months in a row, and have {f.history.length}.
                {f.gap && ` Nothing is recorded for ${monthName(f.gap)}, so the months before it are not used.`}
              </p>
              <p className={mutedCls}>{HOW_TO[f.metric].text} The first month is not used, because records often start in the middle of it.</p>
              <button type="button" onClick={() => onOpenSection(HOW_TO[f.metric].section)} className={secondaryBtnCls}>{HOW_TO[f.metric].button}</button>
            </section>
          );
        }
        const [now] = f.months;
        return (
          <section key={f.metric} aria-label={f.label} className={`${cardCls} space-y-4`}>
            <div>
              <h2 className="font-display text-base font-semibold">{f.label}</h2>
              <p className={mutedCls}>{METHOD_TEXT[f.method]} Based on {count(f.history.length, 'finished month')}.</p>
            </div>
            <div className="dark screen p-4"><ForecastChart title={f.label} unit={f.unit} history={f.history} months={f.months} goal={goal?.target ?? null} /></div>
            <table className="w-full text-sm text-left">
              <thead className={mutedCls}><tr><th className="py-1 font-medium">Projection</th><th className="font-medium text-right">Range</th><th className="font-medium text-right pl-3">Most likely</th></tr></thead>
              <tbody className="tabular-nums">
                {f.months.map((m, i) => (
                  <tr key={m.ym} className="border-t border-slate-200 dark:border-slate-800">
                    <td className="py-2 pr-2">{monthName(m.ym)}{i === 0 && f.soFar !== null && <span className={`block ${mutedCls}`}>{format(f.soFar, f.unit)} recorded so far</span>}</td>
                    <td className="text-right pl-2">{format(m.low, f.unit)} to {format(m.high, f.unit)}</td>
                    <td className="text-right pl-3">{format(m.likely, f.unit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {f.looksIncomplete && <p className="text-sm text-amber-700 dark:text-amber-400">Much less is recorded for {monthName(now.ym)} than usual by this day. If something is not entered yet, add it: the projection for this month is too low until then.</p>}
            <details>
              <summary className={`cursor-pointer ${mutedCls}`}>Recorded months</summary>
              <ul className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-1 text-sm tabular-nums">
                {[...f.history].reverse().map((h) => <li key={h.ym} className="flex justify-between gap-2"><span className="text-slate-500">{monthName(h.ym)}</span> {format(h.value, f.unit)}</li>)}
              </ul>
            </details>
            <p className={mutedCls}>In your past months, this way of forecasting was wrong by {format(f.typicalMiss, f.unit)} on average.</p>
            <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 dark:border-slate-800 pt-3 text-sm">
              {goal ? (
                <p>Goal for {monthName(now.ym)}: {format(goal.target, f.unit)}. {goal.verdict && VERDICT[goal.verdict]}</p>
              ) : mayDecide && now.likely >= 1 && new Date().getUTCDate() <= LAST_DAY_FOR_GOAL ? (
                <>
                  <p>No goal for {monthName(now.ym)} yet.</p>
                  <button type="button" disabled={busy} onClick={() => setGoal(f.metric, now.likely)} className={secondaryBtnCls}><Target className="h-3.5 w-3.5" /> Use {format(now.likely, f.unit)} as goal</button>
                  {now.high > now.likely && <button type="button" disabled={busy} onClick={() => setGoal(f.metric, now.high)} className={secondaryBtnCls}><Target className="h-3.5 w-3.5" /> Aim for {format(now.high, f.unit)}</button>}
                </>
              ) : (
                <p>No goal for {monthName(now.ym)}.</p>
              )}
            </div>
          </section>
        );
      })}
      {anyReady && (
        <section aria-label="Earlier forecasts" className={`${cardCls} space-y-3`}>
          <h2 className="font-display text-base font-semibold">Were earlier forecasts right?</h2>
          {data.checked.length === 0 ? (
            <p className="text-sm text-slate-500">From the 5th of each month we keep the forecast for the next two months. When those months are over, you see here what really happened.</p>
          ) : (
            <>
              {judged.length > 0 && <p className="text-sm">{judged.filter((c) => c.inRange).length} of {count(judged.length, 'forecast')} had the real result inside the range.</p>}
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className={mutedCls}><tr><th className="py-1 font-medium">Month</th><th className="font-medium">Made in</th><th className="font-medium text-right">Range</th><th className="font-medium text-right">Real result</th></tr></thead>
                  <tbody className="tabular-nums">
                    {data.checked.slice(0, 12).map((c) => {
                      const unit = c.metric === 'revenue' ? 'usd' : 'count';
                      return (
                        <tr key={c.id} className="border-t border-slate-200 dark:border-slate-800">
                          <td className="py-2 pr-3">{monthName(c.targetYm)}<span className={`block ${mutedCls}`}>{GOAL_LABELS[c.metric]}</span></td>
                          <td className="pr-3">{monthName(c.madeIn)}</td>
                          <td className="text-right pr-3">{format(c.low, unit)} to {format(c.high, unit)}</td>
                          <td className="text-right">{c.actual === null ? 'Not recorded' : format(c.actual, unit)}<span className={`block ${mutedCls}`}>{c.inRange === null ? '' : c.inRange ? 'Inside the range' : c.actual! > c.high ? 'Above the range' : 'Below the range'}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}
      <p className={mutedCls}>A projection, not a promise. If things go on as before, the real result lands inside the range about 8 times in 10, less often when a business grows or shrinks fast. It knows nothing about plans, holidays or new competitors, and it is only as complete as your records.</p>
    </div>
  );
}
