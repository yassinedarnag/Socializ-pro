/**
 * Forecasts of the current and the next two months, from finished months only. Always a range.
 * The range comes from how wrong the same method was on the customer's own past months.
 */
import { plural } from './businessHealth.ts';
import { countsFor, getReportingPeriod, GOAL_LABELS, shiftPeriod, type BusinessRecords, type Finding, type ReportingPeriod } from './businessIntelligence.ts';

/** Posts are left out: how many are published is a decision, not something to predict. */
export const FORECAST_METRICS = ['revenue', 'new_leads', 'new_customers'] as const;
export type ForecastMetric = (typeof FORECAST_METRICS)[number];
export const MIN_MONTHS = 6;
export const STEPS = 3;
const MIN_TRAINING = 3;
const SEASON = 12;

export interface MonthValue {
  ym: string;
  value: number;
}
export interface ForecastMonth {
  ym: string;
  low: number;
  likely: number;
  high: number;
}
export type Method = 'average' | 'trend' | 'season';
export type MetricForecast = {
  metric: ForecastMetric;
  label: string;
  unit: 'usd' | 'count';
  /** Finished months in a row with records. */
  history: MonthValue[];
  /** Recorded so far in the running month. Null: nothing recorded. */
  soFar: number | null;
} & (
  | { status: 'ready'; method: Method; months: ForecastMonth[]; /** Average miss of this method on past months. */ typicalMiss: number; /** Far less recorded than usual by this day of the month: perhaps not everything is entered. */ looksIncomplete: boolean }
  /** gap: the last month without records, when that is what broke the history. */
  | { status: 'too_little'; monthsMissing: number; gap: string | null }
);

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Value expected `step` months after the last one. */
function predict(method: Method, xs: number[], step: number): number {
  if (method === 'average') return mean(xs.slice(-3));
  if (method === 'trend') {
    const recent = xs.slice(-12);
    const mid = (recent.length - 1) / 2;
    const level = mean(recent);
    const slope = sum(recent.map((x, i) => (i - mid) * (x - level))) / sum(recent.map((_, i) => (i - mid) ** 2));
    // Growth slows down with distance: straight lines into the future promise too much.
    let ahead = 0;
    for (let i = 1; i <= step; i++) ahead += 0.85 ** i;
    return Math.max(0, level + slope * (mid + ahead));
  }
  // The same month last year, scaled by how this year compares with last year so far.
  const n = Math.min(SEASON, xs.length - SEASON);
  const before = sum(xs.slice(-n - SEASON, xs.length - SEASON));
  const change = before > 0 ? Math.min(3, Math.max(1 / 3, sum(xs.slice(-n)) / before)) : 1;
  return Math.max(0, xs[xs.length - SEASON - 1 + step] * change);
}

/** What the method would have said in the past, compared with what happened. */
function pastErrors(method: Method, xs: number[], from: number) {
  const errors: Array<{ step: number; error: number }> = [];
  // Only the last year: a business that has grown makes bigger misses than it used to.
  for (let known = Math.max(from, xs.length - SEASON); known < xs.length; known++) {
    for (let step = 1; step <= STEPS && known + step <= xs.length; step++) errors.push({ step, error: xs[known + step - 1] - predict(method, xs.slice(0, known), step) });
  }
  return errors;
}
const rms = (errors: Array<{ error: number }>) => Math.sqrt(mean(errors.map((e) => e.error ** 2)));

/** Student's t for 80%: few past months to learn from give a wider range. */
const T80 = [3.078, 1.886, 1.638, 1.533, 1.476, 1.44, 1.415, 1.397, 1.383, 1.372, 1.363, 1.356, 1.35, 1.345, 1.341];
const t80 = (df: number) => T80[Math.min(T80.length, Math.max(1, df)) - 1];

