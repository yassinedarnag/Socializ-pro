/**
 * The home page: what to do today, from everything the modules already know. Pure rules.
 *  - now:    someone is waiting, or something is broken. Disappears when it is handled.
 *  - chosen: an action this team added itself and has not finished.
 *  - idea:   a suggestion of a module. At most one per module, so no module fills the list.
 */
import { AUTO_NETWORKS, connectionKey, goesOutAlone, linkOf, type Links } from './socialAccounts.ts';
import { roleCan, type CustomerPermission, type CustomerRole } from '../config/customerRoles.ts';
import { plural } from './businessHealth.ts';
import type { Finding, GoalMetric, Section } from './businessIntelligence.ts';

export interface TodayTask {
  key: string;
  kind: 'now' | 'chosen' | 'idea';
  title: string;
  detail: string;
  section: Section;
  /** Set for chosen tasks, to mark them as done. */
  actionId?: string;
}

/** What someone needs to work on a page. People only get tasks they are allowed to do. */
export const SECTION_PERMISSION: Record<Section, CustomerPermission> = {
  leads: 'leads',
  loyalty: 'leads',
  reviews: 'leads',
  calendar: 'content',
  studio: 'content',
  pages: 'content',
  email: 'content',
  seo: 'content',
  competitors: 'content',
  creative: 'design',
  experiments: 'content',
  brand: 'settings',
  roi: 'results',
  review: 'results',
  journey: 'results',
  shop: 'results',
  forecast: 'results',
  whatif: 'results',
  health: 'results',
  inbox: 'leads',
  autopilot: 'content',
};

export interface PostState {
  status: string;
  platform: string;
  scheduledFor: string;
}
export interface TodayInput {
  role: CustomerRole;
  today: string; // YYYY-MM-DD
  newLeads: Array<{ name: string; days: number }>;
  posts: PostState[];
  /** Connected networks. */
  links: Links;
  /** Messages without an answer. */
  inbox?: { open: number; urgent: number };
  /** Ideas of AI nobody looked at yet. */
  ideas?: number;
  /** Approved posts with a price that the own website no longer shows. */
  oldPrices?: number;
  findings: Finding[];
  /** Goals that are behind this month. Ideas that help them come first. */
  behind: GoalMetric[];
  actions: Array<{ id: string; findingKey: string; title: string; detail: string; section: Section }>;
}

const DAY = 86_400_000;
const dayOf = (p: PostState) => (/^\d{4}-\d{2}-\d{2}/.test(p.scheduledFor) ? p.scheduledFor.slice(0, 10) : null);

export const waitsForApproval = (p: PostState, today: string) => {
  const day = dayOf(p);
  const soon = new Date(Date.parse(today) + 7 * DAY).toISOString().slice(0, 10);
  return p.status === 'pending_review' || (p.status === 'draft' && day !== null && day >= today && day <= soon);
};
/** Approved and due, on a network this app cannot publish to by itself. */
export const waitsForPosting = (p: PostState, today: string, links: Links) => {
  const day = dayOf(p);
  return p.status === 'scheduled' && day !== null && day <= today && linkOf(links, p.platform) === undefined;
};

/** Already covered by a "now" task, or shown on the home page as a number. */
const COVERED = ['waiting-leads', 'failed-posts', 'behind:', 'radar:waiting_lead:', 'reviews:low'];
const isCovered = (key: string) => COVERED.some((c) => key.startsWith(c));

/** Closest to money first. Anything not listed comes last. */
const IDEA_ORDER = ['record-sales', 'radar:stuck_deal', 'spend-no-leads', 'experiment:use', 'page:no-requests', 'loyalty:late', 'email:open', 'radar:repeat_sale', 'reviews:', 'page:', 'loyalty:', 'email:', 'whatif:', 'journey:', 'attribution:', 'shop:', 'competitor:', 'radar:', 'forecast:goal', 'creative:', 'seo:', 'forecast:falling', 'experiment:'];
const orderOf = (key: string) => {
  const i = IDEA_ORDER.findIndex((p) => key.startsWith(p));
  return i === -1 ? IDEA_ORDER.length : i;
};
const MAX_IDEAS = 5;

