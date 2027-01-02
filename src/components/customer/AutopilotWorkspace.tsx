import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, CalendarDays, Clapperboard, ExternalLink, Image as ImageIcon, Layers, RefreshCw, Repeat, Sparkles, Trash2, X } from 'lucide-react';
import { roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import { dateLocale } from '../../i18n/index.ts';
import { dailyCredits, MAX_DAILY_IDEAS, MAX_RULES, packCredits, type ContentPack, type IdeaSource } from '../../utils/autopilot.ts';
import type { BestTimes } from '../../utils/bestTimes.ts';
import type { Section } from '../../utils/businessIntelligence.ts';
import { MAX_FEEDS, MAX_KEYWORDS } from '../../utils/feeds.ts';
import { CONTENT_LANGUAGES } from '../../utils/languages.ts';
import { NETWORKS } from '../../utils/postPreview.ts';
import type { PostQuality } from '../../utils/postQuality.ts';
import { scheduleText } from '../../utils/postTime.ts';
import type { StudioStart } from './CreativeStudioWorkspace.tsx';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { LearningPanel } from './LearningPanel.tsx';
import { MonthPlan } from './MonthPlan.tsx';
import { QualityDetails } from './QualityChip.tsx';

interface Settings {
  timeZone: string;
  keywords: string[];
  feeds: string[];
  platforms: string[];
  dailyIdeas: number;
  toCalendar: boolean;
  autoCheck: boolean;
  passMark: number;
  rules: string[];
  requiredText: string;
  autoRecycle: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastNote: string;
}
interface Idea {
  id: string;
  title: string;
  why: string;
  platform: string;
  caption: string;
  hashtags: string;
  quality: PostQuality | null;
  sources: IdeaSource[];
  status: 'new' | 'used';
}
interface Pack {
  id: string;
  prompt: string;
  sourceUrl: string;
  sourceTitle: string;
  status: 'working' | 'ready' | 'failed';
  error: string;
  result: ContentPack | null;
  createdAt: string;
}
interface Data {
  settings: Settings;
  working: boolean;
  ideas: Idea[];
  trends: Array<IdeaSource & { id: string }>;
  packs: Pack[];
  times: BestTimes;
  evergreen: Array<{ id: string; platform: string; caption: string; publishedOn: string; visits: number; requests: number; dated: boolean }>;
}
interface Move {
  id: string;
  platform: string;
  caption: string;
  from: string;
  to: string;
}
interface AutopilotWorkspaceProps {
  workspaceId: string;
  role: CustomerRole;
  language: string;
  networks: string[];
  creditsLeft: number;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => Promise<void>;
  onOpenSection: (section: Section) => void;
  onOpenStudio: (start: StudioStart) => void;
}

const PARTS = [
  { id: 'ideas', label: 'Ideas for today' },
  { id: 'pack', label: 'One idea, everything' },
  { id: 'month', label: '30 days at once' },
  { id: 'works', label: 'What works' },
  { id: 'times', label: 'Times & repeats' },
  { id: 'settings', label: 'Settings' },
] as const;
type Part = (typeof PARTS)[number]['id'];
const KIND = { news: 'In the news', feed: 'Your news feed', competitor: 'Change at a competitor' } as const;
const weekdayName = (weekday: number) => new Date(Date.UTC(2027, 0, 3 + weekday)).toLocaleDateString(dateLocale(), { weekday: 'long', timeZone: 'UTC' });
const clock = (hour: number) => `${String(hour).padStart(2, '0')}:00`;
const listOf = (text: string) => text.split(/[,\n،]/).map((x) => x.trim()).filter(Boolean);
const chipCls = (on: boolean) => `min-h-10 cursor-pointer rounded-xl px-3.5 text-[13px] font-semibold ${on ? 'seg-on ring-2 ring-orange-600' : 'btn-quiet'}`;

function Networks({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div role="group" aria-label="Networks" className="flex flex-wrap gap-2">
      {NETWORKS.map((n) => <button key={n} type="button" aria-pressed={value.includes(n)} onClick={() => onChange(value.includes(n) ? value.filter((x) => x !== n) : [...value, n])} className={chipCls(value.includes(n))}>{n}</button>)}
    </div>
  );
}
function Switch({ checked, onChange, title, children }: { checked: boolean; onChange: (v: boolean) => void; title: string; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-orange-600" />
      <span><span className="block font-semibold">{title}</span><span className={mutedCls}>{children}</span></span>
    </label>
  );
}

export function AutopilotWorkspace({ workspaceId, role, language, networks, creditsLeft, liveRefreshTick, apiCall, notify, onRefresh, onOpenSection, onOpenStudio }: AutopilotWorkspaceProps) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [part, setPart] = useState<Part>('ideas');
  const [busy, setBusy] = useState('');
  const mayWrite = roleCan(role, 'content');
  const usable = networks.filter((n) => (NETWORKS as readonly string[]).includes(n));

  const load = useCallback(async () => {
    try {
      setData(await apiCall(`/api/customer/autopilot?workspaceId=${encodeURIComponent(workspaceId)}`));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this page.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);
  const working = Boolean(data?.working || data?.packs.some((p) => p.status === 'working'));
  useEffect(() => {
    if (!working) return;
    const timer = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(timer);
  }, [working, load]);

  const send = (path: string, method = 'POST', body: object = {}) => apiCall(`/api/customer/autopilot${path}`, { method, body: JSON.stringify({ workspaceId, ...body }) });
  const get = (path: string) => apiCall(`/api/customer/autopilot${path}?workspaceId=${encodeURIComponent(workspaceId)}`);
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

  const header = (
    <div>
      <h1 className="font-display text-2xl font-bold tracking-tight">AI Autopilot</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">AI looks for ideas, writes, checks its own work and plans. You decide what goes out.</p>
    </div>
  );
  if (!data) {
    return (
      <div className="space-y-5">
        {header}
        <div role={error ? 'alert' : 'status'} className={`${cardCls} space-y-3 text-center text-sm`}>
          <p>{error || 'Loading…'}</p>
          {error && <button type="button" onClick={() => void load()} className={secondaryBtnCls}><RefreshCw className="h-3.5 w-3.5" /> Try again</button>}
        </div>
      </div>
    );
  }
  const shared = { data, busy, run, send, get, load, notify, mayWrite, usable, onRefresh };
  return (
    <div className="space-y-5">
      {header}
      <div role="group" aria-label="Parts of this page" className="flex flex-wrap gap-2">
        {PARTS.map((p) => <button key={p.id} type="button" aria-pressed={part === p.id} onClick={() => setPart(p.id)} className={chipCls(part === p.id)}>{p.label}</button>)}
      </div>
      {part === 'ideas' && <Ideas {...shared} onSettings={() => setPart('settings')} onCalendar={() => onOpenSection('calendar')} />}
      {part === 'pack' && <Packs {...shared} language={language} creditsLeft={creditsLeft} onCalendar={() => onOpenSection('calendar')} onOpenStudio={roleCan(role, 'design') ? onOpenStudio : null} />}
      {part === 'month' && <MonthPlan {...{ workspaceId, liveRefreshTick, mayWrite, creditsLeft, apiCall, notify, onRefresh }} onCalendar={() => onOpenSection('calendar')} />}
      {part === 'works' && <LearningPanel {...{ workspaceId, liveRefreshTick, mayWrite, apiCall, notify, onRefresh }} mayManage={roleCan(role, 'settings')} showNumbers={roleCan(role, 'business')} />}
      {part === 'times' && <Times {...shared} showNumbers={roleCan(role, 'business')} />}
      {part === 'settings' && <SettingsForm key={workspaceId} {...shared} maySave={roleCan(role, 'settings')} />}
    </div>
  );
}

interface PartProps {
  data: Data;
  busy: string;
  run: (what: string, fn: () => Promise<void>) => Promise<void>;
  send: (path: string, method?: string, body?: object) => Promise<any>;
  get: (path: string) => Promise<any>;
  load: () => Promise<void>;
  notify: AutopilotWorkspaceProps['notify'];
  mayWrite: boolean;
  usable: string[];
  onRefresh: () => Promise<void>;
}

function Ideas({ data, busy, run, send, load, notify, mayWrite, onRefresh, onSettings, onCalendar }: PartProps & { onSettings: () => void; onCalendar: () => void }) {
  const { settings, ideas, trends, working } = data;
  const find = () =>
    void run('find', async () => {
      await send('/ideas');
      notify('AI is looking for ideas. This takes a minute or two.', 'info');
      await load();
    });
  const use = (i: Idea) =>
    void run(i.id, async () => {
      await send(`/ideas/${i.id}/use`);
      notify('Saved as a draft in your calendar.', 'success');
      await Promise.all([load(), onRefresh()]);
    });
  const dismiss = (i: Idea) =>
    void run(i.id, async () => {
      await send(`/ideas/${i.id}`, 'DELETE');
      await load();
    });
  return (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-4">
        <section aria-label="Daily ideas" className={`${cardCls} flex flex-wrap items-center justify-between gap-3`}>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{working ? 'AI is reading the news and writing…' : settings.dailyIdeas > 0 ? `Every morning at about 6:00: ${settings.dailyIdeas} ideas` : 'Daily ideas are switched off'}</p>
            {settings.keywords.length === 0 && settings.feeds.length === 0 && <p className={mutedCls}>No topics yet, so ideas come only from your Brand Kit. Add topics in the settings to follow the news.</p>}
            {settings.lastNote && !working && <p role="status" className={`${mutedCls} mt-1`}>{settings.lastNote}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {(settings.dailyIdeas === 0 || settings.keywords.length === 0) && <button type="button" onClick={onSettings} className={secondaryBtnCls}>Open settings</button>}
            {mayWrite && <button type="button" disabled={working || busy !== ''} onClick={find} className={primaryBtnCls}><Sparkles className="h-3.5 w-3.5" /> {working ? 'Working…' : 'Find ideas now'}</button>}
          </div>
        </section>
        {ideas.length === 0 && !working && <p className={`${cardCls} text-center text-sm text-slate-500`}>No ideas yet. AI writes them from the news, your topics and your Brand Kit.</p>}
        {ideas.map((i) => (
          <article key={i.id} aria-label={i.title} className={`${cardCls} space-y-3`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className={mutedCls}>{i.platform}</p>
                <h2 dir="auto" className="font-display text-base font-bold">{i.title}</h2>
                <p dir="auto" className="text-sm text-slate-600 dark:text-slate-300">{i.why}</p>
              </div>
              {mayWrite && i.status === 'new' && <button type="button" aria-label={`Dismiss: ${i.title}`} disabled={busy !== ''} onClick={() => dismiss(i)} className={`${secondaryBtnCls} min-h-9`}><X className="h-4 w-4" /></button>}
            </div>
            {i.caption ? <p dir="auto" className="rounded-xl bg-slate-100 p-3.5 text-sm whitespace-pre-wrap break-words dark:bg-slate-800/60">{i.caption}{i.hashtags && `\n\n${i.hashtags}`}</p> : <p className={mutedCls}>AI did not write a text for this idea.</p>}
            <QualityDetails post={i} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className={`min-w-0 flex-1 ${mutedCls}`}>
                {i.sources.length === 0 ? 'From your own topics' : i.sources.map((s) => <Source key={s.url} source={s} />)}
              </div>
              {i.status === 'used' ? (
                <button type="button" onClick={onCalendar} className={secondaryBtnCls}><CalendarDays className="h-3.5 w-3.5" /> See it in the calendar</button>
              ) : (
                mayWrite && i.caption && <button type="button" disabled={busy !== ''} onClick={() => use(i)} className={primaryBtnCls}><CalendarDays className="h-3.5 w-3.5" /> Put into the calendar</button>
              )}
            </div>
          </article>
        ))}
      </div>
      <section aria-label="What is going on" className={`${cardCls} space-y-3`}>
        <h2 className="font-display text-base font-bold">What is going on</h2>
        {trends.length === 0 ? <p className={mutedCls}>Nothing found yet. News, your feeds and changes on the websites of your competitors appear here.</p> : <ul className="space-y-3">{trends.map((t) => <li key={t.id}><Source source={t} /></li>)}</ul>}
        <p className={mutedCls}>News about accidents, crime and politics is left out. Posts of competitors on Instagram or TikTok cannot be read: these networks do not allow it.</p>
      </section>
    </div>
  );
}
const Source = ({ source }: { source: IdeaSource }) => (
  <a href={source.url} target="_blank" rel="noreferrer" className="block text-sm hover:underline">
    <span dir="auto" className="block font-medium text-slate-800 dark:text-slate-200">{source.title} <ExternalLink className="inline h-3 w-3" /></span>
    <span className={mutedCls}><span>{KIND[source.kind]}</span>{' · '}<span dir="ltr">{source.publisher}</span>{' · '}<span dir="ltr" className="whitespace-nowrap">{source.on}</span></span>
  </a>
);

function Packs({ data, busy, run, send, load, notify, mayWrite, usable, onRefresh, language, creditsLeft, onCalendar, onOpenStudio }: PartProps & { language: string; creditsLeft: number; onCalendar: () => void; onOpenStudio: AutopilotWorkspaceProps['onOpenStudio'] | null }) {
  const [prompt, setPrompt] = useState('');
  const [url, setUrl] = useState('');
  const [platforms, setPlatforms] = useState<string[]>(usable.length > 0 ? usable : ['Instagram']);
  const [lang, setLang] = useState(language);
  const cost = packCredits(platforms.length);
  const working = data.packs.some((p) => p.status === 'working');
  const start = (e: React.FormEvent) => {
    e.preventDefault();
    void run('pack', async () => {
      await send('/packs', 'POST', { prompt: prompt.trim(), url: url.trim(), platforms, language: lang });
      setPrompt('');
      setUrl('');
      await load();
    });
  };
  const save = (p: Pack, chosen: string[]) =>
    void run(`save-${p.id}`, async () => {
      const r = await send(`/packs/${p.id}/save`, 'POST', { platforms: chosen });
      notify(r.saved === 1 ? 'Saved as a draft in your calendar.' : `${r.saved} drafts are in your calendar.`, 'success');
      await Promise.all([load(), onRefresh()]);
    });
  const remove = (p: Pack) => {
    if (!window.confirm('Delete this content? Posts that are already in your calendar stay.')) return;
    void run(`remove-${p.id}`, async () => {
      await send(`/packs/${p.id}`, 'DELETE');
      await load();
    });
  };
  return (
    <div className="space-y-5">
      {mayWrite && (
        <form onSubmit={start} className={`${cardCls} space-y-4`}>
          <p className="text-sm text-slate-600 dark:text-slate-300">Write one idea, or add a link to an article. AI makes a text for each network, a carousel, a video script and a picture description.</p>
          <label className="block text-sm font-semibold">
            Your idea
            <textarea rows={3} dir="auto" maxLength={1000} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="For example: how we choose our roses" className={`${inputCls} mt-1.5 font-normal`} />
          </label>
          <label className="block text-sm font-semibold">
            Link (optional)
            <input dir="ltr" maxLength={500} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" className={`${inputCls} mt-1.5 font-normal`} />
          </label>
          <Networks value={platforms} onChange={setPlatforms} />
          <div className="flex flex-wrap items-center gap-3">
            <select aria-label="Language" value={lang} onChange={(e) => setLang(e.target.value)} className="field min-h-10 max-w-52 px-3 text-[13px]">
              {CONTENT_LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
            <button type="submit" disabled={busy !== '' || working || platforms.length === 0 || (!prompt.trim() && !url.trim()) || creditsLeft < cost.least} className={`${primaryBtnCls} min-h-10`}><Sparkles className="h-4 w-4" /> {working ? 'Working…' : 'Make everything'}</button>
            <span className={mutedCls}>{creditsLeft < cost.least ? `This needs at least ${cost.least} AI credits, and you have ${creditsLeft} left this month.` : `Uses ${cost.least} to ${cost.most} of your ${creditsLeft.toLocaleString('en-US')} AI credits`}</span>
          </div>
        </form>
      )}
      {data.packs.length === 0 && <p className={`${cardCls} text-center text-sm text-slate-500`}>Nothing made yet.</p>}
      {data.packs.map((p) => (
        <article key={p.id} aria-label={p.prompt || p.sourceTitle || p.sourceUrl} className={`${cardCls} space-y-4`}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 dir="auto" className="font-display text-base font-bold break-words">{p.prompt || p.sourceTitle || p.sourceUrl}</h2>
              {p.sourceUrl && <a href={p.sourceUrl} target="_blank" rel="noreferrer" dir="ltr" className={`${mutedCls} break-all hover:underline`}>{p.sourceUrl}</a>}
            </div>
            {mayWrite && p.status !== 'working' && <button type="button" aria-label="Delete this content" disabled={busy !== ''} onClick={() => remove(p)} className={`${secondaryBtnCls} min-h-9`}><Trash2 className="h-4 w-4" /></button>}
          </div>
          {p.status === 'working' && <p role="status" className="text-sm">AI is writing and checking. This takes about a minute. You can leave this page.</p>}
          {p.status === 'failed' && <p role="alert" className="text-sm font-semibold text-rose-700 dark:text-rose-300">{p.error}</p>}
          {p.result && <PackResult pack={p} result={p.result} busy={busy} mayWrite={mayWrite} onSave={save} onCalendar={onCalendar} onOpenStudio={onOpenStudio} />}
        </article>
      ))}
    </div>
  );
}
function PackResult({ pack, result, busy, mayWrite, onSave, onCalendar, onOpenStudio }: { pack: Pack; result: ContentPack; busy: string; mayWrite: boolean; onSave: (p: Pack, platforms: string[]) => void; onCalendar: () => void; onOpenStudio: AutopilotWorkspaceProps['onOpenStudio'] | null }) {
  const open = result.posts.filter((p) => !p.postId && p.quality?.verdict !== 'stop');
  const name = pack.prompt || pack.sourceTitle;
  return (
    <>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {result.posts.map((post) => (
          <section key={post.platform} aria-label={post.platform} className="space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold">{post.platform}</h3>
              {post.postId ? <button type="button" onClick={onCalendar} className={secondaryBtnCls}><CalendarDays className="h-3.5 w-3.5" /> In your calendar</button> : mayWrite && <button type="button" disabled={busy !== ''} onClick={() => onSave(pack, [post.platform])} className={secondaryBtnCls}><CalendarDays className="h-3.5 w-3.5" /> Put into the calendar</button>}
            </div>
            <p dir="auto" className="text-sm whitespace-pre-wrap break-words">{post.caption}{post.hashtags && `\n\n${post.hashtags}`}</p>
            <QualityDetails post={post} />
          </section>
        ))}
      </div>
      {mayWrite && open.length > 1 && <button type="button" disabled={busy !== ''} onClick={() => onSave(pack, open.map((p) => p.platform))} className={primaryBtnCls}><CalendarDays className="h-3.5 w-3.5" /> {`Put ${open.length} posts into the calendar`}</button>}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {result.slides.length > 0 && (
          <Made title="Carousel" icon={Layers} button="Design these slides" onOpen={onOpenStudio && (() => onOpenStudio({ slides: result.slides }))}>
            <ol className="space-y-1.5">{result.slides.map((s, i) => <li key={i} dir="auto"><strong>{i + 1}. {s.headline}</strong>{s.body && <span className="block text-slate-600 dark:text-slate-300">{s.body}</span>}</li>)}</ol>
          </Made>
        )}
        {result.scenes.length > 0 && (
          <Made title="Short video" icon={Clapperboard} button="Make this video" onOpen={onOpenStudio && (() => onOpenStudio({ scenes: result.scenes, name }))}>
            <ol className="space-y-1.5">{result.scenes.map((s, i) => <li key={i} dir="auto"><strong>{i + 1}. {s.text}</strong>{s.speech && <span className="block text-slate-600 dark:text-slate-300">{s.speech}</span>}</li>)}</ol>
          </Made>
        )}
        {result.picture && (
          <Made title="AI picture" icon={ImageIcon} button="Make this picture" onOpen={onOpenStudio && (() => onOpenStudio({ picture: result.picture }))}>
            <p dir="ltr">{result.picture}</p>
          </Made>
        )}
      </div>
    </>
  );
}
function Made({ title, icon: Icon, button, onOpen, children }: { title: string; icon: typeof Layers; button: string; onOpen: (() => void) | null; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3 rounded-2xl border border-slate-200 p-4 text-sm dark:border-slate-700">
      <h3 className="flex items-center gap-2 font-bold"><Icon className="h-4 w-4" /> {title}</h3>
      <div className="flex-1">{children}</div>
      {onOpen && <button type="button" onClick={onOpen} className={`${secondaryBtnCls} self-start`}>{button} <ArrowRight className="h-3.5 w-3.5 rtl:-scale-x-100" /></button>}
    </section>
  );
}

function Times({ data, busy, run, send, get, load, notify, mayWrite, onRefresh, showNumbers }: PartProps & { showNumbers: boolean }) {
  const [plan, setPlan] = useState<Move[] | null>(null);
  const { times, evergreen, settings } = data;
  const own = times.source === 'own';
  const look = () => void run('plan', async () => setPlan((await get('/plan')).plan));
  const apply = () =>
    void run('plan', async () => {
      const r = await send('/plan', 'POST', { moves: plan!.map(({ id, from, to }) => ({ id, from, to })) });
      notify(r.moved === 1 ? 'One draft has a better time now.' : `${r.moved} drafts have a better time now.`, 'success');
      setPlan(null);
      await onRefresh();
    });
  const again = (id: string) =>
    void run(id, async () => {
      const r = await send(`/recycle/${id}`);
      notify(r.byAi ? 'AI wrote it again. The draft is in your calendar.' : 'AI is not available, so the same text is in your calendar as a draft.', r.byAi ? 'success' : 'info');
      await Promise.all([load(), onRefresh()]);
    });
  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
      <section aria-label="Good times to post" className={`${cardCls} space-y-4`}>
        <div>
          <h2 className="font-display text-base font-bold">Good times to post</h2>
          <p className={mutedCls}>{own ? 'From the visits that your own posts brought in the last 90 days.' : 'A general starting point, not your numbers. After 30 visits from your posts on 7 days, your own times appear here.'}</p>
        </div>
        <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {times.windows.map((w) => (
            <li key={`${w.weekday}-${w.hour}`} className="rounded-xl bg-slate-100 px-3.5 py-2.5 text-sm dark:bg-slate-800/60">
              <span className="font-semibold">{weekdayName(w.weekday)}</span>{' '}<span dir="ltr" className="tabular-nums">{clock(w.hour)}–{clock((w.hour + 2) % 24)}</span>
              {own && showNumbers && <span className={`block ${mutedCls}`}>{`${w.visits} visits, ${w.requests} requests`}</span>}
            </li>
          ))}
        </ol>
        <p className={mutedCls}>Time zone: <span dir="ltr">{settings.timeZone}</span></p>
        {mayWrite && !plan && <button type="button" disabled={busy !== ''} onClick={look} className={primaryBtnCls}><CalendarDays className="h-3.5 w-3.5" /> Find better times for my drafts</button>}
        {plan && (
          <div className="space-y-3">
            {plan.length === 0 ? <p role="status" className="text-sm">Your drafts are already at good times, or there are none.</p> : (
              <>
                <ul aria-label="New times" className="max-h-80 space-y-2 overflow-y-auto text-sm">
                  {plan.map((m) => (
                    <li key={m.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                      <p dir="auto" className="line-clamp-1"><strong>{m.platform}</strong> · {m.caption}</p>
                      <p className={`flex flex-wrap items-center gap-1.5 ${mutedCls}`}>{m.from ? <span dir="ltr">{scheduleText(m.from)}</span> : <span>No date</span>} <ArrowRight className="h-3 w-3 rtl:-scale-x-100" /> <strong dir="ltr">{scheduleText(m.to)}</strong></p>
                    </li>
                  ))}
                </ul>
                <p className={mutedCls}>Approved posts stay where they are.</p>
              </>
            )}
            <div className="flex flex-wrap gap-2">
              {plan.length > 0 && <button type="button" disabled={busy !== ''} onClick={apply} className={primaryBtnCls}>Move these drafts</button>}
              <button type="button" onClick={() => setPlan(null)} className={secondaryBtnCls}>{plan.length > 0 ? 'Leave them' : 'Close'}</button>
            </div>
          </div>
        )}
      </section>
      <section aria-label="Posts worth repeating" className={`${cardCls} space-y-4`}>
        <div>
          <h2 className="font-display text-base font-bold">Posts worth repeating</h2>
          <p className={mutedCls}>Published more than 30 days ago, and people really came from them. AI writes them again with a new beginning, as a draft.</p>
        </div>
        {evergreen.length === 0 ? <p className="text-sm text-slate-500">None yet. A post appears here after 10 visits or one request through its link.</p> : (
          <ul className="space-y-3">
            {evergreen.map((p) => (
              <li key={p.id} className="space-y-2 rounded-xl border border-slate-200 p-3.5 text-sm dark:border-slate-700">
                <p className={mutedCls}><span>{p.platform}</span>{' · '}<span dir="ltr">{p.publishedOn}</span>{showNumbers && <>{' · '}<span>{`${p.visits} visits, ${p.requests} requests`}</span></>}</p>
                <p dir="auto" className="line-clamp-3">{p.caption}</p>
                {p.dated && <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">It may name a date or an offer. Check the new text well.</p>}
                {mayWrite && <button type="button" disabled={busy !== ''} onClick={() => again(p.id)} className={secondaryBtnCls}><Repeat className="h-3.5 w-3.5" /> {busy === p.id ? 'Writing…' : 'Write it again'}</button>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function SettingsForm({ data, busy, run, send, load, notify, usable, maySave }: PartProps & { maySave: boolean }) {
  const s = data.settings;
  const zone = s.timeZone === 'UTC' ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' : s.timeZone;
  const [form, setForm] = useState(() => ({ ...s, timeZone: zone, platforms: s.platforms.length > 0 ? s.platforms : usable }));
  const [texts, setTexts] = useState(() => ({ keywords: s.keywords.join(', '), feeds: s.feeds.join('\n'), rules: s.rules.join('\n') }));
  const [problem, setProblem] = useState('');
  const set = (patch: Partial<Settings>) => setForm((f) => ({ ...f, ...patch }));
  const zones = [...new Set([form.timeZone, 'UTC', ...Intl.supportedValuesOf('timeZone')])];
  const keywords = listOf(texts.keywords);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    setProblem('');
    void run('settings', async () => {
      try {
        const { timeZone, platforms, dailyIdeas, toCalendar, autoCheck, passMark, requiredText, autoRecycle } = form;
        await send('/settings', 'PUT', { timeZone, platforms, dailyIdeas, toCalendar, autoCheck, passMark, requiredText, autoRecycle, keywords, feeds: texts.feeds.split(/\s+/).filter(Boolean), rules: texts.rules.split('\n').map((r) => r.trim()).filter(Boolean) });
        notify('Saved.', 'success');
        await load();
      } catch (err) {
        setProblem(err instanceof Error ? err.message : 'Something went wrong.');
      }
    });
  };
  return (
    <form onSubmit={save} className="space-y-5">
      <fieldset disabled={!maySave} className="space-y-5">
        <section aria-label="Daily ideas" className={`${cardCls} space-y-4`}>
          <h2 className="font-display text-base font-bold">Daily ideas</h2>
          <label className="block text-sm font-semibold">
            Topics to follow in the news
            <input dir="auto" value={texts.keywords} onChange={(e) => setTexts({ ...texts, keywords: e.target.value })} placeholder="bakery, wedding cakes" className={`${inputCls} mt-1.5 font-normal`} />
            <span className={`mt-1 block font-normal ${mutedCls}`}>{`Up to ${MAX_KEYWORDS}, with a comma between them. English words find news in many languages.`}</span>
          </label>
          <label className="block text-sm font-semibold">
            News feeds (RSS)
            <textarea dir="ltr" rows={2} value={texts.feeds} onChange={(e) => setTexts({ ...texts, feeds: e.target.value })} placeholder="https://example.com/feed" className={`${inputCls} mt-1.5 font-normal`} />
            <span className={`mt-1 block font-normal ${mutedCls}`}>{`Up to ${MAX_FEEDS}, one on each line. Many news sites and blogs have one.`}</span>
          </label>
          <div>
            <p className="mb-2 text-sm font-semibold">Networks for the ideas</p>
            <Networks value={form.platforms} onChange={(platforms) => set({ platforms })} />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-sm font-semibold">
              Ideas per day
              <select value={form.dailyIdeas} onChange={(e) => set({ dailyIdeas: Number(e.target.value) })} className={`${inputCls} mt-1.5 font-normal`}>
                <option value={0}>None</option>
                {Array.from({ length: MAX_DAILY_IDEAS }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
              </select>
              {form.dailyIdeas > 0 && <span className={`mt-1 block font-normal ${mutedCls}`}>{`Uses up to ${(dailyCredits(form.dailyIdeas) * 30).toLocaleString('en-US')} AI credits a month.`}</span>}
            </label>
            <label className="block text-sm font-semibold">
              Time zone
              <select dir="ltr" value={form.timeZone} onChange={(e) => set({ timeZone: e.target.value })} className={`${inputCls} mt-1.5 font-normal`}>
                {zones.map((z) => <option key={z} value={z}>{z}</option>)}
              </select>
            </label>
          </div>
          <Switch checked={form.toCalendar} onChange={(toCalendar) => set({ toCalendar })} title="Put good ideas into the calendar as drafts">They get a good time. Nothing goes out before you approve it.</Switch>
        </section>
        <section aria-label="Checks" className={`${cardCls} space-y-4`}>
          <h2 className="font-display text-base font-bold">Checks before you see a text</h2>
          <Switch checked={form.autoCheck} onChange={(autoCheck) => set({ autoCheck })} title="Check every new draft">Also texts that your team writes. Uses 2 AI credits for each text.</Switch>
          <label className="block text-sm font-semibold">
            Good enough from this score
            <span className="mt-1.5 flex items-center gap-3 font-normal"><input type="range" min={40} max={95} step={5} value={form.passMark} onChange={(e) => set({ passMark: Number(e.target.value) })} className="flex-1 accent-orange-600" /><output dir="ltr" className="tabular-nums">{form.passMark}/100</output></span>
            <span className={`mt-1 block font-normal ${mutedCls}`}>Below it, AI writes its own texts again once. The better one stays.</span>
          </label>
          <label className="block text-sm font-semibold">
            Your rules
            <textarea dir="auto" rows={3} value={texts.rules} onChange={(e) => setTexts({ ...texts, rules: e.target.value })} placeholder="Never promise a delivery time" className={`${inputCls} mt-1.5 font-normal`} />
            <span className={`mt-1 block font-normal ${mutedCls}`}>{`Up to ${MAX_RULES}, one on each line. This is a help, not legal advice.`}</span>
          </label>
          <label className="block text-sm font-semibold">
            Text in every post (optional)
            <input dir="auto" maxLength={120} value={form.requiredText} onChange={(e) => set({ requiredText: e.target.value })} className={`${inputCls} mt-1.5 font-normal`} />
          </label>
        </section>
        <section aria-label="Repeating" className={cardCls}>
          <Switch checked={form.autoRecycle} onChange={(autoRecycle) => set({ autoRecycle })} title="Repeat my best posts">Once a week, AI writes the best older post again and saves it as a draft.</Switch>
        </section>
      </fieldset>
      {problem && <p role="alert" className="text-sm font-semibold text-rose-700 dark:text-rose-300">{problem}</p>}
      {maySave ? <button type="submit" disabled={busy !== ''} className={`${primaryBtnCls} min-h-11`}>{busy === 'settings' ? 'Saving…' : 'Save'}</button> : <p className={mutedCls}>Your role can look at this, but not change it.</p>}
    </form>
  );
}
