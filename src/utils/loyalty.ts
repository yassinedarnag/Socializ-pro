/** Loyalty and retention: who comes back, who is late, and the points program. Only recorded sales count. */
import { readableTextOn } from './landingPage.ts';

export interface Reward {
  id: string;
  name: string;
  points: number;
  /** What it costs the business, as they estimate it. Null when they did not say. */
  costUsd: number | null;
}
export interface ProgramInput {
  enabled: boolean;
  pointsPerUsd: number;
  startedOn: string;
  rewards: Reward[];
}

const badRequest = (message: string) => Object.assign(new Error(message), { statusCode: 400 });
const DAY = 86_400_000;
export const MAX_REWARDS = 10;
export const QUIET_AFTER_DAYS = 60;

export function parseProgram(raw: Record<string, unknown>, today: string): ProgramInput {
  const pointsPerUsd = Number(raw.pointsPerUsd);
  if (!(pointsPerUsd >= 0.01 && pointsPerUsd <= 100)) throw badRequest('Points per dollar must be between 0.01 and 100.');
  const startedOn = String(raw.startedOn ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startedOn) || new Date(`${startedOn}T00:00:00Z`).toJSON()?.slice(0, 10) !== startedOn || startedOn > today) throw badRequest('Choose a valid start date that is not in the future.');
  const list = Array.isArray(raw.rewards) ? raw.rewards : [];
  if (list.length === 0 || list.length > MAX_REWARDS) throw badRequest(`Add between 1 and ${MAX_REWARDS} rewards.`);
  const rewards = list.map((x): Reward => {
    const r = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const name = String(r.name ?? '').replace(/\s+/g, ' ').trim();
    if (!name || name.length > 80) throw badRequest('Give every reward a name of up to 80 characters.');
    const points = Number(r.points);
    if (!Number.isInteger(points) || points < 1 || points > 10_000_000) throw badRequest(`"${name}" needs a whole number of points.`);
    const costUsd = r.costUsd === null || r.costUsd === undefined || r.costUsd === '' ? null : Number(r.costUsd);
    if (costUsd !== null && !(costUsd >= 0 && costUsd <= 1_000_000)) throw badRequest(`Check the cost of "${name}".`);
    const id = String(r.id ?? '');
    if (!/^rwd-[a-z0-9-]{4,40}$/.test(id)) throw badRequest('Invalid reward.');
    return { id, name, points, costUsd };
  });
  if (new Set(rewards.map((r) => r.id)).size !== rewards.length) throw badRequest('Invalid reward.');
  return { enabled: raw.enabled !== false, pointsPerUsd, startedOn, rewards: rewards.sort((a, b) => a.points - b.points) };
}

/** Half points are never given. The small addition undoes rounding errors such as 0.29 * 100 = 28.999…. */
export const pointsFor = (amountUsd: number, pointsPerUsd: number) => Math.floor(amountUsd * pointsPerUsd + 1e-6);

// ---- retention ----

export interface Sale {
  clientId: string | null;
  kind: string;
  amountUsd: number;
  occurredOn: string;
}
export type Rhythm = 'on_track' | 'late' | 'inactive';
export interface CustomerRhythm {
  clientId: string;
  /** Days on which they bought. Two sales on one day are one visit. */
  purchases: number;
  revenueUsd: number;
  lastOn: string;
  daysSince: number;
  /** Usual number of days between purchases. Null until there are 3 purchases. */
  usualGapDays: number | null;
  status: Rhythm;
}

