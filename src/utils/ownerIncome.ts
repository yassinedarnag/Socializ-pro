/** What a customer really brings in. A status set by hand is not income. */
export type IncomeKind =
  | 'stripe' // Stripe charges real money
  | 'test' // Stripe test mode: nobody pays
  | 'failed' // the last payment did not go through
  | 'custom' // a price agreed outside Stripe, billed by the owner
  | 'free' // switched on by hand, without a price
  | 'trial'
  | 'trial_ended'
  | 'none';

/** In words, for the owner. */
export const INCOME_LABEL: Record<IncomeKind, string> = {
  stripe: 'Pays by card',
  test: 'Test payment, no money',
  failed: 'Payment failed',
  custom: 'You bill them yourself',
  free: 'Free, switched on by you',
  trial: 'On trial',
  trial_ended: 'Trial ended',
  none: 'No plan',
};

export interface IncomeInput {
  status: string;
  currentPeriodEnd: Date;
  billingCycle: string;
  customMonthlyFeeUsd: number | null;
  stripeSubscriptionId: string | null;
  stripeMonthlyUsd: number | null;
  stripeLive: boolean | null;
}

const cents = (n: number) => Math.round(n * 100) / 100;

/** `monthlyUsd` counts as income. `atRiskUsd` is what a failed payment would have brought in. */
export function incomeOf(sub: IncomeInput, plan: { monthlyPriceUsd: number; annualPriceUsd: number }, now = new Date()): { kind: IncomeKind; monthlyUsd: number; atRiskUsd: number } {
  const result = (kind: IncomeKind, monthlyUsd = 0, atRiskUsd = 0) => ({ kind, monthlyUsd: cents(monthlyUsd), atRiskUsd: cents(atRiskUsd) });
  if (sub.status === 'trialing') return result(sub.currentPeriodEnd > now ? 'trial' : 'trial_ended');
  if (sub.status !== 'active' && sub.status !== 'past_due') return result('none');
  if (sub.stripeSubscriptionId) {
    if (!sub.stripeLive) return result('test');
    const usd = sub.stripeMonthlyUsd ?? (sub.billingCycle === 'annual' ? plan.annualPriceUsd / 12 : plan.monthlyPriceUsd);
    return sub.status === 'active' ? result('stripe', usd) : result('failed', 0, usd);
  }
  const agreed = sub.customMonthlyFeeUsd ?? 0;
  if (sub.status === 'past_due') return result('failed', 0, agreed);
  return agreed > 0 ? result('custom', agreed) : result('free');
}
