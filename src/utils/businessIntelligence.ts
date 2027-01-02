import { findWaitingLeads, plural } from './businessHealth.ts';

/**
 * Business intelligence layer: pure calculations shared by all customer growth modules.
 *
 * Every number carries a `kind`, so the interface can never present a guess as a result:
 *  - actual:       counted from records of the month being viewed, while it is still running
 *  - historical:   counted from records of a finished month
 *  - estimate:     depends on a value somebody typed in as an expectation
 *  - projection:   calculated forward from actual results
 *  - illustrative: example data (never produced here)
 * `value: null` means "not known", which is different from 0.
 */
export type DataKind = 'actual' | 'historical' | 'estimate' | 'projection' | 'illustrative';
export const GOAL_METRICS = ['revenue', 'new_customers', 'new_leads', 'posts_published'] as const;
export type GoalMetric = (typeof GOAL_METRICS)[number];

export const GOAL_LABELS: Record<GoalMetric, string> = {
  revenue: 'Revenue',
  new_customers: 'New customers',
  new_leads: 'New leads',
  posts_published: 'Posts published',
};

export interface Metric {
  key: string;
  label: string;
  unit: 'usd' | 'count';
  value: number | null;
  previous: number | null;
  kind: DataKind;
  source: string;
  note?: string;
}

export interface ReportingPeriod {
  ym: string;
  start: Date;
  end: Date; // exclusive
  isClosed: boolean;
  daysTotal: number;
  /** Whole days finished so far; equals daysTotal once closed. */
  daysElapsed: number;
}

const DAY = 86_400_000;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** All modules report by calendar month in UTC. Returns null for malformed or future months. */
export function getReportingPeriod(ym: string, now: Date = new Date()): ReportingPeriod | null {
  const m = /^(20\d{2})-(0[1-9]|1[0-2])$/.exec(ym);
  if (!m) return null;
  const start = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
  if (start > now) return null;
  const end = new Date(Date.UTC(Number(m[1]), Number(m[2]), 1));
  const daysTotal = Math.round((end.getTime() - start.getTime()) / DAY);
  const isClosed = end <= now;
  return { ym, start, end, isClosed, daysTotal, daysElapsed: isClosed ? daysTotal : Math.floor((now.getTime() - start.getTime()) / DAY) };
}

export function shiftPeriod(ym: string, months: number): string {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + months, 1)).toISOString().slice(0, 7);
}

/** True for a real calendar date (rejects 2027-02-30) that is not in the future. */
export function isValidPastDate(value: string, now: Date = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  // One day of slack, so customers ahead of UTC can record today's sale.
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value && d.getTime() <= now.getTime() + DAY;
}

// ---- input records (already limited to one workspace) ----
export interface TransactionRow {
  clientId: string | null;
  kind: string;
  amountUsd: number;
  occurredOn: string;
}
export interface LeadRow {
  id: string;
  name: string;
  leadSource: string;
  pipelineStage: string;
  monthlyValueUsd: number;
  createdAt: Date;
  /** Added by an order import. Such buyers are customers, but were never leads. */
  fromShop?: boolean;
}
export interface StageEventRow {
  entityId: string;
  to: string;
  occurredAt: Date;
}
export interface PostRow {
  status: string;
  createdAt: Date;
  publishedAt: Date | null;
}
export interface CampaignRow {
  campaignName: string;
  periodYm: string;
  adSpendUsd: number;
  leads: number;
}
export interface BusinessRecords {
  transactions: TransactionRow[];
  leads: LeadRow[];
  stageEvents: StageEventRow[];
  posts: PostRow[];
  campaigns: CampaignRow[];
}

const within = (d: Date | null, p: ReportingPeriod) => d !== null && d >= p.start && d < p.end;
const signed = (t: TransactionRow) => (t.kind === 'refund' ? -t.amountUsd : t.amountUsd);

export function countsFor(records: BusinessRecords, period: ReportingPeriod): Record<GoalMetric, number | null> & { spend: number | null } {
  const tx = records.transactions.filter((t) => t.occurredOn.startsWith(period.ym));
  const stillWon = new Set(records.leads.filter((l) => l.pipelineStage === 'won').map((l) => l.id));
  const won = new Set(
    records.stageEvents.filter((e) => e.to === 'won' && within(e.occurredAt, period) && stillWon.has(e.entityId)).map((e) => e.entityId),
  );
  // Before the first recorded stage change we cannot tell "none won" from "not recorded". Imported orders say nothing about leads.
  const buyers = new Set(records.leads.filter((l) => l.fromShop).map((l) => l.id));
  const firstEvent = records.stageEvents.reduce((min, e) => (buyers.has(e.entityId) ? min : Math.min(min, e.occurredAt.getTime())), Infinity);
  const spendRows = records.campaigns.filter((c) => c.periodYm === period.ym);
  return {
    revenue: tx.length > 0 ? round2(tx.reduce((sum, t) => sum + signed(t), 0)) : null,
    new_customers: won.size > 0 || firstEvent < period.end.getTime() ? won.size : null,
    new_leads: records.leads.filter((l) => !l.fromShop && within(l.createdAt, period)).length,
    posts_published: records.posts.filter((p) => within(p.publishedAt, period)).length,
    spend: spendRows.length > 0 ? round2(spendRows.reduce((sum, c) => sum + c.adSpendUsd, 0)) : null,
  };
}

