/**
 * Business health checks: pure rules over the shared business records.
 *
 * There is deliberately no overall score. Each check states its evidence and its rule, and says
 * "unknown" when the records cannot answer the question.
 */
import type { BusinessRecords, GoalMetric, Section } from './businessIntelligence.ts';

export type HealthStatus = 'good' | 'watch' | 'problem' | 'unknown';

export interface HealthCheck {
  key: string;
  label: string;
  goalMetric: GoalMetric;
  status: HealthStatus;
  evidence: string;
  rule: string;
  section: Section;
}

export interface HealthLimits {
  /** Days a new lead may wait for a first contact. */
  leadWaitDays: number;
  /** Days without a published post. */
  postGapDays: number;
}
export const DEFAULT_HEALTH_LIMITS: HealthLimits = { leadWaitDays: 3, postGapDays: 7 };
export const STUCK_DEAL_DAYS = 14;

const DAY = 86_400_000;
const round2 = (n: number) => Math.round(n * 100) / 100;
export const daysBetween = (from: Date, to: Date) => Math.floor((to.getTime() - from.getTime()) / DAY);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** When each lead last changed stage; leads that never moved count from the day they arrived. */
export function lastMovedAt(records: BusinessRecords): Map<string, Date> {
  const moved = new Map(records.leads.map((l) => [l.id, l.createdAt]));
  for (const e of records.stageEvents) {
    const current = moved.get(e.entityId);
    if (current && e.occurredAt > current) moved.set(e.entityId, e.occurredAt);
  }
  return moved;
}

const DEAL_STAGES = new Set(['qualified', 'proposal', 'negotiation']);

/** Deals in progress that have not changed stage for STUCK_DEAL_DAYS or more. */
export function findStuckDeals(records: BusinessRecords, now: Date) {
  const moved = lastMovedAt(records);
  return records.leads
    .filter((l) => DEAL_STAGES.has(l.pipelineStage))
    .map((lead) => ({ lead, days: daysBetween(moved.get(lead.id)!, now) }))
    .filter((d) => d.days >= STUCK_DEAL_DAYS);
}

export function findWaitingLeads(records: BusinessRecords, now: Date, leadWaitDays: number) {
  const moved = lastMovedAt(records);
  return records.leads
    .filter((l) => l.pipelineStage === 'new_lead')
    .map((lead) => ({ lead, days: daysBetween(moved.get(lead.id)!, now) }))
    .filter((d) => d.days >= leadWaitDays);
}

const trend = (now: number, before: number): { status: HealthStatus; change: number } => {
  const change = Math.round(((now - before) / before) * 100);
  return { change, status: change <= -30 ? 'problem' : change <= -10 ? 'watch' : 'good' };
};
const TREND_RULE = 'Watch: down 10% or more. Problem: down 30% or more.';

