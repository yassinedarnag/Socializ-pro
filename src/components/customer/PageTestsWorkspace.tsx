import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ExternalLink, FlaskConical, Play, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import type { Finding, Section } from '../../utils/businessIntelligence.ts';
import { changedParts, LIFTS, MAX_TEST_DAYS, MIN_TEST_DAYS, testIdeas, type Counts, type Lift, type TestPlan, type TestResult, type Version } from '../../utils/experiments.ts';
import { MAX_BENEFITS, type PageContent } from '../../utils/landingPage.ts';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { PicturePicker } from './PicturePicker.tsx';
import { SuggestionList } from './SuggestionList.tsx';

interface Test {
  id: string;
  pageId: string;
  pageName: string;
  slug: string;
  idea: string;
  status: 'draft' | 'running' | 'finished' | 'stopped';
  version: number;
  control: PageContent;
  variant: PageContent;
  lift: Lift;
  visitsNeeded: number | null;
  startedAt: string | null;
  endedAt: string | null;
  result: TestResult | null;
  appliedAt: string | null;
  changes: string[];
  pageChanged: boolean;
  hasUnpublishedDraft: boolean;
  counts: { a: Counts; b: Counts } | null;
}
interface TestPage {
  id: string;
  name: string;
  live: PageContent;
  plan: TestPlan;
}
interface PageTestsWorkspaceProps {
  workspaceId: string;
  role: CustomerRole;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onOpenSection: (section: Section) => void;
}

const DAY = 86_400_000;
const date = (iso: string) => new Date(iso).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
const share = (c: Counts) => (c.visits > 0 ? `${((c.requests / c.visits) * 100).toFixed(1)}%` : '—');
const days = (n: number | null) => (n === null ? 'no visits yet, so we cannot estimate the time' : n > MAX_TEST_DAYS ? `more than ${MAX_TEST_DAYS} days at the pace of the last 30 days` : `about ${n} days at the pace of the last 30 days`);