export interface TrendPoint {
  ym: string;
  /** null: nothing was recorded for this month, which is not the same as 0. */
  value: number | null;
  /** The month is not over. */
  open: boolean;
}
export type Trend = Record<'revenue' | 'new_customers' | 'new_leads', TrendPoint[]>;

/** The last months up to this one, oldest first. */
export function computeTrend(records: BusinessRecords, ym: string, now: Date, months = 6): Trend {
  const firstLead = Math.min(...records.leads.map((l) => l.createdAt.getTime()));
  const counted = Array.from({ length: months }, (_, i) => getReportingPeriod(shiftPeriod(ym, i - months + 1), now)).filter((p) => p !== null).map((period) => {
    const c = countsFor(records, period);
    return { period, revenue: c.revenue, new_customers: c.new_customers, new_leads: firstLead < period.end.getTime() ? c.new_leads : null };
  });
  const line = (key: keyof Trend) => counted.map((c) => ({ ym: c.period.ym, value: c[key], open: !c.period.isClosed }));
  return { revenue: line('revenue'), new_customers: line('new_customers'), new_leads: line('new_leads') };
}

const OPEN_STAGES = new Set(['new_lead', 'contacted', 'qualified', 'proposal', 'negotiation']);

/** Open leads per stage, in the order a deal moves, as it stands now. */
export function computePipeline(records: BusinessRecords) {
  const open = records.leads.filter((l) => OPEN_STAGES.has(l.pipelineStage));
  return [...OPEN_STAGES].map((stage) => {
    const leads = open.filter((l) => l.pipelineStage === stage);
    return { stage, leads: leads.length, valueUsd: round2(leads.reduce((sum, l) => sum + l.monthlyValueUsd, 0)) };
  });
}

/** Last month up to the same day and hour, because a month that is not over cannot be compared with a full one. */
export function computeSameDaysBefore(records: BusinessRecords, now: Date): Record<GoalMetric, number | null> {
  const ym = shiftPeriod(now.toISOString().slice(0, 7), -1);
  const full = getReportingPeriod(ym, now)!;
  const day = Math.min(now.getUTCDate(), full.daysTotal);
  const end = new Date(Math.min(full.end.getTime(), full.start.getTime() + (now.getTime() - Date.parse(`${now.toISOString().slice(0, 7)}-01T00:00:00Z`))));
  const lastDay = `${ym}-${String(day).padStart(2, '0')}`;
  const part = countsFor({ ...records, transactions: records.transactions.filter((t) => t.occurredOn <= lastDay) }, { ...full, end });
  const whole = countsFor(records, full);
  // Sales came later that month: the answer for these days is 0, not "not recorded".
  return { revenue: part.revenue ?? (whole.revenue === null ? null : 0), new_customers: part.new_customers, new_leads: part.new_leads, posts_published: part.posts_published };
}

export function computeMetrics(records: BusinessRecords, period: ReportingPeriod, previous: ReportingPeriod | null): Metric[] {
  const now = countsFor(records, period);
  const before = previous ? countsFor(records, previous) : null;
  const kind: DataKind = period.isClosed ? 'historical' : 'actual';
  const make = (key: GoalMetric, unit: Metric['unit'], source: string, missing?: string): Metric => ({
    key,
    label: GOAL_LABELS[key],
    unit,
    value: now[key],
    previous: before?.[key] ?? null,
    kind,
    source,
    ...(now[key] === null && missing ? { note: missing } : {}),
  });

  const metrics: Metric[] = [
    make('revenue', 'usd', 'Sales you recorded, minus refunds', 'No sales recorded for this month'),
    make('new_customers', 'count', 'Leads moved to Won, and first imported orders of new buyers', 'No lead has been moved to Won since tracking began'),
    make('new_leads', 'count', 'Leads inbox'),
    make('posts_published', 'count', 'Content calendar'),
    {
      key: 'ad_spend',
      label: 'Ad spend',
      unit: 'usd',
      value: now.spend,
      previous: before?.spend ?? null,
      kind,
      source: 'Spend you logged in Campaigns & ROI',
      ...(now.spend === null ? { note: 'No campaigns logged for this month' } : {}),
    },
  ];
  if (!period.isClosed) {
    // The pipeline is only known as it stands today, so it is not shown for past months.
    const open = records.leads.filter((l) => OPEN_STAGES.has(l.pipelineStage));
    const valued = open.filter((l) => l.monthlyValueUsd > 0);
    metrics.push({
      key: 'open_pipeline',
      label: 'Open pipeline',
      unit: 'usd',
      value: valued.length > 0 ? round2(valued.reduce((sum, l) => sum + l.monthlyValueUsd, 0)) : null,
      previous: null,
      kind: 'estimate',
      source: `Values you expect from ${valued.length} of ${open.length} open leads`,
      ...(valued.length === 0 ? { note: 'No open lead has an expected value' } : {}),
    });
  }
  return metrics;
}