export function computeHealthChecks(
  records: BusinessRecords,
  /** Connected accounts that publish. */
  accounts: Array<{ name: string; expiresAt: Date }>,
  limits: HealthLimits,
  now: Date,
): HealthCheck[] {
  // Whole days, today included, so date-only sales and timestamps use the same windows.
  const dayAgo = (n: number) => new Date(now.getTime() - n * DAY).toISOString().slice(0, 10);
  const [today, recentFrom, earlierFrom] = [dayAgo(0), dayAgo(29), dayAgo(59)];
  const inRecent = (day: string) => day >= recentFrom && day <= today;
  const inEarlier = (day: string) => day >= earlierFrom && day < recentFrom;
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const checks: HealthCheck[] = [];

  {
    const net = (test: (day: string) => boolean) =>
      round2(records.transactions.filter((t) => test(t.occurredOn)).reduce((sum, t) => sum + (t.kind === 'refund' ? -t.amountUsd : t.amountUsd), 0));
    const base = { key: 'sales_trend', label: 'Sales', goalMetric: 'revenue' as const, section: 'review' as const, rule: `Last 30 days against the 30 days before. ${TREND_RULE}` };
    const hasHistory = records.transactions.some((t) => t.occurredOn <= earlierFrom);
    const [recent, earlier] = [net(inRecent), net(inEarlier)];
    if (!hasHistory || earlier <= 0) {
      checks.push({ ...base, status: 'unknown', evidence: hasHistory ? 'No sales in the earlier 30 days to compare with.' : 'Needs sales records going back 60 days.' });
    } else {
      const t = trend(recent, earlier);
      checks.push({ ...base, status: t.status, evidence: `$${recent} in the last 30 days, $${earlier} in the 30 days before (${t.change > 0 ? '+' : ''}${t.change}%).` });
    }
  }
  {
    const base = { key: 'lead_flow', label: 'New leads', goalMetric: 'new_leads' as const, section: 'leads' as const, rule: `Last 30 days against the 30 days before. ${TREND_RULE}` };
    const count = (test: (day: string) => boolean) => records.leads.filter((l) => !l.fromShop && test(iso(l.createdAt))).length;
    const [recent, earlier] = [count(inRecent), count(inEarlier)];
    if (earlier < 5 || !records.leads.some((l) => !l.fromShop && iso(l.createdAt) <= earlierFrom)) {
      checks.push({ ...base, status: 'unknown', evidence: 'Needs 60 days of history and at least 5 leads in the earlier 30 days.' });
    } else {
      const t = trend(recent, earlier);
      checks.push({ ...base, status: t.status, evidence: `${plural(recent, 'lead')} in the last 30 days, ${earlier} in the 30 days before (${t.change > 0 ? '+' : ''}${t.change}%).` });
    }
  }
  {
    const base = {
      key: 'lead_response',
      label: 'Answering new leads',
      goalMetric: 'new_customers' as const,
      section: 'leads' as const,
      rule: `Watch: a new lead waits ${plural(limits.leadWaitDays, 'day')}. Problem: ${plural(limits.leadWaitDays * 2, 'day')}.`,
    };
    const waiting = findWaitingLeads(records, now, limits.leadWaitDays);
    const longest = Math.max(0, ...waiting.map((w) => w.days));
    checks.push(
      records.leads.length === 0
        ? { ...base, status: 'unknown', evidence: 'No leads yet.' }
        : waiting.length === 0
          ? { ...base, status: 'good', evidence: 'No new lead is waiting too long.' }
          : {
              ...base,
              status: longest >= limits.leadWaitDays * 2 ? 'problem' : 'watch',
              evidence: `${plural(waiting.length, 'new lead is', 'new leads are')} waiting. The longest wait is ${plural(longest, 'day')}.`,
            },
    );
  }
  {
    const base = {
      key: 'deals_moving',
      label: 'Deals moving forward',
      goalMetric: 'new_customers' as const,
      section: 'leads' as const,
      rule: `Watch: a deal stays in one stage for ${STUCK_DEAL_DAYS} days. Problem: half of your deals do.`,
    };
    const deals = records.leads.filter((l) => DEAL_STAGES.has(l.pipelineStage)).length;
    const stuck = findStuckDeals(records, now).length;
    checks.push(
      deals === 0
        ? { ...base, status: 'unknown', evidence: 'No deals in progress.' }
        : stuck === 0
          ? { ...base, status: 'good', evidence: `${plural(deals, 'deal')} in progress, none stuck.` }
          : { ...base, status: stuck >= 2 && stuck * 2 >= deals ? 'problem' : 'watch', evidence: `${stuck} of ${plural(deals, 'deal')} did not move for ${STUCK_DEAL_DAYS} days or more.` },
    );
  }
  {
    const base = {
      key: 'posting_rhythm',
      label: 'Posting regularly',
      goalMetric: 'posts_published' as const,
      section: 'studio' as const,
      rule: `Watch: more than ${plural(limits.postGapDays, 'day')} without a post. Problem: more than ${limits.postGapDays * 2}.`,
    };
    const last = Math.max(0, ...records.posts.map((p) => p.publishedAt?.getTime() ?? 0));
    const gap = daysBetween(new Date(last), now);
    checks.push(
      last === 0
        ? { ...base, status: 'unknown', evidence: 'No published post is recorded yet.' }
        : { ...base, status: gap > limits.postGapDays * 2 ? 'problem' : gap > limits.postGapDays ? 'watch' : 'good', evidence: gap === 0 ? 'Last post: today.' : `Last post: ${plural(gap, 'day')} ago.` },
    );
  }
  {
    const base = { key: 'publishing', label: 'Publishing works', goalMetric: 'posts_published' as const, section: 'calendar' as const, rule: 'Problem: any post failed, or a connected account expired. Watch: one expires within 7 days.' };
    const failed = records.posts.filter((p) => p.status === 'failed').length;
    // The account that ends first decides.
    const [first] = [...accounts].sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime());
    const daysLeft = first ? (first.expiresAt.getTime() - now.getTime()) / DAY : null;
    checks.push(
      failed > 0
        ? { ...base, status: 'problem', evidence: `${plural(failed, 'post')} did not publish.` }
        : daysLeft === null
          ? { ...base, status: 'unknown', evidence: 'No account is connected.' }
          : daysLeft <= 0
            ? { ...base, status: 'problem', evidence: `The connection to ${first!.name} expired. Connect it again.` }
            : daysLeft <= 7
              ? { ...base, status: 'watch', evidence: `The connection to ${first!.name} expires in ${plural(Math.ceil(daysLeft), 'day')}.` }
              : { ...base, status: 'good', evidence: 'Your accounts are connected and no post failed.' },
    );
  }
  {
    const month = today.slice(0, 7);
    const base = { key: 'ad_results', label: 'Ad spend brings leads', goalMetric: 'new_leads' as const, section: 'roi' as const, rule: 'Problem: a campaign has spend but no leads this month. Uses the numbers you logged.' };
    const paid = records.campaigns.filter((c) => c.periodYm === month && c.adSpendUsd > 0);
    const empty = paid.filter((c) => c.leads === 0);
    checks.push(
      paid.length === 0
        ? { ...base, status: 'unknown', evidence: 'No ad spend logged this month.' }
        : empty.length > 0
          ? { ...base, status: 'problem', evidence: `${empty.length} of ${plural(paid.length, 'campaign')} spent $${round2(empty.reduce((s, c) => s + c.adSpendUsd, 0))} without a lead.` }
          : { ...base, status: 'good', evidence: `${plural(paid.length, 'campaign')} with spend, each with leads.` },
    );
  }
  return checks;
}

export interface HealthSnapshot {
  day: string;
  checks: Array<{ key: string; status: HealthStatus }>;
}
export interface HealthChange {
  day: string;
  key: string;
  from: HealthStatus;
  to: HealthStatus;
}

/** Status changes between saved daily checks (oldest first in, newest first out). */
export function findHealthChanges(snapshots: HealthSnapshot[]): HealthChange[] {
  const changes: HealthChange[] = [];
  for (let i = 1; i < snapshots.length; i++) {
    const before = new Map(snapshots[i - 1].checks.map((c) => [c.key, c.status]));
    for (const c of snapshots[i].checks) {
      const from = before.get(c.key);
      if (from && from !== c.status) changes.push({ day: snapshots[i].day, key: c.key, from, to: c.status });
    }
  }
  return changes.reverse();
}

const SEVERITY: Record<HealthStatus, number> = { unknown: 0, good: 0, watch: 1, problem: 2 };
export const gotWorse = (c: Pick<HealthChange, 'from' | 'to'>) => SEVERITY[c.to] > SEVERITY[c.from];