export interface Projection {
  method: Method;
  typicalMiss: number;
  steps: Array<{ likely: number; spread: number }>;
}
/** Picks the simplest method, unless another one was clearly better on past months. */
export function project(xs: number[], unit: 'usd' | 'count'): Projection {
  const candidates: Array<[Method, number]> = [['average', MIN_TRAINING]];
  if (xs.length >= 9) candidates.push(['trend', 6]);
  if (xs.length >= SEASON * 2) candidates.push(['season', SEASON + 3]);
  // Compared on the same months, so none has an easier task.
  const start = Math.max(...candidates.map(([, from]) => from));
  let [method, from] = candidates[0];
  let best = rms(pastErrors('average', xs, start));
  for (const [m, f] of candidates.slice(1)) {
    const score = rms(pastErrors(m, xs, start));
    if (score < best * 0.9) [method, from, best] = [m, f, score];
  }
  const errors = pastErrors(method, xs, from);
  const level = Math.max(mean(xs.slice(-6)), 0);
  // Even a perfect past does not make the future certain. Counts vary at least as much as chance alone.
  const floor = unit === 'count' ? Math.sqrt(Math.max(level, 0.5)) : level * 0.05;
  const t = t80(Math.min(SEASON, xs.length - from));
  let widest = 0;
  const steps = Array.from({ length: STEPS }, (_, i) => {
    const same = errors.filter((e) => e.step === i + 1);
    const own = same.length >= 3 ? rms(same) : 0;
    // Further away is less certain, also when few past months show it.
    widest = Math.max(widest, own, Math.max(floor, rms(errors)) * (1 + 0.15 * i));
    return { likely: predict(method, xs, i + 1), spread: t * widest };
  });
  return { method, typicalMiss: mean(errors.map((e) => Math.abs(e.error))), steps };
}

/** Finished months in a row, up to last month. The first month is left out, because records often start in the middle of it. */
export function readHistory(records: BusinessRecords, metric: ForecastMetric, now: Date): { history: MonthValue[]; gap: string | null; started: boolean } {
  const current = now.toISOString().slice(0, 7);
  const dates = [...records.transactions.map((t) => t.occurredOn.slice(0, 7)), ...records.leads.map((l) => l.createdAt.toISOString().slice(0, 7)), ...records.stageEvents.map((e) => e.occurredAt.toISOString().slice(0, 7))];
  const first = dates.reduce((a, b) => (b < a ? b : a), current);
  const history: MonthValue[] = [];
  let gap: string | null = null;
  let started = false;
  for (let ym = first < shiftPeriod(current, -60) ? shiftPeriod(current, -60) : first; ym < current; ym = shiftPeriod(ym, 1)) {
    const value = countsFor(records, getReportingPeriod(ym, now)!)[metric];
    if (!started) {
      started = value !== null && value > 0;
    } else if (value === null) {
      // Nothing recorded can mean "no sales" or "forgotten". Months before it are not used.
      history.length = 0;
      gap = ym;
    } else {
      history.push({ ym, value });
    }
  }
  return { history, gap, started };
}

export function forecastMetric(records: BusinessRecords, metric: ForecastMetric, now: Date): MetricForecast {
  const { history, gap } = readHistory(records, metric, now);
  const period = getReportingPeriod(now.toISOString().slice(0, 7), now) as ReportingPeriod;
  const soFar = countsFor(records, period)[metric];
  const unit = metric === 'revenue' ? 'usd' : 'count';
  const base = { metric, label: GOAL_LABELS[metric], unit, history, soFar } as const;
  if (history.length < MIN_MONTHS) return { ...base, status: 'too_little', monthsMissing: MIN_MONTHS - history.length, gap };

  const p = project(history.map((h) => Math.max(0, h.value)), unit);
  const left = (period.daysTotal - period.daysElapsed) / period.daysTotal;
  const months = p.steps.map(({ likely, spread }, i): ForecastMonth => {
    // The running month: what is recorded, plus the usual result for the days that are left.
    const counted = i === 0 && soFar !== null;
    const middle = counted ? soFar + likely * left : likely;
    const around = counted ? spread * Math.sqrt(left) : spread;
    const least = counted ? Math.max(0, soFar) : 0;
    const round = unit === 'usd' ? (n: number, f: (x: number) => number) => (middle >= 1000 ? f(n / 10) * 10 : f(n)) : (n: number, f: (x: number) => number) => f(n);
    const low = Math.max(least, round(middle - around, Math.floor));
    const likelyValue = Math.max(low, round(middle, Math.round));
    return { ym: shiftPeriod(period.ym, i), low, likely: likelyValue, high: Math.max(likelyValue, round(middle + around, Math.ceil)) };
  });
  const usualByNow = p.steps[0].likely * (1 - left);
  const looksIncomplete = period.daysElapsed >= 7 && usualByNow >= 3 && (soFar ?? 0) < usualByNow / 2;
  return { ...base, status: 'ready', method: p.method, months, looksIncomplete, typicalMiss: unit === 'usd' ? Math.round(p.typicalMiss) : Math.round(p.typicalMiss * 10) / 10 };
}

