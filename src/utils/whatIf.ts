/**
 * What-if calculator. Multiplies the customer's own numbers: visits, requests, customers, sale per customer.
 * It answers "if this change happens, what follows?". It never says that the change will happen.
 */
import { countsFor, getReportingPeriod, shiftPeriod, type BusinessRecords, type Finding } from './businessIntelligence.ts';
import { readHistory } from './forecasting.ts';

export const BASE_KEYS = ['visits', 'pageRate', 'leads', 'closeRate', 'value', 'costPerLead'] as const;
export type BaseKey = (typeof BASE_KEYS)[number];
export interface BaseNumber {
  /** Per month; pageRate and closeRate in percent. Null: the records cannot tell. */
  value: number | null;
  /** Relative uncertainty, because the records are only a sample. */
  spread: number;
  /** What it was counted from, or what is missing. */
  basis: string;
}
export type Base = Record<BaseKey, BaseNumber>;
export type Typed = Partial<Record<BaseKey, number>>;

export const BASE_LABELS: Record<BaseKey, { label: string; unit: 'count' | 'percent' | 'usd'; max: number }> = {
  visits: { label: 'Landing page visits per month', unit: 'count', max: 10_000_000 },
  pageRate: { label: 'Visits that become requests', unit: 'percent', max: 100 },
  leads: { label: 'New leads per month, from everywhere', unit: 'count', max: 1_000_000 },
  closeRate: { label: 'Leads that become customers', unit: 'percent', max: 100 },
  value: { label: 'Sales per new customer', unit: 'usd', max: 10_000_000 },
  costPerLead: { label: 'Ad cost per lead', unit: 'usd', max: 1_000_000 },
};

export const CHANGE_KEYS = ['visits', 'pageRate', 'closeRate', 'value', 'adSpend', 'otherCost'] as const;
/** The first four in percent, the last two in dollars per month. */
export type Changes = Record<(typeof CHANGE_KEYS)[number], number>;
export const NO_CHANGES: Changes = { visits: 0, pageRate: 0, closeRate: 0, value: 0, adSpend: 0, otherCost: 0 };
export const CHANGE_LIMITS: Record<keyof Changes, [min: number, max: number]> = { visits: [-90, 500], pageRate: [-90, 500], closeRate: [-90, 500], value: [-90, 500], adSpend: [0, 1_000_000], otherCost: [0, 1_000_000] };

const badRequest = (message: string) => Object.assign(new Error(message), { statusCode: 400 });
const readNumber = (value: unknown, [min, max]: [number, number], label: string) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw badRequest(`${label}: use a number from ${min.toLocaleString('en-US')} to ${max.toLocaleString('en-US')}.`);
  return Math.round(value * 100) / 100;
};
export function parseChanges(raw: unknown): Changes {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const changes = Object.fromEntries(CHANGE_KEYS.map((k) => [k, readNumber(r[k] ?? 0, CHANGE_LIMITS[k], 'Change')])) as Changes;
  if (CHANGE_KEYS.every((k) => changes[k] === 0)) throw badRequest('Choose at least one change.');
  return changes;
}
export function parseTyped(raw: unknown): Typed {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const typed: Typed = {};
  for (const k of BASE_KEYS) if (r[k] !== undefined && r[k] !== null) typed[k] = readNumber(r[k], [k === 'costPerLead' ? 0.01 : 0, BASE_LABELS[k].max], BASE_LABELS[k].label);
  return typed;
}

export interface MonthVisits {
  ym: string;
  visits: number;
  requests: number;
}
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs: number[]) => Math.sqrt(xs.reduce((a, x) => a + (x - mean(xs)) ** 2, 0) / Math.max(1, xs.length - 1));
const round = (n: number, digits = 0) => Math.round(n * 10 ** digits) / 10 ** digits;
const WINDOW = 6;
const MIN_MONTHS = 3;

