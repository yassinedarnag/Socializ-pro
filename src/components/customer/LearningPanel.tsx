import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Sparkles, Undo2 } from 'lucide-react';
import { dateLocale } from '../../i18n/index.ts';
import type { LearningData } from '../../services/learningService.ts';
import type { TraitValue } from '../../utils/learning.ts';
import { cardCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';

interface LearningPanelProps {
  workspaceId: string;
  liveRefreshTick: number;
  mayWrite: boolean;
  mayManage: boolean;
  showNumbers: boolean;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => Promise<void>;
}
const WORKS: Record<TraitValue, string> = {
  question: 'Posts that start with a question',
  number: 'Posts that start with a number',
  statement: 'Posts that start with a clear statement',
  short: 'Short posts',
  long: 'Longer posts',
  picture: 'Posts with a picture',
  video: 'Posts with a video',
  none: 'Posts without a picture',
};

/** Which posts brought people, and the next drafts written after them. */
export function LearningPanel({ workspaceId, liveRefreshTick, mayWrite, mayManage, showNumbers, apiCall, notify, onRefresh }: LearningPanelProps) {
  const [data, setData] = useState<LearningData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const base = '/api/customer/learning';
  const load = useCallback(async () => {
    try {
      setData(await apiCall(`${base}?workspaceId=${encodeURIComponent(workspaceId)}`));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this page.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);
  const run = async (path: string, method: string, body: object, done: (r: any) => string) => {
    setBusy(true);
    try {
      notify(done(await apiCall(`${base}${path}`, { method, body: JSON.stringify({ workspaceId, ...body }) })), 'success');
      await Promise.all([load(), onRefresh()]);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy(false);
    }
  };
  if (!data) return <p role={error ? 'alert' : 'status'} className={`${cardCls} text-sm`}>{error || 'Loading…'}</p>;

  return (
    <div className="space-y-5">
      <section className={`${cardCls} space-y-4`}>
        <div>
          <h2 className="font-display text-base font-bold">Learn from your results</h2>
          <p className={mutedCls}>We count who came to your pages through the link in each post. AI then rewrites the first lines of your drafts for the next seven days, and adds a fitting picture of yours where one is missing. Approved posts are never touched.</p>
        </div>
        <label className="flex cursor-pointer items-start gap-3 text-sm">
          <input type="checkbox" disabled={!mayManage || busy} checked={data.on} onChange={(e) => void run('', 'PUT', { on: e.target.checked }, () => (e.target.checked ? 'AI improves your drafts once a week.' : 'Switched off.'))} className="mt-0.5 h-5 w-5 shrink-0 accent-orange-600" />
          <span>
            <span className="block font-semibold">Improve my drafts every week</span>
            <span className={mutedCls}>{data.on && data.nextAt ? `Next time: ${new Date(data.nextAt).toLocaleString(dateLocale(), { weekday: 'long', hour: 'numeric', minute: '2-digit' })}` : 'Uses 4 AI credits for each draft, 10 drafts at most.'}</span>
          </span>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          {mayWrite && <button type="button" disabled={busy || !data.enough || data.lessons.length === 0} onClick={() => void run('/run', 'POST', {}, (r) => r.note)} className={`${primaryBtnCls} min-h-10`}><Sparkles className="h-4 w-4" /> {busy ? 'Working…' : 'Improve my drafts now'}</button>}
          {data.note && <p role="status" className={mutedCls}>{data.note}</p>}
        </div>
      </section>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <section className={`${cardCls} space-y-3`}>
          <h2 className="font-display text-base font-bold">What works for you</h2>
          {!data.enough ? (
            <p className="text-sm">There is not enough to compare yet. It needs at least 6 published posts and 20 visits through their links. Put a link to your landing page into your posts.</p>
          ) : data.lessons.length === 0 ? (
            <p className="text-sm">No kind of post was clearly better than the others.</p>
          ) : (
            <ul className="space-y-3">
              {data.lessons.map((l) => (
                <li key={l.kind} className="text-sm">
                  <p className="font-semibold">{WORKS[l.value]}</p>
                  {showNumbers && <p className={mutedCls}>{l.average} visits on average ({l.posts} posts). All others: {l.otherAverage} ({l.otherPosts} posts).</p>}
                </li>
              ))}
            </ul>
          )}
          <p className={mutedCls}>Published in the last 90 days. Counted are visits to your pages in the first seven days. Saves and likes stay inside the networks, and we cannot read them. A difference can also be chance.</p>
        </section>
        <section className={`${cardCls} space-y-3`}>
          <h2 className="font-display text-base font-bold">Your best posts</h2>
          {data.best.length === 0 ? <p className="text-sm">No visits through a post yet.</p> : (
            <ol className="space-y-3">
              {data.best.map((b) => (
                <li key={b.id} className="text-sm">
                  <p dir="auto" className="break-words font-medium">{b.line}</p>
                  <p className={mutedCls}><span>{b.platform}</span>{showNumbers && <>{' · '}<span>Visits: {b.visits}</span></>}</p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      {data.rewritten.length > 0 && (
        <section className={`${cardCls} space-y-3`}>
          <h2 className="font-display text-base font-bold">What AI changed</h2>
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {data.rewritten.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1 basis-64 text-sm">
                  <p className={mutedCls}>{v.platform}</p>
                  <p dir="auto" className="break-words text-slate-500 line-through dark:text-slate-400">{v.before.line}</p>
                  <p dir="auto" className="break-words font-medium"><ArrowRight className="inline h-3.5 w-3.5 rtl:rotate-180" /> {v.after.line}</p>
                  {v.after.imageId !== v.before.imageId && <p className={mutedCls}>AI added a picture of yours.</p>}
                </div>
                {v.undoneAt ? <span className={mutedCls}>Your version is back</span> : v.canUndo && mayWrite ? <button type="button" disabled={busy} onClick={() => void run(`/${v.id}/undo`, 'POST', {}, () => 'Your version is back.')} className={secondaryBtnCls}><Undo2 className="h-3.5 w-3.5" /> Bring mine back</button> : <span className={mutedCls}>Changed or approved since</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
