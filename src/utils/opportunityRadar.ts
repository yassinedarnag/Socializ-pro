/**
 * Growth opportunities found in the customer's own records. Pure rules, no predictions.
 * `estimateUsd` is only ever a value the customer typed on a lead, and is null otherwise.
 */
import type { BusinessRecords, GoalMetric, Section, TransactionRow } from './businessIntelligence.ts';
import { STUCK_DEAL_DAYS, daysBetween, findStuckDeals, findWaitingLeads, lastMovedAt, plural } from './businessHealth.ts';

export type OpportunityKind = 'waiting_lead' | 'stuck_deal' | 'repeat_sale' | 'lost_deal' | 'best_source' | 'best_campaign';

export interface Opportunity {
  key: string;
  kind: OpportunityKind;
  goalMetric: GoalMetric;
  title: string;
  evidence: string;
  estimateUsd: number | null;
  clientId: string | null;
  section: Section;
}

export const REPEAT_SALE_DAYS = 60;
export const LOST_DEAL_DAYS = 90;
const SOURCE_WINDOW_DAYS = 180;
const MIN_CLOSED_LEADS = 5;
const MIN_CAMPAIGN_LEADS = 5;

const signed = (t: TransactionRow) => (t.kind === 'refund' ? -t.amountUsd : t.amountUsd);
const round2 = (n: number) => Math.round(n * 100) / 100;

// Most time-sensitive first. Within a kind, the largest expected value comes first.
const ORDER: OpportunityKind[] = ['waiting_lead', 'stuck_deal', 'repeat_sale', 'best_source', 'best_campaign', 'lost_deal'];

