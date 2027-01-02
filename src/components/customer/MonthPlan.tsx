import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Sparkles } from 'lucide-react';
import type { CalendarStart } from '../../services/calendarStartService.ts';
import { cardCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';

interface MonthPlanProps {
  workspaceId: string;
  liveRefreshTick: number;
  mayWrite: boolean;
  creditsLeft: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => Promise<void>;
  onCalendar: () => void;
}

/** A draft for each of the next 30 days that is still empty. */
export function MonthPlan({ workspaceId, liveRefreshTick, mayWrite, creditsLeft, apiCall, notify, onRefresh, onCalendar }: MonthPlanProps) {
  const [start, setStart] = useState<CalendarStart | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      setStart((await apiCall(`/api/customer/month?workspaceId=${encodeURIComponent(workspaceId)}`)).starts[0] ?? null);
    } catch {
      // The button still works, and says what is wrong.
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);
  const working = start?.status === 'working';
  useEffect(() => {
    if (!working) return;
    const timer = window.setInterval(() => void load(), 3000);
    return () => {
      window.clearInterval(timer);
      void onRefresh(); // it is done now, so the calendar is another one
    };
  }, [working, load, onRefresh]);
  const begin = async () => {
    setBusy(true);
    try {
      await apiCall('/api/customer/month', { method: 'POST', body: JSON.stringify({ workspaceId }) });
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className={`${cardCls} space-y-4`}>
      <div>
        <h2 className="font-display text-base font-bold">30 days of posts at once</h2>
        <p className={mutedCls}>AI writes one draft for each of the next 30 days that is still empty: with your brand voice, your topics, the prices on your website and your good times. Nothing goes out before you approve it.</p>
      </div>
      {start && (
        <div role="status" className="text-sm">
          {start.status === 'working' ? 'AI is writing your posts. You can leave this page.' : start.status === 'failed' ? <p className="font-semibold text-rose-700 dark:text-rose-300">{start.note}</p> : <p><span className="font-semibold">Done: {start.saved} drafts in {start.seconds} seconds.</span> {start.note.split('\n').map((n) => <span key={n}>{n} </span>)}</p>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {mayWrite && <button type="button" disabled={busy || working || creditsLeft < 4} onClick={() => void begin()} className={`${primaryBtnCls} min-h-10`}><Sparkles className="h-4 w-4" /> {working ? 'Working…' : 'Fill my next 30 days'}</button>}
        {start?.status === 'ready' && <button type="button" onClick={onCalendar} className={`${secondaryBtnCls} min-h-10`}><CalendarDays className="h-3.5 w-3.5" /> See it in the calendar</button>}
        <span className={mutedCls}>Uses 4 AI credits for each post. You have {creditsLeft.toLocaleString('en-US')} left this month.</span>
      </div>
    </section>
  );
}
