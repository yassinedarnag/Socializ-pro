import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import type { Finding, Section } from '../../utils/businessIntelligence.ts';
import { MAX_COMPETITORS, MAX_PAGES, type PageChanges } from '../../utils/competitors.ts';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { SuggestionList } from './SuggestionList.tsx';

interface WatchedPage {
  id: string;
  url: string;
  checkedOn: string;
  error: string;
  title: string;
  description: string;
  headings: string[];
  offers: string[];
}
interface Competitor {
  id: string;
  name: string;
  since: string;
  comparison: { text: string; source: string; on: string } | null;
  /** Other pages of the website that may show prices. */
  ideas: string[];
  pages: WatchedPage[];
}
interface Change {
  id: string;
  competitor: string;
  url: string;
  on: string;
  after: string | null;
  changes: PageChanges;
}
interface CompetitorsWorkspaceProps {
  workspaceId: string;
  role: CustomerRole;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onOpenSection: (section: Section) => void;
}

const SHOWN = 5;
const shortUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

function Lines({ label, lines, tone }: { label: string; lines: string[]; tone: string }) {
  const [all, setAll] = useState(false);
  if (lines.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className={`text-xs font-semibold ${tone}`}>{label}</p>
      <ul className="space-y-1 text-sm">{(all ? lines : lines.slice(0, SHOWN)).map((l) => <li key={l} className="break-words">{l}</li>)}</ul>
      {lines.length > SHOWN && !all && <button type="button" onClick={() => setAll(true)} className="text-xs text-orange-600 dark:text-orange-400 cursor-pointer">Show {lines.length - SHOWN} more</button>}
    </div>
  );
}

