import React, { useState } from 'react';
import { ArrowRight, Check, RefreshCw } from 'lucide-react';
import { roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import type { HomeData } from '../../services/homeService.ts';
import { SECTION_PERMISSION, type TodayTask } from '../../utils/todayTasks.ts';
import { Donut3d, Ring3d, TrendScreen } from './Charts3d.tsx';
import { GuidedStart, type GuideKit } from './GuidedStart.tsx';
import type { LinkedInStatus } from './LinkedInConnection.tsx';
import { AreaTile, areaOf, Icon3d, type Icon3dName, type CustomerTab } from './CustomerMenu.tsx';
import { cardCls, format, METRIC_AREA, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';

interface HomeWorkspaceProps {
  workspaceId: string;
  role: CustomerRole;
  businessName: string;
  firstName: string;
  home: HomeData | null;
  error: string;
  checklist: Array<{ id: string; label: string; done: boolean; section: CustomerTab }>;
  hasPosts: boolean;
  planBusy: boolean;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  brandKit: GuideKit;
  linkedin: LinkedInStatus;
  liveRefreshTick: number;
  onReload: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onCopy: (text: string) => Promise<void>;
  onGeneratePlan: () => void;
  onOpenSection: (section: CustomerTab) => void;
}

const SHOWN = 3;
const RING_COLOR: Record<string, string> = { revenue: '#199e70', new_customers: '#9085e9', new_leads: '#3987e5' };
const METRIC_ICON: Record<string, Icon3dName> = { revenue: 'roi', new_customers: 'loyalty', new_leads: 'leads' };
const KIND: Record<TodayTask['kind'], string> = { now: 'Waiting for you', chosen: 'You planned this', idea: 'Idea' };
const GOAL_TEXT = { no_data: 'Nothing recorded yet', reached: 'Goal reached', on_track: 'On track', behind: 'Behind', missed: 'Missed', too_early: 'Too early to say' };
const POST_STATUS: Record<string, string> = { draft: 'Draft', pending_review: 'Waiting for approval', scheduled: 'Approved', publishing: 'Publishing' };
const STAGE: Record<string, string> = { new_lead: 'New', contacted: 'Contacted', qualified: 'Qualified', proposal: 'Offer sent', negotiation: 'Negotiating' };
const HEALTH = { problem: ['Problem', '#e0454f'], watch: ['Watch', '#dd9a1c'], good: ['Good', '#1fa877'], unknown: ['Not enough data', '#8496a6'] } as const;
const HEALTH_ORDER = ['problem', 'watch', 'good', 'unknown'];
const METRIC_PAGE: Record<string, CustomerTab> = { revenue: 'review', new_customers: 'journey', new_leads: 'leads' };

type HomeMetric = HomeData['metrics'][number];

/** Against the same days of last month. In words, so it never depends on color or an arrow. */
function changeText(m: HomeMetric): string {
  if (m.sameDaysBefore === null) return 'No record of last month';
  const diff = Math.round(((m.value ?? 0) - m.sameDaysBefore) * 100) / 100;
  if (diff === 0) return 'Same as this day last month';
  return `${format(Math.abs(diff), m.unit)} ${diff > 0 ? 'more' : 'less'} than this day last month`;
}

/** Six months as small glass columns. The exact numbers are on the big screen below. */
function MiniColumns({ points, color }: { points: HomeData['trend']['revenue']; color: string }) {
  const max = Math.max(...points.map((p) => p.value ?? 0));
  if (max <= 0) return null;
  return (
    <div aria-hidden="true" className="flex h-14 items-end gap-1 sm:h-20 sm:gap-1.5">
      {points.map((p) => <span key={p.ym} className={`mini ${p.open ? '' : 'opacity-60'}`} style={{ height: `${Math.max(4, ((p.value ?? 0) / max) * 100)}%`, '--mini': color } as React.CSSProperties} />)}
    </div>
  );
}

const greeting = (hour: number) => (hour < 5 || hour >= 18 ? 'Good evening' : hour < 12 ? 'Good morning' : 'Good afternoon');
const dayName = (date: string) => (/^\d{4}-\d{2}-\d{2}/.test(date) ? new Date(`${date.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) : date);

export function HomeWorkspace({ workspaceId, role, businessName, firstName, home, error, checklist, hasPosts, planBusy, apiCall, notify, brandKit, linkedin, liveRefreshTick, onReload, onRefresh, onCopy, onGeneratePlan, onOpenSection }: HomeWorkspaceProps) {
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const mayDecide = roleCan(role, 'results');

  const decide = async (url: string, method: string, body: object, message: string) => {
    setBusy(true);
    try {
      await apiCall(url, { method, body: JSON.stringify({ workspaceId, ...body }) });
      notify(message, 'success');
      await onReload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const steps = checklist.filter((c) => !c.done);
  const mayDoStep = (section: CustomerTab) => section in SECTION_PERMISSION && roleCan(role, SECTION_PERMISSION[section as keyof typeof SECTION_PERMISSION]);
  const showSetup = steps.length > 0 && steps.some((s) => mayDoStep(s.section));
  const mayGuide = roleCan(role, 'settings') && roleCan(role, 'approve');
  const guide = mayGuide ? home?.guide : null;
  const guiding = guide?.open === true;
  // While someone gets started, only what cannot wait stands next to the steps.
  const tasks = (home?.tasks ?? []).filter((t) => !guiding || (t.kind === 'now' && t.section !== 'calendar'));
  const first = tasks[0];
  const goals = (home?.metrics ?? []).filter((m) => m.goal);
  const openLeads = home?.pipeline.reduce((n, s) => n + s.leads, 0) ?? 0;
  const pipelineValue = home?.pipeline.reduce((n, s) => n + s.valueUsd, 0) ?? 0;
  const waiting = tasks.filter((t) => t.kind === 'now').length;
  const shown = showAll ? tasks : tasks.slice(0, SHOWN);

  // Someone who just started needs the setup, not advice about records that do not exist yet.
  const setupFirst = home !== null && !tasks.some((t) => t.kind !== 'idea');
  const setup = showSetup && (
    <section aria-label="Setup" className={`${cardCls} space-y-3`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-base font-semibold">Set up your business</h2>
        <span className={`${mutedCls} tabular-nums`}>{checklist.length - steps.length} of {checklist.length} done</span>
      </div>
      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {steps.map((s) => (
          <li key={s.id} className="py-2.5 flex items-center gap-3 text-sm">
            <AreaTile tab={s.section} className="h-8 w-8" />
            <span className="min-w-0 flex-1">{s.label}</span>
            {mayDoStep(s.section) && <button type="button" aria-label={`Open: ${s.label}`} onClick={() => onOpenSection(s.section)} className={secondaryBtnCls}>Open</button>}
          </li>
        ))}
      </ul>
      {guide && !(guide.steps.brand && guide.steps.page && guide.steps.post) && (
        <button type="button" disabled={busy} onClick={() => void decide('/api/customer/guide', 'PUT', { open: true }, 'Let’s go step by step.')} className="text-sm font-semibold text-orange-700 dark:text-orange-400 hover:underline cursor-pointer">
          Guide me step by step
        </button>
      )}
    </section>
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
      <section aria-label="Welcome" className={`hero flex min-h-60 flex-col justify-center gap-4 p-6 pb-44 sm:p-9 sm:pb-40 md:pb-9 ${home && !guiding ? 'xl:col-span-8' : 'xl:col-span-12'}`}>
        <div className="md:max-w-[52%]">
          <h1 className="font-display text-3xl 2xl:text-4xl font-bold tracking-tight text-balance">{guiding ? `Welcome, ${firstName}!` : `${greeting(new Date().getHours())}, ${firstName}!`}</h1>
          <p className="mt-2 text-base">{guiding ? 'Three steps: your business, a page that collects leads, and your first post.' : first ? `First for ${businessName}: ${first.title}.` : home ? `Nothing is waiting for you at ${businessName}.` : businessName}</p>
        </div>
        {!guiding && first && (
          <div data-area={areaOf(first.section)}>
            <button type="button" onClick={() => onOpenSection(first.section)} className={`${primaryBtnCls} !px-6 !py-3 !text-base`}>Start here <ArrowRight className="h-4 w-4" /></button>
          </div>
        )}
      </section>
      {home && !guiding && (
          <section aria-label="Goals" className="dark screen flex flex-col gap-4 p-5 sm:p-6 xl:col-span-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-lg font-semibold">Goals this month</h2>
              <button type="button" onClick={() => onOpenSection('review')} className={secondaryBtnCls}>{goals.length > 0 ? 'Change' : 'Set a goal'}</button>
            </div>
            <div className="my-auto flex items-start justify-center gap-4">
              {goals.length > 0 ? (
                goals.map((m) => (
                  <Ring3d key={m.key} label={m.label} pct={m.value === null ? null : Math.max(0, (m.value / m.goal!.target) * 100)} center={m.value === null ? '—' : `${Math.max(0, Math.round((m.value / m.goal!.target) * 100))}%`} note={`${format(m.value, m.unit)} of ${format(m.goal!.target, m.unit)}`} color={RING_COLOR[m.key] ?? '#3987e5'} />
                ))
              ) : (
                <Ring3d label="Setup steps done" pct={((checklist.length - steps.length) / Math.max(1, checklist.length)) * 100} center={`${checklist.length - steps.length} of ${checklist.length}`} note="No goals yet. Set one to see here how far you are." color="#199e70" />
              )}
            </div>
          </section>
      )}
      </div>

      {error && (
        <div role="alert" className={`${cardCls} flex flex-wrap items-center justify-between gap-3`}>
          <p className="text-sm">{error}</p>
          <button type="button" onClick={() => void onReload()} className={secondaryBtnCls}><RefreshCw className="h-3.5 w-3.5" /> Try again</button>
        </div>
      )}
      {!home && !error && <div role="status" className={`${cardCls} text-sm text-slate-500`}>Looking for what matters today…</div>}

      {guide?.open && (
        <GuidedStart workspaceId={workspaceId} guide={guide} kit={brandKit} linkedin={linkedin} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} onRefresh={onRefresh} onReload={onReload} onCopy={onCopy} />
      )}
      {home && !guiding && (
        <section aria-label="This month" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-lg font-semibold">This month so far</h2>
            <button type="button" onClick={() => onOpenSection('review')} className={secondaryBtnCls}>Business Review</button>
          </div>
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
            {home.metrics.map((m) => (
              <div key={m.key} data-area={METRIC_AREA[m.key] ?? 'home'} className="stat stat-link flex flex-col p-4 sm:p-5">
                <div className="flex min-h-14 items-start justify-between gap-3 sm:min-h-20">
                  <span className="tile h-12 w-12"><Icon3d name={METRIC_ICON[m.key] ?? 'review'} className="" /></span>
                  <MiniColumns points={home.trend[m.key as keyof HomeData['trend']]} color={RING_COLOR[m.key] ?? '#3987e5'} />
                </div>
                <button type="button" onClick={() => onOpenSection(METRIC_PAGE[m.key] ?? 'review')} className="mt-3 text-left text-sm font-semibold cursor-pointer after:absolute after:inset-0 after:rounded-[22px]">{m.label}</button>
                <p className={`mt-0.5 font-bold tabular-nums ${m.value === null ? 'text-base' : 'text-3xl 2xl:text-4xl tracking-tight'}`}>{m.value === null ? 'Not recorded yet' : format(m.value, m.unit)}</p>
                <p className="mt-1 text-xs">{changeText(m)}</p>
                {m.goal && <p className="mt-auto pt-2 text-xs font-semibold">Goal {format(m.goal.target, m.unit)}: {GOAL_TEXT[m.goal.status]}</p>}
              </div>
            ))}
            <div data-area="home" className="stat flex flex-col p-4 sm:p-5">
              <div className="min-h-14 sm:min-h-20"><span className="tile h-12 w-12"><Icon3d name="bell" className="" /></span></div>
              <p className="mt-3 text-sm font-semibold">Waiting for you</p>
              <p className="mt-0.5 text-3xl 2xl:text-4xl font-bold tracking-tight tabular-nums">{waiting}</p>
              <p className="mt-1 text-xs">{waiting === 1 ? 'task today' : 'tasks today'}</p>
              <p className="mt-auto pt-2 text-xs font-semibold">{tasks.filter((t) => t.kind === 'chosen').length} planned, {tasks.filter((t) => t.kind === 'idea').length} ideas</p>
            </div>
          </div>
        </section>
      )}

      <div className={home && !guiding ? 'grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]' : 'space-y-6'}>
      <div className="flex min-w-0 flex-col gap-6">
      {!guiding && setupFirst && setup}
      {home && (!guiding || tasks.length > 0) && (
        <section aria-label="Tasks for today" className="space-y-3">
          {!guiding && <h2 className="font-display text-lg font-semibold">What to do today</h2>}
          {tasks.length === 0 ? (
            <div className={cardCls}>
              <p className="text-sm font-medium">{role === 'viewer' ? 'You can look at everything, but tasks go to people who can make changes.' : 'Nothing is waiting for you.'}</p>
              {role !== 'viewer' && <p className={`mt-1 ${mutedCls}`}>{showSetup ? 'Continue with the setup above.' : 'New leads, posts to approve and ideas appear here.'}</p>}
            </div>
          ) : (
            <ol className="space-y-3">
              {shown.map((t, i) => (
                <li key={`${t.kind}-${t.key}-${t.actionId ?? ''}`} data-area={areaOf(t.section)} className={`${cardCls} flex flex-wrap items-center gap-4`}>
                  <AreaTile tab={t.section} className="h-12 w-12" />
                  <div className="min-w-0 flex-1 basis-48">
                    <p className={`text-xs font-semibold ${'text-orange-700 dark:text-orange-400'}`}>{KIND[t.kind]}</p>
                    <p className="mt-0.5 text-base font-semibold break-words">{t.title}</p>
                    <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400 break-words">{t.detail}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {t.kind === 'idea' && mayDecide && home && (
                      <button type="button" disabled={busy} aria-label={`Not now: ${t.title}`} onClick={() => void decide('/api/customer/actions', 'POST', { period: home.period.ym, findingKey: t.key, status: 'dismissed' }, 'Hidden for now.')} className={secondaryBtnCls}>Not now</button>
                    )}
                    {t.kind === 'chosen' && (
                      <button type="button" disabled={busy} aria-label={`Done: ${t.title}`} onClick={() => void decide(`/api/customer/actions/${t.actionId}`, 'PATCH', { status: 'done' }, 'Well done.')} className={secondaryBtnCls}><Check className="h-3.5 w-3.5" /> Done</button>
                    )}
                    <button type="button" aria-label={`Open: ${t.title}`} onClick={() => onOpenSection(t.section)} className={i === 0 ? primaryBtnCls : secondaryBtnCls}>Open <ArrowRight className="h-3.5 w-3.5" /></button>
                  </div>
                </li>
              ))}
            </ol>
          )}
          {tasks.length > SHOWN && (
            <button type="button" aria-expanded={showAll} onClick={() => setShowAll(!showAll)} className="text-sm font-semibold text-orange-700 dark:text-orange-400 hover:underline cursor-pointer">
              {showAll ? 'Show less' : `Show ${tasks.length - SHOWN} more`}
            </button>
          )}
        </section>
      )}

      {!guiding && !setupFirst && setup}
      {home && !guiding && <TrendScreen trend={home.trend} className="flex-1" />}
      </div>

      {home && !guiding && (
      <div className="flex min-w-0 flex-col gap-6">
        <section aria-label="Next posts" className={`${cardCls} space-y-3`}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-base font-semibold">Next posts</h2>
            <button type="button" onClick={() => onOpenSection('calendar')} className={secondaryBtnCls}>Content Calendar</button>
          </div>
          <ol aria-label="Posts in the next seven days" className="grid grid-cols-7 gap-1.5">
            {home.week.map((d) => (
              <li key={d.day} aria-label={`${dayName(d.day)}: ${d.posts} ${d.posts === 1 ? 'post' : 'posts'}`} className={`rounded-xl py-2 text-center text-xs ${d.posts > 0 ? 'seg-on font-semibold' : 'day-empty'}`}>
                <span className="block">{dayName(d.day).slice(0, 2)}</span>
                <span className="block text-base font-bold tabular-nums">{Number(d.day.slice(8))}</span>
                <span className="block h-4">{d.posts > 0 ? `${d.posts}×` : ''}</span>
              </li>
            ))}
          </ol>
          {home.upcoming.length === 0 ? (
            <div className="space-y-3">
              <p className="text-sm text-slate-500 dark:text-slate-400">{hasPosts ? 'Nothing is planned from today on.' : 'No posts yet. We can draft a week of posts from your Brand Kit. You check them before they go out.'}</p>
              {roleCan(role, 'content') && <button type="button" disabled={planBusy} onClick={onGeneratePlan} className={secondaryBtnCls}>{planBusy ? 'Writing…' : 'Draft posts for 7 days'}</button>}
            </div>
          ) : (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {home.upcoming.map((p) => (
                <li key={p.id} className="py-2.5 first:pt-0 last:pb-0">
                  <p className={mutedCls}>{dayName(p.scheduledFor)} · {p.platform} · {POST_STATUS[p.status] ?? p.status}</p>
                  <p className="mt-0.5 text-sm line-clamp-1">{p.caption}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
          {home.health && (
            <section aria-label="Business health" className={`${cardCls} flex flex-1 flex-col gap-2`}>
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-lg font-semibold">Business health</h2>
                <button type="button" onClick={() => onOpenSection('health')} className={secondaryBtnCls}>See why</button>
              </div>
              <ul className="grid flex-1 grid-cols-1 gap-x-8 sm:grid-cols-2 lg:grid-cols-1">
                {[...home.health].sort((a, b) => HEALTH_ORDER.indexOf(a.status) - HEALTH_ORDER.indexOf(b.status)).map((c) => (
                  <li key={c.key} className="flex min-h-12 items-center gap-3 border-b border-slate-300/60 dark:border-slate-700/60 text-sm">
                    <span aria-hidden="true" className="lamp" style={{ '--lamp': HEALTH[c.status][1] } as React.CSSProperties} />
                    <span className="min-w-0 flex-1">{c.label}</span>
                    <span className="text-xs font-semibold">{HEALTH[c.status][0]}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
      </div>
      )}
      </div>

      {home && !guiding && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">

          <section aria-label="Open leads" className="dark screen flex flex-col gap-4 p-5 sm:p-6 xl:col-span-8">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-lg font-semibold">Open leads</h2>
              <button type="button" onClick={() => onOpenSection('leads')} className={secondaryBtnCls}>Open</button>
            </div>
            <p className="flex flex-wrap items-baseline gap-x-2"><span className="text-4xl font-bold tracking-tight tabular-nums">{openLeads}</span><span className="text-sm text-slate-300">{pipelineValue > 0 ? `worth about ${format(pipelineValue, 'usd')}, your own estimate` : openLeads > 0 ? 'no expected value written yet' : 'no lead is open right now'}</span></p>
            <ul className="my-auto grid grid-cols-1 gap-3 sm:grid-cols-5 sm:gap-5">
              {home.pipeline.map((s) => (
                <li key={s.stage} className="space-y-1.5">
                  <div className="flex justify-between gap-2 text-sm"><span>{STAGE[s.stage] ?? s.stage}</span><span className="font-semibold tabular-nums">{s.leads}</span></div>
                  <div className="groove">{s.leads > 0 && <div className="tube bg-[#3987e5]" style={{ width: `${(s.leads / openLeads) * 100}%` }} />}</div>
                </li>
              ))}
            </ul>
          </section>
          <section aria-label="Where leads come from" className="dark screen flex flex-col gap-4 p-5 sm:p-6 xl:col-span-4">
            <h2 className="font-display text-lg font-semibold">Where new leads come from</h2>
            <div className="flex flex-1 items-center">
              {home.leadSources.length > 0 ? (
                <div className="w-full"><Donut3d title="New leads this month" unit="count" slices={home.leadSources} total={String(home.leadSources.reduce((n, s) => n + s.value, 0))} /></div>
              ) : (
                <p className="w-full text-center text-sm text-slate-300">No new leads this month yet.</p>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
