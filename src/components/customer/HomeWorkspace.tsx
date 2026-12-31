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
      <section aria-label="Welcome" className="hero flex min-h-60 flex-col justify-center gap-4 p-6 pb-32 sm:p-9 sm:pb-40 md:pb-9">
        <div className="md:max-w-[46%]">
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-balance">{guiding ? `Welcome, ${firstName}!` : `${greeting(new Date().getHours())}, ${firstName}!`}</h1>
          <p className="mt-2 text-base">{guiding ? 'Three steps: your business, a page that collects leads, and your first post.' : first ? `First for ${businessName}: ${first.title}.` : home ? `Nothing is waiting for you at ${businessName}.` : businessName}</p>
        </div>
        {!guiding && first && (
          <div data-area={areaOf(first.section)}>
            <button type="button" onClick={() => onOpenSection(first.section)} className={`${primaryBtnCls} !px-6 !py-3 !text-base`}>Start here <ArrowRight className="h-4 w-4" /></button>
          </div>
        )}
      </section>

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
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {home.metrics.map((m) => (
              <div key={m.key} data-area={METRIC_AREA[m.key] ?? 'home'} className="stat p-4 sm:p-5">
                <span className="tile h-12 w-12"><Icon3d name={METRIC_ICON[m.key] ?? 'review'} className="" /></span>
                <p className="mt-3 text-sm font-semibold">{m.label}</p>
                <p className={`mt-0.5 font-bold tabular-nums ${m.value === null ? 'text-base' : 'text-3xl tracking-tight'}`}>{m.value === null ? 'Not recorded yet' : format(m.value, m.unit)}</p>
                <p className="mt-0.5 text-xs">{m.previous === null ? 'No record of last month' : `${format(m.previous, m.unit)} in all of last month`}</p>
                {m.goal && <p className="mt-1 text-xs font-semibold">Goal {format(m.goal.target, m.unit)}: {GOAL_TEXT[m.goal.status]}</p>}
              </div>
            ))}
            <div data-area="home" className="stat p-4 sm:p-5">
              <span className="tile h-12 w-12"><Icon3d name="bell" className="" /></span>
              <p className="mt-3 text-sm font-semibold">Waiting for you</p>
              <p className="mt-0.5 text-3xl font-bold tracking-tight tabular-nums">{waiting}</p>
              <p className="mt-0.5 text-xs">{waiting === 1 ? 'task today' : 'tasks today'}</p>
            </div>
          </div>
        </section>
      )}

      {home && !guiding && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <TrendScreen trend={home.trend} className="xl:col-span-7 xl:row-span-2 2xl:col-span-6 2xl:row-span-1" />
          <section aria-label="Goals" className="dark screen flex flex-col gap-4 p-5 sm:p-6 xl:col-span-5 2xl:col-span-3">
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
          <section aria-label="Where leads come from" className="dark screen flex flex-col gap-4 p-5 sm:p-6 xl:col-span-5 2xl:col-span-3">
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

      <div className={home && !guiding ? 'grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] 2xl:grid-cols-[minmax(0,1fr)_26rem]' : 'space-y-6'}>
      <div className="space-y-6 min-w-0">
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
      </div>

      {home && !guiding && (
      <div className="space-y-6 min-w-0">
        <section aria-label="Next posts" className={`${cardCls} space-y-3`}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-base font-semibold">Next posts</h2>
            <button type="button" onClick={() => onOpenSection('calendar')} className={secondaryBtnCls}>Content Calendar</button>
          </div>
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
      </div>
      )}
      </div>
    </div>
  );
}
