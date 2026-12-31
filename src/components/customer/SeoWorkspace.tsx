import React, { useCallback, useEffect, useState } from 'react';
import { Check, Circle, RefreshCw, Search, Sparkles, TriangleAlert } from 'lucide-react';
import { roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import type { Finding, Section } from '../../utils/businessIntelligence.ts';
import type { PageCheck } from '../../utils/landingPage.ts';
import { SITE_FIXES, SITE_PROBLEMS, type SearchMonth, type SiteCheck, type SiteProblem } from '../../utils/seo.ts';
import { Columns3d } from './Charts3d.tsx';
import { cardCls, format, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { SearchPreview } from './SearchPreview.tsx';
import { SuggestionList } from './SuggestionList.tsx';

interface PageRow {
  id: string;
  name: string;
  slug: string;
  isLive: boolean;
  hasChanges: boolean;
  inSearch: boolean | null;
  title: string;
  description: string;
  searchPhrase: string;
  searchVisits: number;
  checks: PageCheck[];
}
interface SeoData {
  businessName: string;
  websiteUrl: string;
  months: SearchMonth[];
  pages: PageRow[];
  check: (SiteCheck & { on: string; groups: Array<{ key: SiteProblem; pages: string[] }>; since: { on: string; solved: number; added: number } | null }) | null;
  suggestions: Finding[];
}
interface SeoWorkspaceProps {
  workspaceId: string;
  role: CustomerRole;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onOpenSection: (section: Section) => void;
}

const path = (url: string) => {
  const { pathname, hostname } = new URL(url);
  return pathname === '/' ? hostname : pathname;
};

export function SeoWorkspace({ workspaceId, role, liveRefreshTick, apiCall, notify, onOpenSection }: SeoWorkspaceProps) {
  const [data, setData] = useState<SeoData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState('');
  /** Null until the person types, so the stored address shows first. */
  const [url, setUrl] = useState<string | null>(null);
  const [explained, setExplained] = useState<{ text: string; source: string } | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await apiCall(`/api/customer/seo?workspaceId=${encodeURIComponent(workspaceId)}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this page.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);

  const send = (route: string, body: object = {}) => apiCall(`/api/customer/seo/${route}`, { method: 'POST', body: JSON.stringify({ workspaceId, ...body }) });
  const explain = async () => {
    setBusy(true);
    try {
      setExplained(await send('explain'));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const checkSite = async (e: React.FormEvent) => {
    e.preventDefault();
    setChecking(true);
    setCheckError('');
    try {
      const res = await send('site-check', { url: (url ?? data!.websiteUrl).trim() });
      notify(`${res.pages} ${res.pages === 1 ? 'page' : 'pages'} checked.`, 'success');
      setUrl(null);
      await load();
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : 'Could not check the website.');
    } finally {
      setChecking(false);
    }
  };

  const header = (
    <div>
      <h1 className="font-display text-2xl font-bold tracking-tight">Search Engines</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Help people find you on Google and other search engines, without paying for ads.</p>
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
          <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>Loading your search results…</div>
        )}
      </div>
    );
  }

  const { check } = data;
  const months = [...data.months].reverse();
  const mayWork = roleCan(role, 'content');
  return (
    <div className="space-y-5">
      {header}
      <section aria-label="Visits" className={`${cardCls} space-y-3`}>
        <h2 className="font-display text-base font-semibold">Visits to your landing pages from search engines</h2>
        {months[0].visits === null ? (
          <p className="text-sm text-slate-500">No visits recorded yet. They are counted once a landing page is online and somebody opens it.</p>
        ) : (
          <div className="space-y-3">
            {data.months.some((m) => (m.searchVisits ?? 0) > 0) && <div className="dark screen flex p-4 sm:p-5"><Columns3d title="Visits from search engines" unit="count" color="#9085e9" points={data.months.map((m, i) => ({ ym: m.ym, value: m.searchVisits, open: i === data.months.length - 1 }))} /></div>}
            <table className="w-full text-sm">
              <thead className={`text-left ${mutedCls}`}>
                <tr><th className="py-2 pr-4 font-medium">Month</th><th className="py-2 pr-4 font-medium text-right">From search</th><th className="py-2 pr-4 font-medium text-right">All visits</th><th className="py-2 font-medium text-right">Requests from search</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {months.map((m, i) => (
                  <tr key={m.ym}>
                    <td className="py-2 pr-4 whitespace-nowrap">{m.ym}{i === 0 && <span className={mutedCls}> so far</span>}</td>
                    {[m.searchVisits, m.visits, m.searchRequests].map((n, k) => <td key={k} className="py-2 pr-4 last:pr-0 text-right font-mono tabular-nums">{format(n, 'count')}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className={mutedCls}>Actual counts. Ads are not included. — means that nothing was recorded yet. Your position in Google and the words people searched are not known here.</p>
        {roleCan(role, 'results') && <button type="button" disabled={busy} onClick={() => void explain()} className={secondaryBtnCls}><Sparkles className="h-3.5 w-3.5" /> Explain this (2 AI credits)</button>}
        {explained && (
          <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-1">
            <p className="whitespace-pre-line text-sm">{explained.text}</p>
            <p className={mutedCls}>{explained.source === 'ai' ? 'Written by AI from your records.' : 'Built from your records. AI text is not available right now.'}</p>
          </div>
        )}
      </section>
      <SuggestionList workspaceId={workspaceId} suggestions={data.suggestions} canDecide={roleCan(role, 'results')} apiCall={apiCall} notify={notify} onChanged={load} onOpenSection={(s) => (s === 'seo' ? document.getElementById('site-check')?.scrollIntoView({ behavior: 'smooth' }) : onOpenSection(s))} />

      <section aria-label="Landing pages" className={`${cardCls} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-semibold">Your landing pages</h2>
          <button type="button" onClick={() => onOpenSection('pages')} className={secondaryBtnCls}>{mayWork ? 'Edit in Landing Pages' : 'Open Landing Pages'}</button>
        </div>
        {data.pages.length === 0 ? (
          <p className="text-sm text-slate-500">No landing pages yet. Make one, and choose there that people may find it through search.</p>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {data.pages.map((p) => {
              const open = p.checks.filter((c) => !c.ok);
              return (
                <li key={p.id} aria-label={p.name} className="grid grid-cols-1 lg:grid-cols-2 gap-4 py-4 first:pt-0 last:pb-0">
                  <div className="min-w-0 space-y-2">
                    <p className="text-sm font-medium">{p.name}</p>
                    <p className={mutedCls}>
                      {!p.isLive ? 'Not online' : p.inSearch === null ? 'Online. You have not decided yet if people may find it through search' : p.inSearch ? `Listed for search engines. ${p.searchVisits} ${p.searchVisits === 1 ? 'visit' : 'visits'} from search this month` : 'Online, but hidden from search engines'}
                      {p.hasChanges && '. Has changes that are not published yet'}
                    </p>
                    <SearchPreview title={p.title} description={p.description} slug={p.slug} />
                  </div>
                  {p.inSearch !== false && (
                    <ul className="space-y-1.5 text-sm">
                      {open.length === 0 && <li className="flex gap-2"><Check className="h-4 w-4 mt-0.5 shrink-0 text-emerald-500" /> All points are done</li>}
                      {open.map((c) => <li key={c.key} className="flex gap-2"><Circle aria-label="Open" className="h-4 w-4 mt-0.5 shrink-0 text-slate-400" /> {c.label}</li>)}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section id="site-check" aria-label="Your website" className={`${cardCls} scroll-mt-20 space-y-4`}>
        <h2 className="font-display text-base font-semibold">Check your own website</h2>
        {mayWork && (
          <form onSubmit={(e) => void checkSite(e)} className="flex flex-wrap gap-2">
            <input aria-label="Website address" required maxLength={300} placeholder="www.example.com" value={url ?? data.websiteUrl} disabled={checking} onChange={(e) => setUrl(e.target.value)} className={`${inputCls} flex-1 min-w-[12rem]`} />
            <button type="submit" disabled={checking} className={primaryBtnCls}><Search className="h-3.5 w-3.5" /> {checking ? 'Checking…' : check ? 'Check again' : 'Check website'}</button>
          </form>
        )}
        {checking && <p role="status" className={mutedCls}>We open your home page and up to 9 pages it links to. This can take up to a minute.</p>}
        {checkError && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{checkError}</p>}
        {!check ? (
          <p className={mutedCls}>We look at what search engines look at: titles, descriptions, broken links and more. Nothing on your website is changed.</p>
        ) : (
          <>
            <p className="text-sm">
              <strong className="break-all">{check.site}</strong>, checked on {check.on}: {check.pages.length} {check.pages.length === 1 ? 'page' : 'pages'}, {check.groups.length === 0 ? 'no problems found.' : `${check.groups.length} ${check.groups.length === 1 ? 'kind' : 'kinds'} of problems.`}
              {check.since && ` Since the check on ${check.since.on}: ${check.since.solved} solved, ${check.since.added} new.`}
            </p>
            {check.groups.length > 0 && (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {check.groups.map((g) => (
                  <li key={g.key} className="flex gap-3 py-3">
                    <TriangleAlert className="h-4 w-4 mt-0.5 shrink-0 text-amber-500" />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-medium">{SITE_FIXES[g.key]}</p>
                      <p className={mutedCls}>{SITE_PROBLEMS[g.key]}.</p>
                      {g.pages.length > 0 && <p className={`${mutedCls} break-all`}>{g.pages.map(path).join(', ')}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className={mutedCls}>Most important first. This is common advice, not a promise of a place in Google. Give this list to the person who looks after your website.</p>
          </>
        )}
      </section>
    </div>
  );
}
