/** Page tests: how many visits are needed, what changed, and what the numbers do and do not say. */
import { plural } from './businessHealth.ts';
import type { Finding } from './businessIntelligence.ts';
import type { PageContent } from './landingPage.ts';

export type Version = 'a' | 'b';
export interface Counts {
  visits: number;
  requests: number;
}
export type Outcome = 'a' | 'b' | 'unclear' | 'uneven' | 'too_few';
export interface TestResult {
  outcome: Outcome;
  a: Counts;
  b: Counts;
  /** Requests per 100 visits, B minus A: the range that fits the data (95%). Null when nothing can be said. */
  range: [number, number] | null;
}

export const LIFTS = [20, 50, 100] as const;
export type Lift = (typeof LIFTS)[number];
export const MIN_TEST_DAYS = 7; // weekdays and weekends bring different visitors
export const MAX_TEST_DAYS = 90;
const MIN_REQUESTS = 10; // below this the calculation is not reliable
const Z95 = 1.959964; // 5% false alarms, both directions
const Z80 = 0.841621; // finds a real difference of the planned size in 80% of tests

const rate = (c: Counts) => (c.visits > 0 ? c.requests / c.visits : 0);

/** Visits per version, for the usual share of visits that send the form and the smallest improvement worth finding. */
export function visitsNeeded(baseRate: number, lift: Lift): number {
  const p1 = Math.min(Math.max(baseRate, 0.005), 0.45);
  const p2 = Math.min(p1 * (1 + lift / 100), 0.95);
  const mean = (p1 + p2) / 2;
  const top = Z95 * Math.sqrt(2 * mean * (1 - mean)) + Z80 * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2));
  return Math.ceil(top ** 2 / (p2 - p1) ** 2);
}

export const ASSUMED_RATE = 0.05;
export interface TestPlan {
  baseRate: number;
  /** history: the page's own visits. assumed: too few visits so far, so 5 in 100 is taken as a start. */
  source: 'history' | 'assumed';
  perVersion: Record<Lift, number>;
  /** An estimate from the last 30 days. Null without visits. */
  days: Record<Lift, number | null>;
}
export function planTest(history: Counts, visitsPerDay: number): TestPlan {
  const known = history.visits >= 100 && history.requests >= 5;
  const baseRate = known ? rate(history) : ASSUMED_RATE;
  const each = <T,>(fn: (lift: Lift) => T) => Object.fromEntries(LIFTS.map((l) => [l, fn(l)])) as Record<Lift, T>;
  const perVersion = each((l) => visitsNeeded(baseRate, l));
  return {
    baseRate,
    source: known ? 'history' : 'assumed',
    perVersion,
    days: each((l) => (visitsPerDay > 0 ? Math.max(MIN_TEST_DAYS, Math.ceil((perVersion[l] * 2) / visitsPerDay)) : null)),
  };
}

function wilson({ visits: n, requests: x }: Counts): [number, number] {
  const p = x / n;
  const z2 = Z95 ** 2;
  const mid = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (Z95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

/** Called once, when the planned visits are reached. Looking again and again would find winners that are only luck. */
export function decide(a: Counts, b: Counts): TestResult {
  const n = a.visits + b.visits;
  if (a.visits === 0 || b.visits === 0) return { outcome: 'uneven', a, b, range: null };
  // Half of the visits belong to each version. A gap this big (1 in 1000 by chance) means the split did not work.
  if (Math.abs(a.visits - b.visits) / Math.sqrt(n) > 3.2905) return { outcome: 'uneven', a, b, range: null };
  const [pa, pb] = [rate(a), rate(b)];
  const [[la, ua], [lb, ub]] = [wilson(a), wilson(b)];
  const d = pb - pa;
  // Newcombe's interval: stays correct for small shares.
  const range: [number, number] = [100 * (d - Math.hypot(pb - lb, ua - pa)), 100 * (d + Math.hypot(ub - pb, pa - la))];
  const pooled = (a.requests + b.requests) / n;
  const z = pooled > 0 && pooled < 1 ? d / Math.sqrt(pooled * (1 - pooled) * (1 / a.visits + 1 / b.visits)) : 0;
  if (a.requests + b.requests < MIN_REQUESTS || Math.abs(z) < Z95 || range[0] * range[1] <= 0) return { outcome: 'unclear', a, b, range };
  return { outcome: z > 0 ? 'b' : 'a', a, b, range };
}

const FIELDS: Array<[label: string, keys: Array<keyof PageContent>]> = [
  ['Headline', ['headline']],
  ['Text under the headline', ['subheadline']],
  ['Benefits', ['benefits']],
  ['Picture', ['imageId', 'imageAlt']],
  ['More details', ['details']],
  ['Customer quote', ['quote', 'quoteName']],
  ['Reviews', ['showReviews']],
  ['Button text', ['ctaLabel']],
  ['Phone field', ['askPhone']],
  ['Message field', ['askMessage']],
];
/** What visitors see before they decide. Everything else stays as on version A. */
export function changedParts(a: PageContent, b: PageContent): string[] {
  const same = (k: keyof PageContent) => JSON.stringify(a[k] || '') === JSON.stringify(b[k] || '');
  return FIELDS.filter(([, keys]) => !keys.every(same)).map(([label]) => label);
}

/** Version B may differ only in the parts above. Search texts, consent and privacy link always come from the page. */
export function mergeVersion(a: PageContent, b: PageContent): PageContent {
  const merged = { ...a } as Record<string, unknown>;
  for (const key of FIELDS.flatMap(([, keys]) => keys)) {
    if (b[key] === undefined) delete merged[key];
    else merged[key] = b[key];
  }
  return merged as unknown as PageContent;
}

/** Things worth trying on this page. Ideas, not promises. */
export function testIdeas(c: PageContent): string[] {
  return [
    c.headline.length > 60 ? 'A shorter headline' : 'A headline that names the result your customer gets',
    c.imageId ? 'A different picture, for example with people' : 'A picture of what you offer',
    !c.showReviews && 'Your customer reviews on the page',
    c.askPhone && c.askMessage && 'A shorter form, without the phone or message field',
    'A button that says what people get, for example "Get my free quote"',
  ].filter((x): x is string => Boolean(x));
}

interface TestFacts {
  tests: Array<{ id: string; pageId: string; pageName: string; status: string; result: TestResult | null; appliedAt: Date | null; pageChanged: boolean }>;
  pages: Array<{ id: string; name: string; plan: TestPlan }>;
}
export function findTestAdvice({ tests, pages }: TestFacts): Finding[] {
  const findings: Finding[] = [];
  const latest = new Map(tests.map((t) => [t.pageId, t] as const).reverse()); // newest first in the list
  for (const t of latest.values()) {
    if (t.status !== 'finished' || t.result?.outcome !== 'b' || t.appliedAt || t.pageChanged) continue;
    const { a, b } = t.result;
    findings.push({ key: `experiment:use:${t.id}`, goalMetric: 'new_leads', title: `Use version B of "${t.pageName}"`, detail: `It brought ${plural(b.requests, 'request')} from ${b.visits} visits, version A ${a.requests} from ${a.visits}.`, section: 'experiments' });
  }
  for (const p of pages) {
    const days = p.plan.days[50];
    if (latest.has(p.id) || days === null || days > MAX_TEST_DAYS / 2) continue;
    findings.push({ key: `experiment:start:${p.id}`, goalMetric: 'new_leads', title: `Test a second version of "${p.name}"`, detail: `It has enough visitors: a test would take about ${days} days at the pace of the last 30 days (estimate).`, section: 'experiments' });
  }
  return findings;
}
