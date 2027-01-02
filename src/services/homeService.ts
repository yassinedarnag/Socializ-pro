import { and, asc, count, eq, gt, gte, inArray, ne, or } from 'drizzle-orm';
import { roleCan, type CustomerRole } from '../config/customerRoles.ts';
import { db } from '../db/index.ts';
import { businessActions, clients, postIdeas, posts, socialConnections } from '../db/schema.ts';
import { daysBetween } from '../utils/businessHealth.ts';
import type { Finding } from '../utils/businessIntelligence.ts';
import { buildTodayTasks, sectionOfAction } from '../utils/todayTasks.ts';
import { getRadar, runChecks } from './businessHealthService.ts';
import { computeBusinessFacts, requirePeriod } from './businessIntelligenceService.ts';
import { findOldPrices } from './brandWatchService.ts';
import { getCompetitorFindings } from './competitorService.ts';
import { getCreativeFindings } from './creativeService.ts';
import { getEmailFindings } from './emailService.ts';
import { getTests } from './experimentService.ts';
import { getForecast } from './forecastService.ts';
import { getGuide } from './guideService.ts';
import { countOpen } from './inboxService.ts';
import { getLoyaltyFindings } from './loyaltyService.ts';
import { getReviewFindings } from './reviewService.ts';
import { getSeoFindings } from './seoService.ts';
import { getShopFindings } from './shopService.ts';
import { getWebsiteFindings, listUndecided } from './websiteService.ts';
import { readLinks } from '../utils/socialAccounts.ts';
import { getWhatIf } from './whatIfService.ts';

const HOME_METRICS = ['revenue', 'new_customers', 'new_leads'];

/** One module with a problem must not take the home page down. The error is logged, its ideas are left out. */
const orNull = <T>(module: string, work: Promise<T>): Promise<T | null> =>
  work.catch((err) => {
    console.error('Home page: a module failed', { module, err });
    return null;
  });

type PostRow = { id: string; status: string; platform: string; scheduledFor: string; caption: string };
const weekOf = (today: string, rows: PostRow[]) =>
  Array.from({ length: 7 }, (_, i) => {
    const day = new Date(Date.parse(today) + i * 86_400_000).toISOString().slice(0, 10);
    return { day, posts: rows.filter((p) => p.status !== 'failed' && p.scheduledFor.startsWith(day)).length };
  });
const upcomingOf = (today: string, rows: PostRow[]) => rows.filter((p) => p.scheduledFor >= today && p.status !== 'failed').slice(0, 4);