/** The customer's usual numbers, from up to 6 finished months. Too few records give no number at all. */
export function computeBase(records: BusinessRecords, months: MonthVisits[], now: Date): Base {
  const current = now.toISOString().slice(0, 7);
  const unknown = (basis: string): BaseNumber => ({ value: null, spread: 0, basis });

  // The first month with visits is left out, because counting started somewhere in the middle of it.
  const first = months.reduce((a, m) => (m.ym < a ? m.ym : a), current);
  const from = [shiftPeriod(first, 1), shiftPeriod(current, -WINDOW)].sort()[1];
  const counted: MonthVisits[] = [];
  for (let ym = from; ym < current; ym = shiftPeriod(ym, 1)) counted.push(months.find((m) => m.ym === ym) ?? { ym, visits: 0, requests: 0 });
  const total = (key: 'visits' | 'requests') => counted.reduce((n, m) => n + m[key], 0);
  const enoughVisits = counted.length >= MIN_MONTHS && total('visits') > 0;

  const { history } = readHistory(records, 'new_leads', now);
  const recent = history.slice(-WINDOW).map((h) => h.value);

  // Leads need time to decide, so those of the last 30 days are left out.
  const start = new Date(`${shiftPeriod(current, -WINDOW - 1)}-01T00:00:00Z`);
  const ripe = records.leads.filter((l) => !l.fromShop && l.createdAt >= start && l.createdAt.getTime() < now.getTime() - 30 * 86_400_000);
  const won = ripe.filter((l) => l.pipelineStage === 'won');
  const sales = new Map<string, number>();
  for (const t of records.transactions) if (t.clientId) sales.set(t.clientId, (sales.get(t.clientId) ?? 0) + (t.kind === 'refund' ? -t.amountUsd : t.amountUsd));
  const paid = won.map((l) => sales.get(l.id) ?? 0).filter((v) => v > 0);

  const ads = records.campaigns.filter((c) => c.periodYm >= shiftPeriod(current, -WINDOW) && c.periodYm < current && c.adSpendUsd > 0);
  const adLeads = ads.reduce((n, c) => n + c.leads, 0);
  const spend = ads.reduce((n, c) => n + c.adSpendUsd, 0);

  return {
    visits: enoughVisits ? { value: round(total('visits') / counted.length, 1), spread: 0, basis: `Average of ${counted.length} finished months` } : unknown('Less than 3 full months with visits'),
    pageRate:
      total('visits') >= 100 && total('requests') >= 5
        ? { value: round((total('requests') / total('visits')) * 100, 2), spread: 1 / Math.sqrt(total('requests')), basis: `${total('requests')} requests from ${total('visits')} visits` }
        : unknown('Less than 100 visits or 5 requests in full months'),
    leads: recent.length >= MIN_MONTHS && mean(recent) > 0 ? { value: round(mean(recent), 1), spread: Math.max(sd(recent) / Math.sqrt(recent.length) / mean(recent), 0), basis: `Average of ${recent.length} finished months` } : unknown('Less than 3 full months with leads'),
    closeRate: ripe.length >= 20 && won.length >= 5 ? { value: round((won.length / ripe.length) * 100, 1), spread: Math.sqrt((1 - won.length / ripe.length) / won.length), basis: `${won.length} of ${ripe.length} leads are Won` } : unknown('Needs 20 leads older than 30 days, and 5 of them Won'),
    value: paid.length >= 5 ? { value: round(mean(paid), 2), spread: sd(paid) / Math.sqrt(paid.length) / mean(paid), basis: `Recorded sales of ${paid.length} new customers` } : unknown('Needs recorded sales of 5 won leads'),
    costPerLead: adLeads >= 5 ? { value: round(spend / adLeads, 2), spread: 1 / Math.sqrt(adLeads), basis: `$${round(spend)} of ad spend and ${adLeads} leads in Campaigns & ROI` } : unknown('Needs campaigns with 5 leads in the last months'),
  };
}

export interface Triple {
  leads: number | null;
  customers: number | null;
  revenue: number | null;
}
export interface Range {
  low: number;
  likely: number;
  high: number;
}
export interface WhatIfResult {
  /** Per month, from new customers only. */
  before: Triple;
  after: Triple;
  difference: { leads: Range | null; customers: Range | null; revenue: Range | null };
  costs: number;
  /** Difference in sales minus the costs. Not profit: what it costs to deliver is not known here. */
  net: Range | null;
  /** New customers a month that pay for the extra costs. */
  breakEven: number | null;
  /** Numbers that must be known first. */
  missing: BaseKey[];
  typed: BaseKey[];
}

