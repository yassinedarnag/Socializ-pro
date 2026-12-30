/**
 * Marketing attribution: which channels, campaigns and posts came before leads and recorded sales.
 * It shows what a customer touched before buying. It does not prove that this caused the sale.
 */
import type { BusinessRecords, ReportingPeriod } from './businessIntelligence.ts';

export const ATTRIBUTION_MODELS = ['first', 'last', 'even'] as const;
export type AttributionModel = (typeof ATTRIBUTION_MODELS)[number];

const CHANNELS: Array<[RegExp, string]> = [
  [/^(linkedin|lnkd)/, 'LinkedIn'],
  [/^(instagram|ig$)/, 'Instagram'],
  [/^(facebook|fb$|fb\.|meta$)/, 'Facebook'],
  [/^(tiktok)/, 'TikTok'],
  [/^(twitter|x$|x\.com|t\.co$)/, 'X'],
  [/^(youtube|youtu\.be)/, 'YouTube'],
  [/^(google)/, 'Google'],
  [/^(bing)/, 'Bing'],
  [/^(whatsapp|wa\.me)/, 'WhatsApp'],
  [/^(email|newsletter|mail)/, 'Email'],
];

/** One name per channel, however it was written: "ig", "Instagram" and "l.instagram.com" are the same. */
export function normalizeChannel(source: string): string {
  const s = source.trim().toLowerCase().replace(/^(www|l|lm|m|out)\./, '');
  if (!s) return 'Direct';
  return CHANNELS.find(([re]) => re.test(s))?.[1] ?? source.trim().slice(0, 60);
}

/** The same form as the tracked links use, so "Spring Sale!" matches "spring-sale". */
export const campaignKey = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .slice(0, 60)
    .replace(/^-|-$/g, '');

export interface VisitSource {
  channel: string;
  medium: string;
  campaign: string;
  /** From a link in one of the customer's own posts; still has to be looked up. */
  postId: string | null;
}

/** Works out where a visitor came from: the link's own labels first, then the site that sent them. */
export function parseVisitSource(query: string, referrer: string, ownHost: string): VisitSource {
  const q = new URLSearchParams(query.slice(0, 1000));
  let host = '';
  try {
    host = new URL(referrer).hostname;
  } catch {
    // No referrer: the address was typed in, or the app that opened the link did not say.
  }
  if (host === ownHost) host = '';
  const postId = q.get('post') ?? '';
  return {
    channel: normalizeChannel(q.get('utm_source') || host),
    // Google and Microsoft mark clicks on ads themselves, also when the link has no labels.
    medium: (q.get('utm_medium') || (['gclid', 'gbraid', 'wbraid', 'msclkid'].some((k) => q.has(k)) ? 'cpc' : '')).trim().toLowerCase().slice(0, 40),
    campaign: campaignKey(q.get('utm_campaign') ?? ''),
    postId: /^pst-[a-zA-Z0-9_-]{3,40}$/.test(postId) ? postId : null,
  };
}

/** A visit that ended with someone sending a form. */
export interface Touch {
  clientId: string;
  channel: string;
  campaign: string;
  postId: string | null;
  at: Date;
}
export interface VisitCount {
  channel: string;
  campaign: string;
  postId: string | null;
  visits: number;
}