export function findOpportunities(records: BusinessRecords, now: Date, leadWaitDays: number): Opportunity[] {
  const out: Opportunity[] = [];
  const value = (n: number) => (n > 0 ? n : null);

  for (const { lead, days } of findWaitingLeads(records, now, leadWaitDays)) {
    out.push({
      key: `radar:waiting_lead:${lead.id}`,
      kind: 'waiting_lead',
      goalMetric: 'new_customers',
      title: `Contact ${lead.name}`,
      evidence: `New lead from ${lead.leadSource}, waiting for ${plural(days, 'day')}.`,
      estimateUsd: value(lead.monthlyValueUsd),
      clientId: lead.id,
      section: 'leads',
    });
  }
  for (const { lead, days } of findStuckDeals(records, now)) {
    out.push({
      key: `radar:stuck_deal:${lead.id}`,
      kind: 'stuck_deal',
      goalMetric: 'new_customers',
      title: `Move the deal with ${lead.name} forward`,
      evidence: `In "${lead.pipelineStage}" for ${plural(days, 'day')} (limit: ${STUCK_DEAL_DAYS}).`,
      estimateUsd: value(lead.monthlyValueUsd),
      clientId: lead.id,
      section: 'leads',
    });
  }

  const today = now.toISOString().slice(0, 10);
  const moved = lastMovedAt(records);
  const salesOf = new Map<string, TransactionRow[]>();
  for (const t of records.transactions) if (t.clientId) salesOf.set(t.clientId, [...(salesOf.get(t.clientId) ?? []), t]);
  for (const lead of records.leads) {
    const sales = salesOf.get(lead.id) ?? [];
    const total = round2(sales.reduce((sum, t) => sum + signed(t), 0));
    if (lead.pipelineStage === 'won' && total > 0) {
      const last = sales.filter((t) => t.kind === 'sale').map((t) => t.occurredOn).sort().at(-1)!;
      const days = daysBetween(new Date(last), new Date(today));
      if (days >= REPEAT_SALE_DAYS) {
        out.push({
          key: `radar:repeat_sale:${lead.id}`,
          kind: 'repeat_sale',
          goalMetric: 'revenue',
          title: `Offer ${lead.name} something new`,
          evidence: `Bought for $${total} in total. The last sale was ${days} days ago.`,
          estimateUsd: null,
          clientId: lead.id,
          section: 'leads',
        });
      }
    }
    // Only with a recorded date: a lead marked lost before tracking began has no known date.
    const lostOn = records.stageEvents.some((e) => e.entityId === lead.id && e.to === 'lost') ? moved.get(lead.id)! : null;
    if (lead.pipelineStage === 'lost' && lostOn && daysBetween(lostOn, now) >= LOST_DEAL_DAYS) {
      out.push({
        key: `radar:lost_deal:${lead.id}`,
        kind: 'lost_deal',
        goalMetric: 'new_customers',
        title: `Ask ${lead.name} if things changed`,
        evidence: `Marked lost ${daysBetween(lostOn, now)} days ago.`,
        estimateUsd: value(lead.monthlyValueUsd),
        clientId: lead.id,
        section: 'leads',
      });
    }
  }

  // Best lead source: needs two sources with enough finished deals, and a clear gap.
  const sources = new Map<string, { won: number; closed: number }>();
  for (const l of records.leads) {
    if (l.fromShop || !['won', 'lost'].includes(l.pipelineStage) || daysBetween(l.createdAt, now) > SOURCE_WINDOW_DAYS) continue;
    const s = sources.get(l.leadSource) ?? { won: 0, closed: 0 };
    s.closed += 1;
    if (l.pipelineStage === 'won') s.won += 1;
    sources.set(l.leadSource, s);
  }
  const ranked = [...sources].filter(([, s]) => s.closed >= MIN_CLOSED_LEADS).sort(([, a], [, b]) => b.won / b.closed - a.won / a.closed);
  if (ranked.length >= 2) {
    const [[name, best], [nextName, next]] = ranked;
    if (best.won / best.closed - next.won / next.closed >= 0.2) {
      out.push({
        key: `radar:best_source:${name}`.slice(0, 200),
        kind: 'best_source',
        goalMetric: 'new_customers',
        title: `Get more leads from ${name}`,
        evidence: `${best.won} of ${best.closed} finished deals from ${name} were won. Next best is ${nextName}: ${next.won} of ${next.closed}. Small numbers can mislead.`,
        estimateUsd: null,
        clientId: null,
        section: 'studio',
      });
    }
  }

  // Cheapest campaign over this month and the two before it.
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1)).toISOString().slice(0, 7);
  const campaigns = new Map<string, { spend: number; leads: number }>();
  for (const c of records.campaigns) {
    if (c.periodYm < from || c.periodYm > today.slice(0, 7) || c.adSpendUsd <= 0) continue;
    const row = campaigns.get(c.campaignName) ?? { spend: 0, leads: 0 };
    row.spend += c.adSpendUsd;
    row.leads += c.leads;
    campaigns.set(c.campaignName, row);
  }
  const byCost = [...campaigns].filter(([, c]) => c.leads >= MIN_CAMPAIGN_LEADS).sort(([, a], [, b]) => a.spend / a.leads - b.spend / b.leads);
  if (byCost.length >= 2) {
    const cost = (c: { spend: number; leads: number }) => round2(c.spend / c.leads);
    const [[name, best], [nextName, next]] = byCost;
    if (cost(best) <= cost(next) * 0.7) {
      out.push({
        key: `radar:best_campaign:${name}`.slice(0, 200),
        kind: 'best_campaign',
        goalMetric: 'new_leads',
        title: `Consider more budget for "${name}"`,
        evidence: `$${cost(best)} per lead since ${from}. Next best is "${nextName}" at $${cost(next)}. Based on the numbers you logged.`,
        estimateUsd: null,
        clientId: null,
        section: 'roi',
      });
    }
  }

  return out.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || (b.estimateUsd ?? 0) - (a.estimateUsd ?? 0) || a.key.localeCompare(b.key));
}

export interface ActionOutcome {
  /** Latest pipeline stage reached after the action was added, if it changed. */
  movedTo: string | null;
  /** Net sales to this customer that both happened and were recorded after the action was added. */
  salesUsd: number | null;
}

/** What happened with the customer afterwards. It follows the action in time; it does not prove cause. */
export function measureOutcome(
  action: { clientId: string | null; createdAt: Date },
  records: Pick<BusinessRecords, 'stageEvents'> & { transactions: Array<TransactionRow & { createdAt: Date }> },
): ActionOutcome | null {
  if (!action.clientId) return null;
  const moves = records.stageEvents
    .filter((e) => e.entityId === action.clientId && e.occurredAt > action.createdAt)
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  const day = action.createdAt.toISOString().slice(0, 10);
  const sales = records.transactions.filter((t) => t.clientId === action.clientId && t.createdAt > action.createdAt && t.occurredOn >= day);
  return { movedTo: moves.at(-1)?.to ?? null, salesUsd: sales.length > 0 ? round2(sales.reduce((sum, t) => sum + signed(t), 0)) : null };
}
