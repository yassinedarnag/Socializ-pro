import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ExternalLink, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { BrandWatchData } from '../../services/brandWatchService.ts';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';

interface BrandWatchProps {
  workspaceId: string;
  liveRefreshTick: number;
  mayManage: boolean;
  mayWrite: boolean;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onChanged: () => Promise<void>;
}
const MAX_PAGES = 5;
const when = (at: Date | string) => new Date(at).toLocaleString();

/** What AI knows from the own website today, and which posts still say something else. */
export function BrandWatch({ workspaceId, liveRefreshTick, mayManage, mayWrite, apiCall, notify, onChanged }: BrandWatchProps) {
  const [data, setData] = useState<BrandWatchData | null>(null);
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState('');
  const base = '/api/customer/brand-watch';
  const query = `?workspaceId=${encodeURIComponent(workspaceId)}`;
  const load = useCallback(async () => {
    try {
      setData(await apiCall(`${base}${query}`));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this page.');
    }
  }, [apiCall, query]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);
  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    try {
      await fn();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy('');
    }
  };
  const post = (path: string, body: object = {}) => apiCall(`${base}${path}`, { method: 'POST', body: JSON.stringify({ workspaceId, ...body }) });
  const add = (address: string) =>
    void run('add', async () => {
      setData(await post('/pages', { url: address }));
      setUrl('');
      notify('AI knows this page now.', 'success');
    });
  const check = () =>
    void run('check', async () => {
      const r = await post('/check');
      setData(r.data);
      notify(r.changed > 0 ? 'Your website changed, and AI knows it.' : r.failed > 0 ? 'Some pages could not be read. The reason is shown below.' : 'Nothing changed on your website.', r.changed > 0 ? 'success' : r.failed > 0 ? 'error' : 'info');
      if (r.changed > 0) await onChanged();
    });
  const fix = () => {
    const approved = data!.oldPrices.filter((p) => p.status === 'scheduled').length;
    if (approved > 0 && !window.confirm(`Put the new prices in? ${approved} approved posts have to be approved again.`)) return;
    void run('fix', async () => {
      const r = await post('/fix');
      setData(r.data);
      notify(r.left > 0 ? `Corrected: ${r.fixed}. Please correct ${r.left} yourself: the new price was not clear there.` : 'All posts show the new prices.', r.left > 0 ? 'info' : 'success');
      await onChanged();
    });
  };

  return (
    <section aria-label="Your website, always up to date" className={`${cardCls} space-y-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="font-display text-base font-semibold">Your website, always up to date</h2>
          <p className={mutedCls}>AI reads these pages every day. When a price or an offer changes there, AI uses it in new posts and in answers to messages. This knowledge belongs only to this business.</p>
        </div>
        {mayWrite && data && data.pages.length > 0 && <button type="button" disabled={busy !== ''} onClick={check} className={secondaryBtnCls}><RefreshCw className="h-3.5 w-3.5" /> {busy === 'check' ? 'Reading…' : 'Look now'}</button>}
      </div>
      {!data ? (
        <p role={error ? 'alert' : 'status'} className="text-sm">{error || 'Loading…'} {error && <button type="button" onClick={() => void load()} className="cursor-pointer underline">Try again</button>}</p>
      ) : (
        <>
          {data.oldPrices.length > 0 && (
            <div role="status" className="space-y-3 rounded-xl border border-orange-500/60 p-3.5">
              <p className="flex gap-2 text-sm font-semibold"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> <span>Posts with a price that your website no longer shows: {data.oldPrices.length}</span></p>
              <ul className="space-y-2">
                {data.oldPrices.slice(0, 5).map((p) => (
                  <li key={p.id} className="text-sm">
                    <span className={mutedCls}><span>{p.platform}</span>{' · '}<span>{p.status === 'scheduled' ? 'Approved' : 'Not approved yet'}</span>{' · '}<bdi className="font-semibold">{p.old.join(', ')}</bdi></span>
                    <span dir="auto" className="line-clamp-2 break-words">{p.caption}</span>
                  </li>
                ))}
              </ul>
              {mayWrite && <button type="button" disabled={busy !== ''} onClick={fix} className={primaryBtnCls}>{busy === 'fix' ? 'Correcting…' : 'Put the new prices in'}</button>}
            </div>
          )}
          {data.pages.length > 0 && (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {data.pages.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <a href={p.url} target="_blank" rel="noreferrer" dir="ltr" className="block truncate text-sm font-medium hover:underline">{p.url.replace(/^https?:\/\//, '')} <ExternalLink className="inline h-3 w-3" /></a>
                    <p className={mutedCls}>Read on {when(p.checkedAt)}</p>
                    {p.error && <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">{p.error}</p>}
                  </div>
                  {mayManage && <button type="button" disabled={busy !== ''} aria-label={`Stop reading ${p.url}`} onClick={() => { if (window.confirm('Stop reading this page? AI forgets its prices.')) void run('remove', async () => setData(await apiCall(`${base}/pages/${p.id}${query}`, { method: 'DELETE' }))); }} className="cursor-pointer p-2 text-slate-500 hover:text-rose-500"><Trash2 className="h-4 w-4" /></button>}
                </li>
              ))}
            </ul>
          )}
          {mayManage && data.pages.length < MAX_PAGES && (
            <div className="space-y-2">
              <form onSubmit={(e) => { e.preventDefault(); add(url.trim() || data.websiteUrl); }} className="flex flex-col gap-2 sm:flex-row">
                <input aria-label="Page to read every day" dir="ltr" inputMode="url" maxLength={500} value={url} onChange={(e) => setUrl(e.target.value)} placeholder={data.pages.length === 0 && data.websiteUrl ? data.websiteUrl : 'www.yourbusiness.com/prices'} className={inputCls} />
                <button type="submit" disabled={busy !== '' || (!url.trim() && (data.pages.length > 0 || !data.websiteUrl))} className={secondaryBtnCls}><Plus className="h-3.5 w-3.5" /> {busy === 'add' ? 'Reading…' : 'Read this page every day'}</button>
              </form>
              {data.ideas.length > 0 && (
                <p className={mutedCls}>
                  <span>Found on your website:</span>{' '}
                  {data.ideas.map((u) => <button key={u} type="button" dir="ltr" disabled={busy !== ''} onClick={() => add(u)} className="me-2 cursor-pointer break-all underline">{new URL(u).pathname}</button>)}
                </p>
              )}
            </div>
          )}
          {data.pages.length > 0 && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div className="min-w-0 space-y-2">
                <h3 className="text-sm font-semibold">What AI knows today</h3>
                {data.facts.length === 0 ? <p className={mutedCls}>No prices or offers on these pages. Add the page that shows them.</p> : <ul className="max-h-56 space-y-1.5 overflow-y-auto text-sm">{data.facts.map((f) => <li key={f} dir="auto" className="break-words">{f}</li>)}</ul>}
              </div>
              <div className="min-w-0 space-y-2">
                <h3 className="text-sm font-semibold">What changed</h3>
                {data.updates.length === 0 ? <p className={mutedCls}>Nothing has changed since AI reads these pages.</p> : (
                  <ul className="max-h-56 space-y-3 overflow-y-auto text-sm">
                    {data.updates.map((u) => (
                      <li key={u.id} className="space-y-0.5">
                        <span className={mutedCls}>{when(u.createdAt)}</span>
                        {u.changes.prices.map((c, i) => <p key={`p${i}`} dir="auto" className="break-words"><del>{c.from}</del> <strong>{c.to}</strong> <span className={mutedCls}>{c.text}</span></p>)}
                        {u.changes.added.slice(0, 3).map((line, i) => <p key={`a${i}`} className="break-words"><span className="font-semibold">New:</span> <bdi>{line}</bdi></p>)}
                        {u.changes.removed.slice(0, 3).map((line, i) => <p key={`r${i}`} className="break-words"><span className="font-semibold">Gone:</span> <bdi>{line}</bdi></p>)}
                        {u.offerAfter && <p className="break-words"><span className="font-semibold">Main offer changed to:</span> <bdi>{u.offerAfter}</bdi></p>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