export function CompetitorsWorkspace({ workspaceId, role, liveRefreshTick, apiCall, notify, onOpenSection }: CompetitorsWorkspaceProps) {
  const [data, setData] = useState<{ competitors: Competitor[]; changes: Change[]; suggestions: Finding[] } | null>(null);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  /** What is running now: 'add', or an action and the id of its competitor. */
  const [busy, setBusy] = useState('');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [pageUrl, setPageUrl] = useState<Record<string, string>>({});
  const mayWork = roleCan(role, 'content');

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await apiCall(`/api/customer/competitors?workspaceId=${encodeURIComponent(workspaceId)}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your competitors.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);

  const send = (path: string, method = 'POST', body: object = {}) => apiCall(`/api/customer/competitors${path}`, { method, body: JSON.stringify({ workspaceId, ...body }) });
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

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('add');
    setFormError('');
    try {
      await send('', 'POST', { name: name.trim(), url: url.trim() });
      notify(`We now watch ${name.trim()}.`, 'success');
      setName('');
      setUrl('');
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not add this competitor.');
    } finally {
      setBusy('');
    }
  };
  const addPage = (c: Competitor, address: string) =>
    void run(`page-${c.id}`, async () => {
      await send(`/${c.id}/pages`, 'POST', { url: address.trim() });
      setPageUrl((all) => ({ ...all, [c.id]: '' }));
      notify('Page added.', 'success');
      await load();
    });
  const check = (c: Competitor) =>
    void run(`check-${c.id}`, async () => {
      const r = await send(`/${c.id}/check`);
      const failed = r.failed > 0 ? ` ${r.failed} could not be read.` : '';
      notify(r.changed > 0 ? `${r.changed} ${r.changed === 1 ? 'page has' : 'pages have'} changed.${failed}` : r.same > 0 ? `Nothing important changed.${failed}` : 'We could not read these pages.', r.changed + r.same > 0 ? 'success' : 'error');
      await load();
    });
  const compare = (c: Competitor) =>
    void run(`compare-${c.id}`, async () => {
      await send(`/${c.id}/compare`);
      await load();
    });
  const remove = (c: Competitor) => {
    if (!window.confirm(`Stop watching ${c.name}? Everything saved about its pages is deleted.`)) return;
    void run(`remove-${c.id}`, async () => {
      await send(`/${c.id}`, 'DELETE');
      notify('Removed.', 'success');
      await load();
    });
  };
  const removePage = (p: WatchedPage) => {
    if (!window.confirm(`Stop watching ${shortUrl(p.url)}? Its saved changes are deleted.`)) return;
    void run('remove-page', async () => {
      await send(`/pages/${p.id}`, 'DELETE');
      await load();
    });
  };

  const header = (
    <div>
      <h1 className="font-display text-2xl font-bold tracking-tight">Competitors</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">See what other businesses say on their websites, and notice when prices or offers change.</p>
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
          <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>Loading your competitors…</div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {header}
      {mayWork && data.competitors.length < MAX_COMPETITORS && (
        <form onSubmit={(e) => void add(e)} aria-label="Add a competitor" className={`${cardCls} space-y-3`}>
          <div className="flex flex-wrap gap-2">
            <input aria-label="Name" required maxLength={80} placeholder="Name" value={name} disabled={busy === 'add'} onChange={(e) => setName(e.target.value)} className={`${inputCls} flex-1 min-w-[10rem]`} />
            <input aria-label="Website address" required maxLength={300} placeholder="www.example.com/prices" value={url} disabled={busy === 'add'} onChange={(e) => setUrl(e.target.value)} className={`${inputCls} flex-[2] min-w-[12rem]`} />
            <button type="submit" disabled={busy !== ''} className={primaryBtnCls}><Plus className="h-3.5 w-3.5" /> {busy === 'add' ? 'Reading the page…' : 'Watch competitor'}</button>
          </div>
          {formError && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{formError}</p>}
          <p className={mutedCls}>We read public pages only, once a week, and only where the website allows automatic visits. Sales, visitors and ad budgets of others are not known, so we never show them.</p>
        </form>
      )}
      <SuggestionList workspaceId={workspaceId} suggestions={data.suggestions} canDecide={roleCan(role, 'results')} apiCall={apiCall} notify={notify} onChanged={load} onOpenSection={(s) => (s === 'competitors' ? document.getElementById('competitor-changes')?.scrollIntoView({ behavior: 'smooth' }) : onOpenSection(s))} />

      {data.competitors.length === 0 ? (
        <div className={`${cardCls} text-center text-sm text-slate-500`}>No competitors yet.{mayWork && ' Add one above. A page with prices or offers tells you the most.'}</div>
      ) : (
        <section id="competitor-changes" aria-label="What changed" className={`${cardCls} scroll-mt-20 space-y-3`}>
          <h2 className="font-display text-base font-semibold">What changed</h2>
          {data.changes.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing yet. Changes appear here after the next visit to the pages.</p>
          ) : (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {data.changes.map((c) => (
                <li key={c.id} className="py-4 first:pt-0 last:pb-0 space-y-2">
                  <p className="text-sm font-medium">{c.competitor} <span className={`${mutedCls} font-normal`}><span className="break-all">{shortUrl(c.url)}</span> · {c.after && c.after !== c.on ? `between ${c.after} and ${c.on}` : c.on}</span></p>
                  {c.changes.prices.map((p) => (
                    <p key={p.text} className="text-sm break-words"><span className="font-semibold">Price: <s className="font-normal text-slate-500">{p.from}</s> {p.to}</span> <span className={mutedCls}>{p.text}</span></p>
                  ))}
                  <Lines label="New" lines={c.changes.added} tone="text-emerald-600 dark:text-emerald-400" />
                  <Lines label="Gone" lines={c.changes.removed} tone="text-slate-500" />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {data.competitors.map((c) => (
        <section key={c.id} aria-label={c.name} className={`${cardCls} space-y-4`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold break-words">{c.name}</h2>
              <p className={mutedCls}>Watched since {c.since}</p>
            </div>
            {mayWork && (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" disabled={busy !== ''} onClick={() => check(c)} className={secondaryBtnCls}><RefreshCw className="h-3.5 w-3.5" /> {busy === `check-${c.id}` ? 'Checking…' : 'Check now'}</button>
                <button type="button" disabled={busy !== ''} onClick={() => compare(c)} className={secondaryBtnCls}><Sparkles className="h-3.5 w-3.5" /> {busy === `compare-${c.id}` ? 'Comparing…' : 'Compare with us (3 AI credits)'}</button>
                <button type="button" disabled={busy !== ''} aria-label={`Remove ${c.name}`} onClick={() => remove(c)} className="p-1.5 text-slate-400 hover:text-rose-500 cursor-pointer"><Trash2 className="h-4 w-4" /></button>
              </div>
            )}
          </div>
          {c.comparison && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
              <p className="whitespace-pre-line break-words text-sm">{c.comparison.text}</p>
              <p className={mutedCls}>{c.comparison.source === 'ai' ? 'An opinion written by AI from the text of their pages' : 'Built from the text of their pages. AI text was not available'}, {c.comparison.on}.</p>
            </div>
          )}
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {c.pages.map((p) => (
              <li key={p.id} className="py-3 first:pt-0 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <a href={p.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 min-w-0 text-sm font-medium break-all hover:underline">{shortUrl(p.url)} <ExternalLink className="h-3.5 w-3.5 shrink-0" /></a>
                  {mayWork && c.pages.length > 1 && <button type="button" disabled={busy !== ''} aria-label={`Remove the page ${shortUrl(p.url)}`} onClick={() => removePage(p)} className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>}
                </div>
                {p.error && <p role="alert" className="text-sm text-amber-700 dark:text-amber-400">The last visit did not work: {p.error} What you see is from {p.checkedOn}.</p>}
                <p className="text-sm break-words">{p.headings[0] || p.title || 'No heading'}</p>
                {p.description && <p className={`${mutedCls} break-words`}>{p.description}</p>}
                {p.offers.length > 0 ? (
                  <div className="space-y-1">
                    <p className={mutedCls}>Prices and offers we found</p>
                    <ul className="list-disc ps-5 text-sm space-y-0.5">{p.offers.map((o) => <li key={o} className="break-words">{o}</li>)}</ul>
                  </div>
                ) : (
                  <p className={mutedCls}>No prices or offers found on this page.</p>
                )}
                {!p.error && <p className={mutedCls}>Last read on {p.checkedOn}</p>}
              </li>
            ))}
          </ul>
          {mayWork && c.pages.length < MAX_PAGES && (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
              <form onSubmit={(e) => { e.preventDefault(); addPage(c, pageUrl[c.id] ?? ''); }} className="flex flex-wrap gap-2">
                <input aria-label={`Another page of ${c.name}`} required maxLength={300} placeholder="Another page of this website" value={pageUrl[c.id] ?? ''} disabled={busy !== ''} onChange={(e) => setPageUrl({ ...pageUrl, [c.id]: e.target.value })} className={`${inputCls} flex-1 min-w-[12rem]`} />
                <button type="submit" disabled={busy !== ''} className={secondaryBtnCls}>{busy === `page-${c.id}` ? 'Reading the page…' : 'Add page'}</button>
              </form>
              {c.ideas.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className={mutedCls}>May show prices:</span>
                  {c.ideas.map((u) => <button key={u} type="button" disabled={busy !== ''} onClick={() => addPage(c, u)} className={`${secondaryBtnCls} max-w-full !whitespace-normal break-all`}><Plus className="h-3.5 w-3.5 shrink-0" /> {new URL(u).pathname}</button>)}
                </div>
              )}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