const dayOf = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`) / DAY;
const round2 = (n: number) => Math.round(n * 100) / 100;

export function computeRhythms(sales: Sale[], today: string): CustomerRhythm[] {
  const byClient = new Map<string, Sale[]>();
  for (const s of sales) if (s.clientId) byClient.set(s.clientId, [...(byClient.get(s.clientId) ?? []), s]);
  const out: CustomerRhythm[] = [];
  for (const [clientId, own] of byClient) {
    const days = [...new Set(own.filter((s) => s.kind !== 'refund').map((s) => s.occurredOn))].sort();
    if (days.length === 0) continue;
    const gaps = days.slice(1).map((d, i) => dayOf(d) - dayOf(days[i])).sort((a, b) => a - b);
    const mid = gaps.length / 2;
    const usualGapDays = gaps.length < 2 ? null : Math.round(gaps.length % 2 ? gaps[Math.floor(mid)] : (gaps[mid - 1] + gaps[mid]) / 2);
    const lastOn = days.at(-1)!;
    const daysSince = dayOf(today) - dayOf(lastOn);
    const lateAfter = usualGapDays === null ? QUIET_AFTER_DAYS : Math.max(7, usualGapDays * 2);
    out.push({
      clientId,
      purchases: days.length,
      revenueUsd: round2(own.reduce((n, s) => n + (s.kind === 'refund' ? -s.amountUsd : s.amountUsd), 0)),
      lastOn,
      daysSince,
      usualGapDays,
      // Someone who buys once a year is not lost after a year.
      status: daysSince <= lateAfter ? 'on_track' : daysSince > Math.max(365, lateAfter * 2) ? 'inactive' : 'late',
    });
  }
  return out;
}

export interface RetentionMonth {
  buyers: number;
  returning: number;
  /** Net revenue from people who had also bought on an earlier day. */
  returningRevenueUsd: number;
  /** Sales nobody is linked to: we cannot tell who bought. */
  unlinkedSales: number;
}

/** Actual results of one month (YYYY-MM). */
export function computeRetentionMonth(sales: Sale[], ym: string): RetentionMonth {
  const first = new Map<string, string>();
  for (const s of sales) if (s.clientId && s.kind !== 'refund' && s.occurredOn < (first.get(s.clientId) ?? '9')) first.set(s.clientId, s.occurredOn);
  const month = sales.filter((s) => s.occurredOn.startsWith(ym));
  const cameBack = (s: Sale) => s.clientId !== null && first.has(s.clientId) && first.get(s.clientId)! < s.occurredOn;
  const bought = month.filter((s) => s.kind !== 'refund');
  return {
    buyers: new Set(bought.map((s) => s.clientId).filter(Boolean)).size,
    returning: new Set(bought.filter(cameBack).map((s) => s.clientId)).size,
    returningRevenueUsd: round2(month.filter(cameBack).reduce((n, s) => n + (s.kind === 'refund' ? -s.amountUsd : s.amountUsd), 0)),
    unlinkedSales: bought.filter((s) => !s.clientId).length,
  };
}

// ---- the card people see ----

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

export function renderLoyaltyCard(p: { nonce: string; businessName: string; color: string; firstName: string; points: number; rewards: Reward[] }): string {
  const color = /^#[0-9a-fA-F]{6}$/.test(p.color) ? p.color : '#f97316';
  const n = (v: number) => v.toLocaleString('en-US');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Your points at ${esc(p.businessName)}</title>
<style nonce="${esc(p.nonce)}">*{box-sizing:border-box}body{margin:0;background:#f8fafc;color:#0f172a;font:17px/1.5 system-ui,sans-serif}main{max-width:440px;margin:0 auto;padding:28px 20px}.card{background:${color};color:${readableTextOn(color)};border-radius:18px;padding:26px}.card p{margin:0}.big{font-size:52px;font-weight:800;line-height:1.1}h1{font-size:18px;margin:0 0 22px;overflow-wrap:anywhere}h2{font-size:18px;margin:28px 0 8px}ul{list-style:none;margin:0;padding:0}li{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;margin-bottom:10px;overflow-wrap:anywhere}li span{display:block;color:#475569;font-size:15px}.ready span{color:#166534;font-weight:600}</style></head>
<body><main><div class="card"><h1>${esc(p.businessName)}</h1><p>${p.firstName ? `Hi ${esc(p.firstName)}, you have` : 'You have'}</p><p class="big">${n(Math.max(0, p.points))}</p><p>points</p></div>
<h2>Rewards</h2><ul>${p.rewards
    .map((r) => `<li${p.points >= r.points ? ' class="ready"' : ''}>${esc(r.name)}<span>${n(r.points)} points. ${p.points >= r.points ? 'Ready: ask for it on your next visit.' : `${n(r.points - Math.max(0, p.points))} to go.`}</span></li>`)
    .join('')}</ul></main></body></html>`;
}