type Values = Record<BaseKey, number | null>;
function run(v: Values, c: Changes): { before: Triple; after: Triple } {
  // Requests through pages are part of all leads. Without visits, all leads come from elsewhere.
  const web = v.visits !== null && v.pageRate !== null && v.leads !== null ? Math.min(v.leads, (v.visits * v.pageRate) / 100) : 0;
  const pageFactor = v.pageRate ? Math.min(100 / v.pageRate, 1 + c.pageRate / 100) : 1;
  const ads = c.adSpend > 0 && v.costPerLead ? c.adSpend / v.costPerLead : 0;
  const leadsAfter = v.leads === null ? null : v.leads - web + web * (1 + c.visits / 100) * pageFactor + ads;
  const rateAfter = v.closeRate === null ? null : Math.min(100, v.closeRate * (1 + c.closeRate / 100));
  const chain = (leads: number | null, rate: number | null, value: number | null): Triple => {
    const customers = leads === null || rate === null ? null : (leads * rate) / 100;
    return { leads, customers, revenue: customers === null || value === null ? null : customers * value };
  };
  return { before: chain(v.leads, v.closeRate, v.value), after: chain(leadsAfter, rateAfter, v.value === null ? null : v.value * (1 + c.value / 100)) };
}

/** Repeatable random numbers (mulberry32), so the same question always gets the same answer. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
const DRAWS = 1500;

export function simulate(base: Base, typed: Typed, changes: Changes): WhatIfResult {
  const used: Base = { ...base };
  for (const k of BASE_KEYS) if (typed[k] !== undefined) used[k] = { value: typed[k]!, spread: 0, basis: 'Typed by you' };
  const values = Object.fromEntries(BASE_KEYS.map((k) => [k, used[k].value])) as Values;

  const needed = new Set<BaseKey>(['leads', 'closeRate', 'value']);
  if (changes.visits !== 0 || changes.pageRate !== 0) needed.add('visits').add('pageRate');
  if (changes.adSpend > 0) needed.add('costPerLead');
  const missing = [...needed].filter((k) => values[k] === null);
  // A change that cannot be calculated must not look like "no effect".
  const blocked = missing.some((k) => k === 'visits' || k === 'pageRate' || k === 'costPerLead' || k === 'leads');

  const { before, after } = run(values, changes);
  if (blocked) after.leads = after.customers = after.revenue = null;
  const gap = (a: number | null, b: number | null) => (a === null || b === null ? null : b - a);
  const likely = { leads: gap(before.leads, after.leads), customers: gap(before.customers, after.customers), revenue: gap(before.revenue, after.revenue) };

  // The records are a sample of what usually happens. Trying many plausible values shows how much that matters.
  const rnd = random(1);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const draws = { leads: [] as number[], customers: [] as number[], revenue: [] as number[] };
  for (let i = 0; i < DRAWS; i++) {
    const v = Object.fromEntries(
      BASE_KEYS.map((k) => {
        const factor = Math.exp(normal() * used[k].spread);
        const x = values[k];
        return [k, x === null ? null : BASE_LABELS[k].unit === 'percent' ? Math.min(100, x * factor) : x * factor];
      }),
    ) as Values;
    const r = run(v, changes);
    for (const k of ['leads', 'customers', 'revenue'] as const) if (likely[k] !== null) draws[k].push(r.after[k]! - r.before[k]!);
  }
  const range = (key: keyof typeof draws, digits: number): Range | null => {
    const mid = likely[key];
    if (mid === null) return null;
    const sorted = draws[key].sort((a, b) => a - b);
    return { low: round(Math.min(mid, sorted[Math.floor(DRAWS * 0.1)]), digits), likely: round(mid, digits), high: round(Math.max(mid, sorted[Math.floor(DRAWS * 0.9)]), digits) };
  };
  const difference = { leads: range('leads', 1), customers: range('customers', 1), revenue: range('revenue', 0) };
  const costs = round(changes.adSpend + changes.otherCost, 2);
  const minus = (n: number) => round(n - costs);
  const valueAfter = values.value === null ? null : values.value * (1 + changes.value / 100);
  const tidy = (t: Triple): Triple => ({ leads: t.leads === null ? null : round(t.leads, 1), customers: t.customers === null ? null : round(t.customers, 1), revenue: t.revenue === null ? null : round(t.revenue) });
  return {
    before: tidy(before),
    after: tidy(after),
    difference,
    costs,
    net: difference.revenue && { low: minus(difference.revenue.low), likely: minus(difference.revenue.likely), high: minus(difference.revenue.high) },
    breakEven: costs > 0 && valueAfter ? Math.ceil(costs / valueAfter) : null,
    missing,
    typed: BASE_KEYS.filter((k) => typed[k] !== undefined && (needed.has(k) || k === 'visits' || k === 'pageRate')),
  };
}

export interface Measured {
  visits: number | null;
  leads: number | null;
  customers: number | null;
  revenue: number | null;
}
/** Real monthly averages of these finished months, measured the same way before and after a plan. */
export function measure(records: BusinessRecords, visits: MonthVisits[], months: string[], now: Date): Measured {
  const rows = months.map((ym) => ({ ...countsFor(records, getReportingPeriod(ym, now)!), visits: visits.find((v) => v.ym === ym)?.visits ?? null }));
  const average = (key: 'visits' | 'new_leads' | 'new_customers' | 'revenue') => {
    const xs = rows.map((r) => r[key]);
    return xs.length === 0 || xs.some((x) => x === null) ? null : round(mean(xs as number[]), 1);
  };
  return { visits: average('visits'), leads: average('new_leads'), customers: average('new_customers'), revenue: average('revenue') };
}
export const RESULT_MONTHS = 3;
/** The finished months after the month in which a plan started. */
export function monthsSince(startedIn: string, now: Date): string[] {
  const current = now.toISOString().slice(0, 7);
  return Array.from({ length: RESULT_MONTHS }, (_, i) => shiftPeriod(startedIn, i + 1)).filter((ym) => ym < current);
}