export const METHOD_TEXT: Record<Method, string> = {
  average: 'The average of your last 3 finished months.',
  trend: 'The direction of your last months. Growth or decline is expected to slow down.',
  season: 'The same months last year, adjusted to how this year compares with last year.',
};

/** Compares a goal for the running month with the range. */
export function judgeGoal(target: number, month: ForecastMonth): 'above' | 'within' | 'below' {
  return target > month.high ? 'above' : target < month.low ? 'below' : 'within';
}

export const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const money = (n: number, unit: 'usd' | 'count') => (unit === 'usd' ? `$${n.toLocaleString('en-US')}` : n.toLocaleString('en-US'));
export const rangeText = (m: ForecastMonth, unit: 'usd' | 'count') => `${money(m.low, unit)} to ${money(m.high, unit)}`;

export function findForecastAdvice(forecasts: MetricForecast[], goals: Array<{ metric: string; targetValue: number }>, hasShopImport: boolean): Finding[] {
  const findings: Finding[] = [];
  for (const f of forecasts) {
    if (f.status === 'too_little') {
      if (f.metric === 'revenue' && !hasShopImport) {
        findings.push({ key: 'forecast:history', goalMetric: 'revenue', title: 'Add your earlier sales to get a sales forecast', detail: `${plural(f.monthsMissing, 'more full month is', 'more full months are')} needed. Import an order file, or enter past sales with their dates.`, section: 'shop' });
      }
      continue;
    }
    const [now, next] = f.months;
    const goal = goals.find((g) => g.metric === f.metric);
    if (goal && judgeGoal(goal.targetValue, now) === 'above') {
      findings.push({ key: `forecast:goal:${f.metric}`, goalMetric: f.metric, title: `Your goal for ${f.label.toLowerCase()} needs something extra`, detail: `The goal is ${money(goal.targetValue, f.unit)}. If things go on as before, ${monthName(now.ym)} ends between ${rangeText(now, f.unit)} (projection).`, section: f.metric === 'new_leads' ? 'pages' : 'leads' });
    }
    const recent = mean(f.history.slice(-3).map((h) => h.value));
    if (recent > 0 && next.high < recent) {
      findings.push({ key: `forecast:falling:${f.metric}`, goalMetric: f.metric, title: `${f.label} may go down`, detail: `The last 3 months brought ${money(Math.round(recent), f.unit)} on average. For ${monthName(next.ym)} we expect ${rangeText(next, f.unit)} (projection).`, section: 'health' });
    }
  }
  return findings;
}

/** Used when AI is not available. */
export function summarize(forecasts: MetricForecast[]): string {
  return forecasts
    .map((f) => (f.status === 'ready' ? `${f.label}: for ${monthName(f.months[1].ym)} we expect ${rangeText(f.months[1], f.unit)}, most likely about ${money(f.months[1].likely, f.unit)}. This is a projection from ${f.history.length} finished months.` : `${f.label}: no forecast yet. ${plural(f.monthsMissing, 'more full month is', 'more full months are')} needed.`))
    .join('\n');
}