export const MIN_DAYS_FOR_PROJECTION = 7;

export interface GoalProgress {
  id: string;
  metric: GoalMetric;
  label: string;
  unit: Metric['unit'];
  target: number;
  actual: number | null;
  pct: number | null;
  status: 'no_data' | 'reached' | 'on_track' | 'behind' | 'missed' | 'too_early';
  /** Month-end value if the rest of the month continues at the same daily rate. */
  projection: number | null;
}

export function evaluateGoals(
  goals: Array<{ id: string; metric: string; targetValue: number }>,
  metrics: Metric[],
  period: ReportingPeriod,
): GoalProgress[] {
  return goals.flatMap((g) => {
    const metric = metrics.find((m) => m.key === g.metric);
    if (!metric || !(GOAL_METRICS as readonly string[]).includes(g.metric)) return [];
    const actual = metric.value;
    const canProject = !period.isClosed && actual !== null && period.daysElapsed >= MIN_DAYS_FOR_PROJECTION;
    const raw = canProject ? (actual / period.daysElapsed) * period.daysTotal : null;
    const projection = raw === null ? null : metric.unit === 'usd' ? round2(raw) : Math.round(raw);
    const status: GoalProgress['status'] =
      actual === null
        ? 'no_data'
        : actual >= g.targetValue
          ? 'reached'
          : period.isClosed
            ? 'missed'
            : projection === null
              ? 'too_early'
              : projection >= g.targetValue
                ? 'on_track'
                : 'behind';
    return [
      {
        id: g.id,
        metric: g.metric as GoalMetric,
        label: metric.label,
        unit: metric.unit,
        target: g.targetValue,
        actual,
        pct: actual === null ? null : Math.max(0, Math.round((actual / g.targetValue) * 100)),
        status,
        projection,
      },
    ];
  });
}

export interface Contribution {
  source: string;
  leads: number;
  revenueUsd: number;
}

/**
 * Which channels the month's leads and recorded sales came from. This shows where customers
 * came from, not proof that a channel caused the sale. Sales with no linked lead stay visible.
 */
export function computeContributions(records: BusinessRecords, period: ReportingPeriod): Contribution[] {
  const sourceOf = new Map(records.leads.map((l) => [l.id, l.leadSource || 'Unknown']));
  const out = new Map<string, Contribution>();
  const get = (source: string) => {
    const row = out.get(source) ?? { source, leads: 0, revenueUsd: 0 };
    out.set(source, row);
    return row;
  };
  for (const l of records.leads) if (!l.fromShop && within(l.createdAt, period)) get(l.leadSource || 'Unknown').leads += 1;
  for (const t of records.transactions) {
    if (!t.occurredOn.startsWith(period.ym)) continue;
    const row = get((t.clientId && sourceOf.get(t.clientId)) || 'Not linked to a lead');
    row.revenueUsd = round2(row.revenueUsd + signed(t));
  }
  return [...out.values()].sort((a, b) => b.revenueUsd - a.revenueUsd || b.leads - a.leads);
}

/** Pages a suggestion can lead to. */
export type Section = 'leads' | 'calendar' | 'roi' | 'studio' | 'review' | 'pages' | 'journey' | 'email' | 'loyalty' | 'reviews' | 'shop' | 'seo' | 'competitors' | 'creative' | 'brand' | 'experiments' | 'forecast' | 'health' | 'whatif' | 'inbox' | 'autopilot';

export interface Finding {
  key: string;
  goalMetric: GoalMetric;
  title: string;
  detail: string;
  section: Section;
}