/** What the plan expects, on top of the measured months before it. */
export function planned(before: Measured, changes: Changes, result: WhatIfResult): Measured {
  const add = (x: number | null, d: Range | null) => (x === null || d === null ? null : round(x + d.likely, 1));
  return { visits: before.visits === null ? null : round(before.visits * (1 + changes.visits / 100), 1), leads: add(before.leads, result.difference.leads), customers: add(before.customers, result.difference.customers), revenue: add(before.revenue, result.difference.revenue) };
}

export function describeChanges(c: Changes): string {
  const pct = (n: number) => `${n > 0 ? '+' : ''}${n}%`;
  return [
    c.visits !== 0 && `visits ${pct(c.visits)}`,
    c.pageRate !== 0 && `requests per visit ${pct(c.pageRate)}`,
    c.closeRate !== 0 && `leads that become customers ${pct(c.closeRate)}`,
    c.value !== 0 && `sales per customer ${pct(c.value)}`,
    c.adSpend > 0 && `$${c.adSpend.toLocaleString('en-US')} more for ads`,
    c.otherCost > 0 && `$${c.otherCost.toLocaleString('en-US')} other costs`,
  ]
    .filter(Boolean)
    .join(', ');
}

export function findPlanAdvice(plans: Array<{ id: string; name: string; startedIn: string | null; result: WhatIfResult; planned: Measured | null; actual: Measured | null; months: number }>): Finding[] {
  return plans.flatMap((p): Finding[] => {
    if (!p.startedIn) {
      if (!p.result.net || p.result.net.low <= 0) return [];
      return [{ key: `whatif:start:${p.id}`, goalMetric: 'revenue', title: `Decide on your plan "${p.name}"`, detail: `If the change happens, it would bring about $${p.result.net.likely.toLocaleString('en-US')} more a month after its costs (estimate).`, section: 'whatif' }];
    }
    if (p.months < 2 || p.actual?.leads == null || p.planned?.leads == null || p.actual.leads >= p.planned.leads || p.result.difference.leads === null || p.result.difference.leads.likely <= 0) return [];
    return [{ key: `whatif:check:${p.id}`, goalMetric: 'new_leads', title: `Your plan "${p.name}" brings fewer leads than expected`, detail: `${p.actual.leads} a month since the start, the plan expected ${p.planned.leads}.`, section: 'whatif' }];
  });
}