export interface AttributionRow {
  key: string;
  visits: number;
  leads: number;
  revenueUsd: number;
}
export interface CampaignAttribution extends AttributionRow {
  spendUsd: number | null;
  costPerLeadUsd: number | null;
  /** Revenue divided by spend. Null without logged spend. */
  returnOnSpend: number | null;
}
export interface Attribution {
  channels: AttributionRow[];
  campaigns: CampaignAttribution[];
  posts: AttributionRow[];
  totals: {
    /** Sales and refunds recorded this month. With 0, the amounts are unknown rather than zero. */
    records: number;
    revenueUsd: number;
    /** Sales whose channel came from a recorded visit. */
    trackedUsd: number;
    /** Sales whose channel is only the source written on the lead. */
    reportedUsd: number;
    /** Sales that are not connected to any lead. */
    unlinkedUsd: number;
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function computeAttribution(
  records: Pick<BusinessRecords, 'transactions' | 'leads' | 'campaigns'>,
  touches: Touch[],
  visitCounts: VisitCount[],
  period: ReportingPeriod,
  model: AttributionModel,
): Attribution {
  const byClient = new Map<string, Touch[]>();
  for (const t of [...touches].sort((a, b) => a.at.getTime() - b.at.getTime())) byClient.set(t.clientId, [...(byClient.get(t.clientId) ?? []), t]);
  const leads = new Map(records.leads.map((l) => [l.id, l]));

  const tables = { channels: new Map<string, AttributionRow>(), campaigns: new Map<string, AttributionRow>(), posts: new Map<string, AttributionRow>() };
  const add = (table: keyof typeof tables, key: string | null, what: 'visits' | 'leads' | 'revenueUsd', n: number) => {
    if (!key) return;
    const row = tables[table].get(key) ?? { key, visits: 0, leads: 0, revenueUsd: 0 };
    row[what] += n;
    tables[table].set(key, row);
  };
  const credit = (t: Omit<VisitCount, 'visits'>, what: 'visits' | 'leads' | 'revenueUsd', n: number) => {
    add('channels', t.channel, what, n);
    add('campaigns', t.campaign, what, n);
    add('posts', t.postId, what, n);
  };

  for (const v of visitCounts) credit(v, 'visits', v.visits);
  for (const l of records.leads) {
    if (l.fromShop || l.createdAt < period.start || l.createdAt >= period.end) continue;
    // A new lead belongs to what brought them in, whichever model is chosen for sales.
    const first = byClient.get(l.id)?.[0];
    if (first) credit(first, 'leads', 1);
    else add('channels', normalizeChannel(l.leadSource), 'leads', 1);
  }

  const totals = { records: 0, revenueUsd: 0, trackedUsd: 0, reportedUsd: 0, unlinkedUsd: 0 };
  for (const tx of records.transactions) {
    if (!tx.occurredOn.startsWith(period.ym)) continue;
    const amount = tx.kind === 'refund' ? -tx.amountUsd : tx.amountUsd;
    totals.records += 1;
    totals.revenueUsd += amount;
    const lead = tx.clientId ? leads.get(tx.clientId) : undefined;
    if (!lead) {
      totals.unlinkedUsd += amount;
      continue;
    }
    // What happened after the sale cannot have led to it.
    const endOfDay = Date.parse(`${tx.occurredOn}T00:00:00Z`) + 86_400_000;
    const before = (byClient.get(lead.id) ?? []).filter((t) => t.at.getTime() < endOfDay);
    if (before.length === 0) {
      totals.reportedUsd += amount;
      add('channels', normalizeChannel(lead.leadSource), 'revenueUsd', amount);
      continue;
    }
    totals.trackedUsd += amount;
    const credited = model === 'first' ? [before[0]] : model === 'last' ? [before[before.length - 1]] : before;
    for (const t of credited) credit(t, 'revenueUsd', amount / credited.length);
  }

  const spend = new Map<string, number>();
  for (const c of records.campaigns) {
    if (c.periodYm !== period.ym || c.adSpendUsd <= 0) continue;
    const key = campaignKey(c.campaignName);
    spend.set(key, (spend.get(key) ?? 0) + c.adSpendUsd);
    add('campaigns', key, 'visits', 0);
  }
  const rows = (m: Map<string, AttributionRow>) =>
    [...m.values()].map((r) => ({ ...r, revenueUsd: round2(r.revenueUsd) })).sort((a, b) => b.revenueUsd - a.revenueUsd || b.leads - a.leads || b.visits - a.visits);
  return {
    channels: rows(tables.channels),
    campaigns: rows(tables.campaigns).map((r) => {
      const s = spend.get(r.key);
      return {
        ...r,
        spendUsd: s === undefined ? null : round2(s),
        costPerLeadUsd: s !== undefined && r.leads > 0 ? round2(s / r.leads) : null,
        returnOnSpend: s === undefined ? null : round2(r.revenueUsd / s),
      };
    }),
    posts: rows(tables.posts),
    totals: { records: totals.records, revenueUsd: round2(totals.revenueUsd), trackedUsd: round2(totals.trackedUsd), reportedUsd: round2(totals.reportedUsd), unlinkedUsd: round2(totals.unlinkedUsd) },
  };
}