function CountTable({ counts }: { counts: { a: Counts; b: Counts } }) {
  return (
    <table className="w-full text-sm text-left">
      <thead className={mutedCls}>
        <tr><th className="py-1 font-medium">Actual counts</th><th className="font-medium text-right">Visits</th><th className="font-medium text-right">Requests</th><th className="font-medium text-right">Share</th></tr>
      </thead>
      <tbody className="tabular-nums">
        {([['Version A (your page)', counts.a], ['Version B', counts.b]] as const).map(([label, c]) => (
          <tr key={label} className="border-t border-slate-200 dark:border-slate-800"><td className="py-2">{label}</td><td className="text-right">{c.visits}</td><td className="text-right">{c.requests}</td><td className="text-right">{share(c)}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

const HEADLINES: Record<TestResult['outcome'], string> = {
  b: 'Version B brought more requests',
  a: 'Your page (version A) brought more requests',
  unclear: 'No clear difference',
  uneven: 'No result: the visitors were not split evenly',
  too_few: `No result: too few visits in ${MAX_TEST_DAYS} days`,
};
function explain(result: TestResult): string {
  const range = result.range?.map((n) => `${n > 0 ? '+' : ''}${n.toFixed(1)}`);
  switch (result.outcome) {
    case 'a':
    case 'b':
      return `Compared with version A, version B brings between ${range![0]} and ${range![1]} requests per 100 visits (estimate, 95% range). When two versions are equally good, a test names a winner by luck about 5 times in 100.`;
    case 'unclear':
      return `The difference is small enough to be luck.${range ? ` Version B could bring between ${range[0]} and ${range[1]} requests per 100 visits compared with version A (estimate).` : ''} Keep the version you like, and test a bigger change next time.`;
    case 'uneven':
      return 'Each version should get about half of the visits. Here one got clearly more, so the numbers cannot be compared. If this happens again, tell support.';
    default:
      return 'Share the page in more posts and emails before the next test, or look for a bigger improvement, which needs fewer visits.';
  }
}

function Preview({ workspaceId, content, title, apiCall }: { workspaceId: string; content: PageContent; title: string; apiCall: PageTestsWorkspaceProps['apiCall'] }) {
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiCall('/api/customer/pages/preview', { method: 'POST', body: JSON.stringify({ workspaceId, content }) });
        if (active) setHtml(res.html);
        if (active) setError('');
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Could not load the preview.');
      }
    }, 400);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [apiCall, content, workspaceId]);
  return (
    <>
      {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
      {html ? <iframe title={title} sandbox="" srcDoc={html} className="h-[560px] w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white" /> : !error && <p role="status" className={mutedCls}>Loading the preview…</p>}
    </>
  );
}

interface EditorProps extends Omit<PageTestsWorkspaceProps, 'liveRefreshTick' | 'onOpenSection'> {
  test: Test;
  page: TestPage;
  onClose: () => void;
  onChanged: () => Promise<void>;
}
/** Writes version B next to version A. Only the parts that decide whether a visitor sends the form. */
function VersionEditor({ workspaceId, role, test, page, apiCall, notify, onClose, onChanged }: EditorProps) {
  const [content, setContent] = useState<PageContent>(test.variant);
  const [benefitsText, setBenefitsText] = useState(test.variant.benefits.join('\n'));
  const [idea, setIdea] = useState(test.idea);
  const [lift, setLift] = useState<Lift>(test.lift);
  const [version, setVersion] = useState(test.version);
  const [dirty, setDirty] = useState(test.pageChanged);
  const [shown, setShown] = useState<Version>('b');
  const [busy, setBusy] = useState(false);
  const mayWrite = roleCan(role, 'content');
  const changes = changedParts(page.live, content);
  const set = (patch: Partial<PageContent>) => {
    setContent((cur) => ({ ...cur, ...patch }));
    setDirty(true);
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
  const send = (path: string, method: string, body: object) => apiCall(`/api/customer/experiments/${test.id}${path}`, { method, body: JSON.stringify({ workspaceId, ...body }) });
  const save = async (): Promise<number> => {
    const res = await send('', 'PUT', { version, content, lift, idea });
    setVersion(res.version);
    setDirty(false);
    return res.version;
  };
  const start = () => {
    if (!window.confirm(`Start the test? Half of the visitors of "${page.name}" will see version B.`)) return;
    void run(async () => {
      const current = dirty ? await save() : version;
      await send('/start', 'POST', { version: current });
      notify('The test is running.', 'success');
      onClose();
      await onChanged();
    });
  };
  const suggest = (part: 'headline' | 'subheadline' | 'ctaLabel') =>
    void run(async () => {
      const { text } = await send('/suggest', 'POST', { part });
      if (text) set({ [part]: text });
      notify(text ? 'AI wrote a suggestion. Check that every word is true.' : 'AI text is not available right now. The ideas on this page can help you write your own.', 'info');
    });
  const close = () => {
    if (dirty && !test.pageChanged && !window.confirm('Leave without saving?')) return;
    onClose();
  };
  const field = (label: string, key: 'headline' | 'subheadline' | 'details' | 'quote' | 'quoteName' | 'ctaLabel' | 'imageAlt', max: number, rows = 1) => (
    <div className="space-y-1">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <label htmlFor={`b-${key}`} className={mutedCls}>{label}</label>
        {(key === 'headline' || key === 'subheadline' || key === 'ctaLabel') && mayWrite && (
          <button type="button" disabled={busy} aria-label={`Suggest: ${label}`} onClick={() => suggest(key)} className="inline-flex items-center gap-1 text-xs text-orange-600 dark:text-orange-400 disabled:opacity-50 cursor-pointer"><Sparkles className="h-3 w-3" /> Suggest (1 AI credit)</button>
        )}
      </div>
      <textarea id={`b-${key}`} rows={rows} maxLength={max} value={content[key] ?? ''} onChange={(e) => set({ [key]: rows > 2 ? e.target.value : e.target.value.replace(/\n/g, ' ') })} className={inputCls} />
    </div>
  );
  const tick = (label: string, key: 'askPhone' | 'askMessage' | 'showReviews') => (
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={content[key] === true} onChange={(e) => set({ [key]: e.target.checked })} /> {label}</label>
  );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={close} className={secondaryBtnCls}><ArrowLeft className="h-3.5 w-3.5" /> All tests</button>
        <div className="flex flex-wrap items-center gap-2">
          {mayWrite && <button type="button" disabled={busy || !dirty} onClick={() => void run(async () => { await save(); notify('Saved. Visitors do not see it yet.', 'success'); await onChanged(); })} className={secondaryBtnCls}>{dirty ? 'Save' : 'Saved'}</button>}
          {roleCan(role, 'approve') ? <button type="button" disabled={busy || changes.length === 0} onClick={start} className={primaryBtnCls}><Play className="h-3.5 w-3.5" /> Start the test</button> : <span className={mutedCls}>A manager can start it.</span>}
        </div>
      </div>
      {test.pageChanged && <p role="status" className={`${cardCls} text-sm`}>Your page was published again after you wrote version B. Check version B and save it.</p>}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        <fieldset disabled={!mayWrite} className={`${cardCls} min-w-0 space-y-4`}>
          <h2 className="font-display text-base font-semibold">Version B of "{page.name}"</h2>
          <label className={`block ${mutedCls}`}>Why could it work better? (only you see this)<input maxLength={300} value={idea} placeholder="For example: people want to know the result first" onChange={(e) => { setIdea(e.target.value); setDirty(true); }} className={`${inputCls} mt-1`} /></label>
          {field('Headline', 'headline', 120, 2)}
          {field('Text under the headline', 'subheadline', 240, 2)}
          <label className={`block ${mutedCls}`}>Benefits, one per line (up to {MAX_BENEFITS})<textarea rows={4} value={benefitsText} onChange={(e) => { setBenefitsText(e.target.value); set({ benefits: e.target.value.split('\n').map((l) => l.trim()).filter(Boolean) }); }} className={`${inputCls} mt-1`} /></label>
          <PicturePicker workspaceId={workspaceId} label="Picture" value={content.imageId ?? null} apiCall={apiCall} onChange={(p) => set({ imageId: p?.id, imageAlt: p?.alt })} />
          {content.imageId && field('What does the picture show?', 'imageAlt', 200)}
          {field('More details', 'details', 2000, 4)}
          {field('Words from a real customer', 'quote', 400, 2)}
          {field('Name of that customer', 'quoteName', 80)}
          {field('Button text', 'ctaLabel', 40)}
          <div className="flex flex-wrap gap-4">{tick('Ask for a phone number', 'askPhone')}{tick('Allow a message', 'askMessage')}{tick('Show my reviews', 'showReviews')}</div>
        </fieldset>
        <div className="space-y-5 min-w-0">
          <section aria-label="Plan" className={`${cardCls} space-y-3`}>
            <h2 className="font-display text-base font-semibold">Before you start</h2>
            <p className="text-sm">{changes.length === 0 ? 'Both versions are still the same. Change one thing in version B.' : `Changed: ${changes.join(', ')}.`}</p>
            {changes.length > 1 && <p className={mutedCls}>With several changes, the test shows which version works better, but not which change did it.</p>}
            <label className={`block ${mutedCls}`}>
              Smallest improvement you want to find
              <select disabled={!mayWrite} value={lift} onChange={(e) => { setLift(Number(e.target.value) as Lift); setDirty(true); }} className={`${inputCls} mt-1`}>
                {LIFTS.map((l) => <option key={l} value={l}>{l === 100 ? 'Twice as many requests' : `${l}% more requests`}: {(page.plan.perVersion[l] * 2).toLocaleString('en-US')} visits</option>)}
              </select>
            </label>
            <p className="text-sm">Estimated time: {days(page.plan.days[lift])}.</p>
            <p className={mutedCls}>
              {page.plan.source === 'history' ? `Based on this page's last 90 days: ${(page.plan.baseRate * 100).toFixed(1)}% of visits sent the form.` : 'This page has too few visits to know its usual results, so we assume that 5 of 100 visits send the form.'} Small improvements need many more visits. A test takes at least {MIN_TEST_DAYS} days and ends after {MAX_TEST_DAYS}. Then it can still turn out that there is no clear difference.
            </p>
          </section>
          <section className={`${cardCls} space-y-2`}>
            <h2 className="font-display text-base font-semibold">Ideas for this page</h2>
            <ul className="list-disc pl-5 text-sm space-y-1">{testIdeas(page.live).map((i) => <li key={i}>{i}</li>)}</ul>
            <p className={mutedCls}>Keep promises and prices true in both versions.</p>
          </section>
          <section className={`${cardCls} space-y-3`}>
            <div className="flex gap-2">
              {(['a', 'b'] as const).map((v) => <button key={v} type="button" aria-pressed={shown === v} onClick={() => setShown(v)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${shown === v ? 'bg-orange-500 text-white' : 'border border-slate-200 dark:border-slate-800'}`}>Version {v.toUpperCase()}</button>)}
            </div>
            <Preview workspaceId={workspaceId} content={shown === 'a' ? page.live : content} title={`Preview of version ${shown.toUpperCase()}`} apiCall={apiCall} />
          </section>
        </div>
      </div>
    </div>
  );
}

export function PageTestsWorkspace(props: PageTestsWorkspaceProps) {
  const { workspaceId, role, liveRefreshTick, apiCall, notify, onOpenSection } = props;
  const [data, setData] = useState<{ tests: Test[]; pages: TestPage[]; suggestions: Finding[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pageId, setPageId] = useState('');
  const [openId, setOpenId] = useState('');
  const mayWrite = roleCan(role, 'content');
  const mayApprove = roleCan(role, 'approve');

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await apiCall(`/api/customer/experiments?workspaceId=${encodeURIComponent(workspaceId)}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your tests.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const send = (path: string, method: string, body: object = {}) => apiCall(`/api/customer/experiments${path}`, { method, body: JSON.stringify({ workspaceId, ...body }) });
  const act = (question: string, path: string, method: string, message: string, body: object = {}) => {
    if (!window.confirm(question)) return;
    void run(async () => {
      await send(path, method, body);
      notify(message, 'success');
    });
  };

  const open = data?.tests.find((t) => t.id === openId && t.status === 'draft');
  const openPage = open && data?.pages.find((p) => p.id === open.pageId);
  if (open && openPage) return <VersionEditor key={open.id} {...props} test={open} page={openPage} onClose={() => setOpenId('')} onChanged={load} />;

  const header = (
    <div>
      <h1 className="font-display text-2xl font-bold tracking-tight">Page Tests</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Show two versions of a landing page at the same time, and see which one brings more requests.</p>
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
          <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>Loading your tests…</div>
        )}
      </div>
    );
  }
  const free = data.pages.filter((p) => !data.tests.some((t) => t.pageId === p.id && (t.status === 'draft' || t.status === 'running')));
  const chosen = free.find((p) => p.id === pageId) ?? free[0];
  const create = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const { id } = await send('', 'POST', { pageId: chosen.id });
      setOpenId(id);
    });
  };
  const status = (t: Test) =>
    t.status === 'draft' ? 'Not started' : t.status === 'running' ? `Running since ${date(t.startedAt!)}` : t.status === 'stopped' ? `Stopped on ${date(t.endedAt!)}, without a result` : `${date(t.startedAt!)} to ${date(t.endedAt!)}`;

  return (
    <div className="space-y-5">
      {header}
      {data.pages.length === 0 ? (
        <div className={`${cardCls} text-center text-sm text-slate-500 space-y-3`}>
          <p>A test needs a landing page that is online.</p>
          <button type="button" onClick={() => onOpenSection('pages')} className={secondaryBtnCls}>Open Landing Pages</button>
        </div>
      ) : (
        mayWrite && free.length > 0 && (
          <form onSubmit={create} aria-label="New test" className={`${cardCls} space-y-2`}>
            <div className="flex flex-wrap items-end gap-2">
              <label className={`flex-1 min-w-[12rem] ${mutedCls}`}>
                Which page do you want to improve?
                <select value={chosen.id} onChange={(e) => setPageId(e.target.value)} className={`${inputCls} mt-1`}>{free.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              </label>
              <button type="submit" disabled={busy} className={primaryBtnCls}><FlaskConical className="h-3.5 w-3.5" /> Write version B</button>
            </div>
            <p className={mutedCls}>To find 50% more requests, this page needs {(chosen.plan.perVersion[50] * 2).toLocaleString('en-US')} visits: {days(chosen.plan.days[50])} (estimate).</p>
          </form>
        )
      )}
      <SuggestionList workspaceId={workspaceId} suggestions={data.suggestions} canDecide={roleCan(role, 'results')} apiCall={apiCall} notify={notify} onChanged={load} onOpenSection={onOpenSection} />
      {data.pages.length > 0 && data.tests.length === 0 && <div className={`${cardCls} text-center text-sm text-slate-500`}>No tests yet.</div>}
      {data.tests.map((t) => {
        const least = t.counts ? Math.min(t.counts.a.visits, t.counts.b.visits) : 0;
        const daysRun = t.startedAt ? Math.floor((Date.now() - new Date(t.startedAt).getTime()) / DAY) : 0;
        const done = t.visitsNeeded ? Math.min(100, Math.floor((least / t.visitsNeeded) * 100)) : 0;
        return (
          <section key={t.id} aria-label={`Test of ${t.pageName}`} className={`${cardCls} space-y-4`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold break-words">{t.pageName}</h2>
                <p className={mutedCls}>{status(t)}{t.changes.length > 0 && `. Changed: ${t.changes.join(', ')}`}</p>
                {t.idea && <p className="mt-1 text-sm break-words">Idea: {t.idea}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {t.status === 'draft' && (t.pageChanged && !data.pages.some((p) => p.id === t.pageId) ? <span className={mutedCls}>The page is offline.</span> : <button type="button" onClick={() => setOpenId(t.id)} className={secondaryBtnCls}>{mayWrite ? 'Edit version B' : 'View version B'}</button>)}
                {t.status === 'running' && (['a', 'b'] as const).map((v) => <a key={v} href={`/p/${t.slug}?nocount=1&version=${v}`} target="_blank" rel="noreferrer" className={secondaryBtnCls}><ExternalLink className="h-3.5 w-3.5" /> Version {v.toUpperCase()}</a>)}
                {t.status === 'running' && mayApprove && <button type="button" disabled={busy} onClick={() => act('Stop the test now? There will be no result, and all visitors see version A again.', `/${t.id}/stop`, 'POST', 'The test is stopped.')} className={secondaryBtnCls}>Stop</button>}
                {t.status !== 'running' && (t.status === 'draft' ? mayWrite : mayApprove) && <button type="button" disabled={busy} aria-label={`Delete the test of ${t.pageName}`} onClick={() => act('Delete this test and version B? Visits and leads stay.', `/${t.id}`, 'DELETE', 'Test deleted.')} className="p-1.5 text-slate-400 hover:text-rose-500 cursor-pointer"><Trash2 className="h-4 w-4" /></button>}
              </div>
            </div>
            {t.result && (
              <div className={`rounded-lg p-4 space-y-1 ${t.result.outcome === 'b' ? 'bg-emerald-50 dark:bg-emerald-950/40' : 'bg-slate-50 dark:bg-slate-800/60'}`}>
                <h3 className="font-semibold text-sm">{HEADLINES[t.result.outcome]}</h3>
                <p className="text-sm">{explain(t.result)}</p>
              </div>
            )}
            {t.status === 'running' && (
              <div className="space-y-1">
                <div role="progressbar" aria-label="Visits collected" aria-valuenow={done} aria-valuemin={0} aria-valuemax={100} className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"><div className="h-full bg-orange-500" style={{ width: `${done}%` }} /></div>
                <p className="text-sm">{least.toLocaleString('en-US')} of {t.visitsNeeded!.toLocaleString('en-US')} visits per version. Day {daysRun + 1}, at least {MIN_TEST_DAYS}.</p>
                <p className={mutedCls}>The result comes when both are reached. Until then the numbers below go up and down by luck, so please do not choose a winner yet.</p>
              </div>
            )}
            {t.counts && <CountTable counts={t.counts} />}
            {t.status === 'finished' && (t.appliedAt ? (
              <p className="text-sm">Version B has been your page since {date(t.appliedAt)}.</p>
            ) : t.pageChanged ? (
              <p className={mutedCls}>The page was changed or taken offline after this test, so version B can no longer be used directly.</p>
            ) : t.result?.outcome === 'b' || t.result?.outcome === 'unclear' ? (
              mayApprove ? (
                <button type="button" disabled={busy} onClick={() => act(t.hasUnpublishedDraft ? 'Use version B for everyone? This page also has changes that are not published. They will be replaced.' : 'Use version B for everyone?', `/${t.id}/apply`, 'POST', 'Version B is now your page.', { replaceDraft: t.hasUnpublishedDraft })} className={t.result.outcome === 'b' ? primaryBtnCls : secondaryBtnCls}>Use version B for everyone</button>
              ) : (
                <p className={mutedCls}>A manager can make version B the page.</p>
              )
            ) : (
              <p className={mutedCls}>All visitors see version A.</p>
            ))}
          </section>
        );
      })}
      {data.tests.length > 0 && <p className={mutedCls}>The same visitor normally sees the same version, without cookies. Someone who changes device or network can see both. A visit is one page view, not one person.</p>}
    </div>
  );
}
