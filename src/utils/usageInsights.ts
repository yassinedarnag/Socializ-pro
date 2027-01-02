/** Pure calculations for the Plan & Usage page. Counts are actual; the month-end figure is a projection. */
import { MIN_DAYS_FOR_PROJECTION, type ReportingPeriod } from './businessIntelligence.ts';

export interface UsageMonth {
  ym: string;
  posts: number;
  aiCredits: number;
}
export interface PlanLimits {
  id: string;
  name: string;
  monthlyPriceUsd: number;
  maxPostsPerMonth: number;
  maxAiCreditsPerMonth: number;
  maxTeamSeats: number;
  maxClients?: number;
}

/** Month-end use at the current daily rate, or null while it is too early to say. */
export function projectUsage(used: number, period: ReportingPeriod): number | null {
  if (period.isClosed || period.daysElapsed < MIN_DAYS_FOR_PROJECTION) return null;
  return Math.round((used / period.daysElapsed) * period.daysTotal);
}

/** The cheapest plan that covers the busiest of the last 3 finished months. Null without a finished month. */
export function findFittingPlan(months: UsageMonth[], seatsUsed: number, plans: PlanLimits[], currentYm: string, clients = 0) {
  const finished = months.filter((m) => m.ym < currentYm).sort((a, b) => a.ym.localeCompare(b.ym)).slice(-3);
  if (finished.length === 0) return null;
  const posts = Math.max(...finished.map((m) => m.posts));
  const aiCredits = Math.max(...finished.map((m) => m.aiCredits));
  const plan = [...plans]
    .sort((a, b) => a.monthlyPriceUsd - b.monthlyPriceUsd)
    .find((p) => p.maxPostsPerMonth >= posts && p.maxAiCreditsPerMonth >= aiCredits && p.maxTeamSeats >= seatsUsed && (p.maxClients ?? 0) >= clients);
  return { planId: plan?.id ?? null, planName: plan?.name ?? null, posts, aiCredits, monthsCompared: finished.length };
}

export interface UsageNotice {
  level: 'info' | 'warning';
  text: string;
}

export function buildUsageNotices(input: {
  posts: { used: number; limit: number };
  aiCredits: { used: number; limit: number };
  seats: { used: number; limit: number };
  status: string;
  currentPeriodEnd: Date;
  cancelsOn: Date | null;
  now: Date;
}): UsageNotice[] {
  const notices: UsageNotice[] = [];
  const day = (d: Date) => d.toISOString().slice(0, 10);
  if (input.cancelsOn && input.cancelsOn > input.now) notices.push({ level: 'warning', text: `Your plan is cancelled and ends on ${day(input.cancelsOn)}.` });
  if (input.status === 'trialing' && input.currentPeriodEnd > input.now) notices.push({ level: 'info', text: `Your free trial ends on ${day(input.currentPeriodEnd)}.` });
  for (const [label, q] of [['posts', input.posts], ['AI credits', input.aiCredits]] as const) {
    if (q.used >= q.limit) notices.push({ level: 'warning', text: `You used all ${q.limit} ${label} for this month.` });
    else if (q.used >= q.limit * 0.8) notices.push({ level: 'warning', text: `You used ${q.used} of ${q.limit} ${label} for this month.` });
  }
  if (input.seats.used > input.seats.limit) notices.push({ level: 'warning', text: `Your team has ${input.seats.used} people, but your plan includes ${input.seats.limit} seats.` });
  return notices;
}