/** Rule-based observations. Each one states the records it is based on. */
export function buildFindings(records: BusinessRecords, period: ReportingPeriod, metrics: Metric[], goals: GoalProgress[], now: Date, leadWaitDays: number): Finding[] {
  const findings: Finding[] = [];
  const value = (key: string) => metrics.find((m) => m.key === key)?.value ?? null;

  for (const c of records.campaigns.filter((x) => x.periodYm === period.ym && x.adSpendUsd > 0 && x.leads === 0)) {
    findings.push({
      key: `spend-no-leads:${c.campaignName}`.slice(0, 200),
      goalMetric: 'new_leads',
      title: `Check "${c.campaignName}": it has spend but no leads`,
      detail: `You logged $${c.adSpendUsd} of spend and 0 leads for this campaign in ${period.ym}.`,
      section: 'roi',
    });
  }
  if (value('revenue') === null && (value('new_customers') ?? 0) > 0) {
    findings.push({
      key: 'record-sales',
      goalMetric: 'revenue',
      title: 'Record the sales from your new customers',
      detail: `${plural(value('new_customers')!, 'lead was', 'leads were')} won in ${period.ym}, but no sale is recorded.`,
      section: 'review',
    });
  }
  for (const g of goals.filter((x) => x.status === 'behind')) {
    const fmt = (n: number) => (g.unit === 'usd' ? `$${n}` : String(n));
    findings.push({
      key: `behind:${g.metric}`,
      goalMetric: g.metric,
      title: `${g.label} is behind its goal`,
      detail: `${fmt(g.actual!)} after ${plural(period.daysElapsed, 'day')}. At this rate the month ends near ${fmt(g.projection!)}, below the goal of ${fmt(g.target)}.`,
      section: g.metric === 'posts_published' ? 'studio' : g.metric === 'revenue' ? 'review' : 'leads',
    });
  }

  // The rest describe the situation today, so they do not belong in a past month's review.
  if (!period.isClosed) {
    const waiting = findWaitingLeads(records, now, leadWaitDays).map((w) => w.lead);
    if (waiting.length > 0) {
      findings.push({
        key: 'waiting-leads',
        goalMetric: 'new_customers',
        title: `Contact ${plural(waiting.length, 'waiting lead')}`,
        detail: `Still marked "New" after ${plural(leadWaitDays, 'day')} or more: ${waiting.slice(0, 3).map((l) => l.name).join(', ')}${waiting.length > 3 ? ` and ${waiting.length - 3} more` : ''}.`,
        section: 'leads',
      });
    }
    const failed = records.posts.filter((p) => p.status === 'failed').length;
    if (failed > 0) {
      findings.push({ key: 'failed-posts', goalMetric: 'posts_published', title: `Fix ${plural(failed, 'post')} that did not publish`, detail: 'Open the calendar to see the reason for each one.', section: 'calendar' });
    }
    const drafts = records.posts.filter((p) => p.status === 'draft' || p.status === 'pending_review').length;
    if (drafts > 0) {
      findings.push({ key: 'waiting-drafts', goalMetric: 'posts_published', title: `Review ${plural(drafts, 'draft')} waiting for approval`, detail: 'Drafts are never published until someone approves them.', section: 'calendar' });
    }
  }
  return findings;
}

const formatValue = (m: Pick<Metric, 'unit' | 'value'>) => (m.value === null ? 'not recorded' : m.unit === 'usd' ? `$${m.value}` : String(m.value));

/** Plain summary used when AI is unavailable or its text fails the fact check. */
export function buildRuleSummary(period: ReportingPeriod, metrics: Metric[], goals: GoalProgress[]): string {
  const lines = [period.isClosed ? `Results for ${period.ym}.` : `Results so far for ${period.ym} (${period.daysElapsed} of ${period.daysTotal} days).`];
  for (const m of metrics.filter((x) => x.kind !== 'estimate')) {
    const change = m.value !== null && m.previous !== null ? ` (previous month: ${formatValue({ unit: m.unit, value: m.previous })})` : '';
    lines.push(`${m.label}: ${formatValue(m)}${change}.`);
  }
  const reached = goals.filter((g) => g.status === 'reached').length;
  lines.push(goals.length > 0 ? `Goals reached: ${reached} of ${goals.length}.` : 'No goals are set for this month.');
  return lines.join('\n');
}

/**
 * Guards against invented figures: every number in AI text must already appear in the facts.
 * Digits are compared by value, so "$1,200" matches 1200.
 */
export function usesOnlyKnownNumbers(text: string, facts: string): boolean {
  const numbers = (s: string) => (s.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15)).match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, '')));
  const known = new Set(numbers(facts));
  return numbers(text).every((n) => known.has(n));
}