export async function getHome(workspaceId: string, role: CustomerRole, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const [facts, leads, postRows, connections, actions, tests, forecast, whatIf, radar, health, guide, inbox, newIdeas, prices, ...lists] = await Promise.all([
    computeBusinessFacts(workspaceId, requirePeriod(today.slice(0, 7), now), now),
    db.select({ name: clients.name, createdAt: clients.createdAt }).from(clients).where(and(eq(clients.workspaceId, workspaceId), eq(clients.pipelineStage, 'new_lead'))),
    db
      .select({ id: posts.id, status: posts.status, platform: posts.platform, scheduledFor: posts.scheduledFor, caption: posts.caption })
      .from(posts)
      .where(and(eq(posts.workspaceId, workspaceId), ne(posts.status, 'published'), or(gte(posts.scheduledFor, today), inArray(posts.status, ['pending_review', 'scheduled', 'failed']))))
      .orderBy(asc(posts.scheduledFor)),
    db.select({ platform: socialConnections.platform, expiresAt: socialConnections.expiresAt }).from(socialConnections).where(eq(socialConnections.workspaceId, workspaceId)),
    db.select().from(businessActions).where(and(eq(businessActions.workspaceId, workspaceId), eq(businessActions.status, 'open'))).orderBy(asc(businessActions.createdAt)),
    orNull('experiments', getTests(workspaceId)),
    orNull('forecast', getForecast(workspaceId, now)),
    orNull('whatif', getWhatIf(workspaceId, now)),
    orNull('radar', getRadar(workspaceId)),
    orNull('health', runChecks(workspaceId, now)),
    orNull('guide', getGuide(workspaceId, now)),
    orNull('inbox', countOpen(workspaceId)),
    orNull('ideas', db.select({ n: count() }).from(postIdeas).where(and(eq(postIdeas.workspaceId, workspaceId), eq(postIdeas.status, 'new'), gt(postIdeas.createdAt, new Date(now.getTime() - 7 * 86_400_000))))),
    orNull('prices', findOldPrices(workspaceId)),
    orNull('website', getWebsiteFindings(workspaceId, now)),
    orNull('email', getEmailFindings(workspaceId, now)),
    orNull('loyalty', getLoyaltyFindings(workspaceId)),
    orNull('reviews', getReviewFindings(workspaceId)),
    orNull('shop', getShopFindings(workspaceId)),
    orNull('seo', getSeoFindings(workspaceId)),
    orNull('competitors', getCompetitorFindings(workspaceId)),
    orNull('creative', getCreativeFindings(workspaceId)),
  ]);
  const links = readLinks(connections, now);
  const found: Finding[] = [
    ...facts.findings,
    ...lists.flatMap((l) => l ?? []),
    ...(tests?.findings ?? []),
    ...(forecast?.findings ?? []),
    ...(whatIf?.findings ?? []),
    ...(radar?.opportunities ?? []).map((o): Finding => ({ key: o.key, goalMetric: o.goalMetric, title: o.title, detail: o.evidence, section: o.section })),
  ];
  // An action from an earlier month is still open, so its suggestion is not new.
  const findings = (await listUndecided(workspaceId, found)).filter((f) => !actions.some((a) => a.findingKey === f.key));

  // Writers and designers see their posts, but no customers and no money.
  if (!roleCan(role, 'business')) {
    return {
      period: facts.period, hasNumbers: false, metrics: [], trend: { revenue: [], new_customers: [], new_leads: [] }, pipeline: [], health: null, leadSources: [], newLeads: 0, inbox: null, guide: null,
      week: weekOf(today, postRows),
      tasks: buildTodayTasks({ role, today, newLeads: [], posts: postRows, ideas: newIdeas?.[0].n, oldPrices: prices?.filter((p) => p.status === 'scheduled').length, links, findings: [], behind: [], actions: [] }),
      upcoming: upcomingOf(today, postRows),
      ready: { experiments: false, forecast: false, whatif: false },
    };
  }

  return {
    period: facts.period,
    hasNumbers: facts.hasNumbers,
    metrics: facts.metrics.filter((m) => HOME_METRICS.includes(m.key)).map((m) => ({ ...m, goal: facts.goals.find((g) => g.metric === m.key) ?? null, sameDaysBefore: facts.sameDaysBefore[m.key as keyof typeof facts.sameDaysBefore] })),
    trend: facts.trend,
    pipeline: facts.pipeline,
    health: health?.checks.map(({ key, label, status }) => ({ key, label, status })) ?? null,
    week: weekOf(today, postRows),
    leadSources: facts.contributions.filter((c) => c.leads > 0).map((c) => ({ label: c.source, value: c.leads })),
    tasks: buildTodayTasks({
      role,
      today,
      newLeads: leads.map((l) => ({ name: l.name, days: daysBetween(l.createdAt, now) })),
      posts: postRows,
      inbox: inbox ?? undefined,
      ideas: newIdeas?.[0].n, oldPrices: prices?.filter((p) => p.status === 'scheduled').length,
      links,
      findings,
      behind: facts.goals.filter((g) => g.status === 'behind').map((g) => g.metric),
      actions: actions.map((a) => ({ id: a.id, findingKey: a.findingKey, title: a.title, detail: a.detail, section: sectionOfAction(a.findingKey) })),
    }),
    upcoming: upcomingOf(today, postRows),
    newLeads: leads.length,
    inbox,
    guide,
    /** Pages that need a history of records. The menu keeps them apart until they can say something. */
    ready: {
      experiments: Boolean(tests && (tests.tests.length > 0 || tests.pages.some((p) => p.plan.source === 'history'))),
      forecast: Boolean(forecast?.forecasts.some((f) => f.status === 'ready')),
      whatif: Boolean(whatIf && (whatIf.plans.length > 0 || whatIf.base.leads.value !== null)),
    },
  };
}
export type HomeData = Awaited<ReturnType<typeof getHome>>;
