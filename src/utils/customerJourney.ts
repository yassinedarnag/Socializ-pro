/** Customer journeys: how far a month's leads got, and everything recorded about one customer. */
import type { Finding, LeadRow, ReportingPeriod, StageEventRow, TransactionRow } from './businessIntelligence.ts';
import { plural } from './businessHealth.ts';

const RANK: Record<string, number> = { new_lead: 0, contacted: 1, qualified: 2, proposal: 3, negotiation: 3, won: 4 };
const STEPS = ['Became a lead', 'Contacted', 'Qualified', 'Offer made', 'Won', 'Sale recorded'] as const;

export interface JourneyStep {
  label: string;
  count: number;
  /** Share of all leads of the month, 0–100. Null without leads. */
  pct: number | null;
  /** Middle number of days from becoming a lead to this step. Null when no dates are recorded. */
  medianDays: number | null;
}
export interface JourneyMap {
  steps: JourneyStep[];
  lost: number;
  /** Still open: they can move further, so this month's numbers can still grow. */
  open: number;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Follows the leads that arrived in one month. A lead that skipped a step counts as having passed it. */
export function computeJourneyMap(records: { leads: LeadRow[]; stageEvents: StageEventRow[]; transactions: TransactionRow[] }, period: ReportingPeriod): JourneyMap {
  const cohort = records.leads.filter((l) => !l.fromShop && l.createdAt >= period.start && l.createdAt < period.end);
  const days: number[][] = STEPS.map(() => []);
  const counts = STEPS.map(() => 0);
  const buyers = new Set(records.transactions.filter((t) => t.kind === 'sale' && t.clientId).map((t) => t.clientId));
  for (const lead of cohort) {
    const events = records.stageEvents.filter((e) => e.entityId === lead.id && e.to in RANK);
    const hasSale = buyers.has(lead.id);
    // "Won" by mistake and then moved back does not count as won. Earlier steps did happen.
    const isWon = lead.pipelineStage === 'won' || hasSale;
    const reached = isWon ? RANK.won : Math.max(RANK[lead.pipelineStage] ?? 0, ...events.map((e) => RANK[e.to]).filter((r) => r < RANK.won));
    for (let step = 0; step <= reached; step += 1) {
      counts[step] += 1;
      const at = step === 0 ? null : events.filter((e) => RANK[e.to] === step).map((e) => e.occurredAt.getTime());
      if (at && at.length > 0) days[step].push(Math.max(0, (Math.min(...at) - lead.createdAt.getTime()) / 86_400_000));
    }
    if (hasSale) counts[5] += 1;
  }
  return {
    steps: STEPS.map((label, i) => {
      const m = median(days[i]);
      return { label, count: counts[i], pct: cohort.length > 0 ? Math.round((counts[i] / cohort.length) * 100) : null, medianDays: m === null ? null : Math.round(m * 10) / 10 };
    }),
    lost: cohort.filter((l) => l.pipelineStage === 'lost').length,
    open: cohort.filter((l) => l.pipelineStage !== 'lost' && l.pipelineStage !== 'won').length,
  };
}

const MIN_LEADS_FOR_ADVICE = 5;
const STEP_ADVICE = ['', 'Contact them, or mark them as contacted.', 'Ask what they need and mark who fits.', 'Send an offer to the ones that fit.', 'Follow up on your open offers.', 'Record the sale, so you see what your marketing brings in.'];

/** The step where most of the month's leads stopped so far. */
export function findBiggestDrop(map: JourneyMap, period: ReportingPeriod): Finding | null {
  const total = map.steps[0].count;
  if (total < MIN_LEADS_FOR_ADVICE) return null;
  let worst = 1;
  for (let i = 2; i < map.steps.length; i += 1) {
    if (map.steps[i - 1].count - map.steps[i].count > map.steps[worst - 1].count - map.steps[worst].count) worst = i;
  }
  const lost = map.steps[worst - 1].count - map.steps[worst].count;
  if (lost === 0) return null;
  return {
    key: `journey:${period.ym}:${worst}`,
    goalMetric: worst === 5 ? 'revenue' : 'new_customers',
    title: `${plural(lost, 'lead')} did not get to "${map.steps[worst].label}" yet`,
    detail: `Of ${total} leads in ${period.ym}, ${map.steps[worst - 1].count} got to "${map.steps[worst - 1].label}" and ${map.steps[worst].count} to "${map.steps[worst].label}". ${STEP_ADVICE[worst]}`,
    section: worst === 5 ? 'review' : 'leads',
  };
}

/** A post in a few words, without links. */
export const postLabel = (caption: string, max = 80) => caption.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

export interface TimelineEntry {
  at: string;
  /** Sales have a date but no time. */
  dateOnly: boolean;
  title: string;
  detail: string;
}

const STAGE_NAMES: Record<string, string> = { new_lead: 'New', contacted: 'Contacted', qualified: 'Qualified', proposal: 'Proposal', negotiation: 'Negotiation', won: 'Won', lost: 'Lost' };

export function buildTimeline(input: {
  lead: { createdAt: Date; leadSource: string };
  forms: Array<{ at: Date; channel: string; campaign: string; pageName: string | null; postCaption: string | null }>;
  events: Array<{ type: string; at: Date; properties: Record<string, string | number> }>;
  emails?: Array<{ at: Date; name: string }>;
  transactions: Array<{ kind: string; amountUsd: number; occurredOn: string; description: string }>;
}): TimelineEntry[] {
  const entries: Array<TimelineEntry & { sort: number }> = [];
  const push = (at: Date, title: string, detail = '', dateOnly = false) =>
    // Things dated only by day go after what happened during that day.
    entries.push({ at: dateOnly ? at.toISOString().slice(0, 10) : at.toISOString(), dateOnly, title, detail, sort: at.getTime() + (dateOnly ? 86_399_999 : 0) });

  if (input.forms.length === 0) push(input.lead.createdAt, 'Added as a lead', `Source written on the lead: ${input.lead.leadSource || 'none'}`);
  for (const f of input.forms) {
    const from = [`Came from ${f.channel}`, f.campaign && `campaign "${f.campaign}"`, f.postCaption && `your post "${postLabel(f.postCaption, 60)}"`].filter(Boolean).join(', ');
    push(f.at, f.pageName ? `Sent the form on "${f.pageName}"` : 'Sent your contact form', from);
  }
  for (const e of input.events) {
    if (e.type === 'lead.stage_changed') push(e.at, `Moved to ${STAGE_NAMES[String(e.properties.to)] ?? e.properties.to}`, `From ${STAGE_NAMES[String(e.properties.from)] ?? e.properties.from}`);
    if (e.type === 'lead.returned') push(e.at, 'Wrote again', String(e.properties.message ?? ''));
    if (e.type === 'loyalty.redeemed') push(e.at, `Got the reward "${e.properties.reward}"`, `For ${e.properties.points} points`);
    if (e.type === 'review.asked') push(e.at, 'Was asked for a review', e.properties.via === 'email' ? 'By email' : 'With a copied link');
    if (e.type === 'review.received') push(e.at, `Gave you ${e.properties.rating} of 5 stars`);
    if (e.type === 'email.subscribed') push(e.at, 'Agreed to marketing emails');
    if (e.type === 'email.unsubscribed') push(e.at, 'Stopped marketing emails');
  }
  for (const m of input.emails ?? []) push(m.at, `Was sent the email "${m.name}"`);
  for (const t of input.transactions) {
    push(new Date(`${t.occurredOn}T00:00:00Z`), `${t.kind === 'refund' ? 'Refund' : 'Sale'} of $${t.amountUsd}`, t.description, true);
  }
  return entries.sort((a, b) => a.sort - b.sort).map(({ sort: _sort, ...e }) => e);
}