export function buildTodayTasks(input: TodayInput): TodayTask[] {
  const { role, today, newLeads, posts, links, findings, behind, actions } = input;
  const can = (p: CustomerPermission) => roleCan(role, p);
  const count = (test: (p: PostState) => boolean) => posts.filter(test).length;
  const now: TodayTask[] = [];
  const add = (key: string, title: string, detail: string, section: Section) => now.push({ key, kind: 'now', title, detail, section });

  if (newLeads.length > 0 && can('leads')) {
    const [first] = [...newLeads].sort((a, b) => b.days - a.days);
    const wait = first.days === 0 ? 'came in today' : `has waited ${plural(first.days, 'day')}`;
    add('now:leads', newLeads.length === 1 ? `Answer ${first.name}` : `Answer ${newLeads.length} new leads`, newLeads.length === 1 ? `This lead ${wait}.` : `${first.name} ${wait}.`, 'leads');
  }
  if (input.inbox && can('leads')) {
    const { open, urgent } = input.inbox;
    if (urgent > 0) now.unshift({ key: 'now:urgent', kind: 'now', title: `Answer ${plural(urgent, 'urgent message')}`, detail: 'Someone has a problem that should not wait.', section: 'inbox' });
    else if (open > newLeads.length) add('now:inbox', `Answer ${plural(open, 'message')}`, 'An answer is already drafted for each one.', 'inbox');
  }
  const low = findings.find((f) => f.key === 'reviews:low');
  if (low && can('leads')) add('now:reviews', low.title, low.detail, low.section);
  const failed = count((p) => p.status === 'failed');
  if (failed > 0 && can('approve')) add('now:failed', `Fix ${plural(failed, 'post')} that did not publish`, 'The calendar shows the reason for each one.', 'calendar');
  for (const network of AUTO_NETWORKS) {
    const blocked = count((p) => p.platform === network && p.status === 'scheduled');
    if (links[network] === 'expired' && blocked > 0 && can('settings')) add(`now:${connectionKey(network)}`, `Connect ${network} again`, `The access has expired, so ${plural(blocked, 'planned post')} cannot go out.`, 'calendar');
  }
  if ((input.oldPrices ?? 0) > 0 && can('content')) add('now:prices', `Correct the price in ${plural(input.oldPrices!, 'approved post')}`, 'Your website shows another price now.', 'brand');
  // Due before the account was connected, or while the app was off for long. It may be out already, so a person decides.
  const missed = count((p) => p.status === 'scheduled' && goesOutAlone(links, p.platform) && dayOf(p) !== null && dayOf(p)! < today);
  if (missed > 0 && can('approve')) add('now:missed', `Look at ${plural(missed, 'post')} whose day has passed`, 'Press “Publish now”, or mark it as published if it is already out.', 'calendar');
  const byHand = count((p) => waitsForPosting(p, today, links));
  if (byHand > 0 && can('approve')) add('now:post', `Post ${plural(byHand, 'approved post')} yourself`, 'Open the calendar on your phone and press “Post it”.', 'calendar');
  const approve = count((p) => waitsForApproval(p, today));
  if (approve > 0 && can('approve')) add('now:approve', `Check and approve ${plural(approve, 'post')}`, 'Planned for the next 7 days, or sent to you for review.', 'calendar');

  if ((input.ideas ?? 0) > 0 && can('content')) add('now:ideas', `Look at ${plural(input.ideas!, 'new idea')} for posts`, 'AI prepared them from your topics and the news.', 'autopilot');

  const allowed = (section: Section) => can(SECTION_PERMISSION[section]);
  const chosen = can('results') ? actions.filter((a) => !isCovered(a.findingKey)).map((a): TodayTask => ({ key: a.findingKey, kind: 'chosen', title: a.title, detail: a.detail, section: a.section, actionId: a.id })) : [];

  const seen = new Set<string>();
  const ideas = findings
    .filter((f) => !isCovered(f.key) && allowed(f.section))
    .sort((a, b) => Number(behind.includes(b.goalMetric)) - Number(behind.includes(a.goalMetric)) || orderOf(a.key) - orderOf(b.key))
    .filter((f) => {
      const module = f.key.split(':')[0];
      return !seen.has(module) && seen.add(module);
    })
    .slice(0, MAX_IDEAS)
    .map((f): TodayTask => ({ key: f.key, kind: 'idea', title: f.title, detail: f.detail, section: f.section }));
  return [...now, ...chosen, ...ideas];
}

const MODULE_SECTION: Record<string, Section> = { page: 'pages', journey: 'journey', attribution: 'studio', email: 'email', loyalty: 'loyalty', reviews: 'reviews', shop: 'shop', seo: 'seo', competitor: 'competitors', creative: 'creative', experiment: 'experiments', forecast: 'forecast', whatif: 'whatif', radar: 'leads' };
/** Saved actions do not store their page, so it follows from the module that suggested them. */
export const sectionOfAction = (findingKey: string): Section => MODULE_SECTION[findingKey.split(':')[0]] ?? 'review';
