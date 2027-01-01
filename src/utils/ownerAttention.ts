import type { IncomeKind } from './ownerIncome.ts';

/** Why the owner of the platform should look at a customer. Most urgent first. */
export type ReasonKind = 'payment_failed' | 'message_waiting' | 'post_failed' | 'trial_ending' | 'plan_ending' | 'never_posted';
export interface Reason { kind: ReasonKind; text: string }
const ORDER: ReasonKind[] = ['payment_failed', 'message_waiting', 'post_failed', 'trial_ending', 'plan_ending', 'never_posted'];
const DAY = 86_400_000;

export interface AttentionInput {
  income: IncomeKind;
  periodEnd: Date;
  cancelsOn: Date | null;
  joinedAt: Date;
  posts: number;
  failedPosts: number;
  waitingMessages: number;
  /** A business the owner set up. Nobody else signs in there. */
  ownedByMe: boolean;
}

const inDays = (date: Date, now: Date) => {
  const n = Math.ceil((date.getTime() - now.getTime()) / DAY);
  return n <= 1 ? 'within a day' : `in ${n} days`;
};

export function reasonsFor(c: AttentionInput, now = new Date()): Reason[] {
  const reasons: Reason[] = [];
  const left = c.periodEnd.getTime() - now.getTime();
  const age = now.getTime() - c.joinedAt.getTime();
  if (c.income === 'failed') reasons.push({ kind: 'payment_failed', text: 'The last payment failed. They cannot create or publish until they update their card.' });
  if (c.waitingMessages > 0) reasons.push({ kind: 'message_waiting', text: c.waitingMessages === 1 ? 'They wrote to you and wait for an answer.' : `${c.waitingMessages} messages wait for your answer.` });
  if (c.failedPosts > 0) reasons.push({ kind: 'post_failed', text: c.failedPosts === 1 ? 'One post could not be published.' : `${c.failedPosts} posts could not be published.` });
  if (c.income === 'trial' && left <= 3 * DAY && !c.ownedByMe) reasons.push({ kind: 'trial_ending', text: `The free trial ends ${inDays(c.periodEnd, now)}.` });
  if (c.cancelsOn && c.cancelsOn > now && (c.income === 'stripe' || c.income === 'failed')) reasons.push({ kind: 'plan_ending', text: `They cancelled. The plan ends ${inDays(c.cancelsOn, now)}.` });
  // Too early on the first two days, and pointless after a month.
  if (c.posts === 0 && !c.ownedByMe && age > 2 * DAY && age < 30 * DAY && c.income !== 'trial_ended' && c.income !== 'none') {
    reasons.push({ kind: 'never_posted', text: `Joined ${Math.floor(age / DAY)} days ago and has not written a post.` });
  }
  return reasons;
}

export const urgency = (reasons: Reason[]): number => Math.min(ORDER.length, ...reasons.map((r) => ORDER.indexOf(r.kind)));
