import assert from 'node:assert/strict';
import { test } from 'node:test';
import { incomeOf, type IncomeInput } from './ownerIncome.ts';

test('only confirmed payments count as income', () => {
  const now = new Date('2027-01-10T00:00:00Z');
  const plan = { monthlyPriceUsd: 79, annualPriceUsd: 790 };
  const base: IncomeInput = { status: 'active', currentPeriodEnd: new Date('2027-02-01'), billingCycle: 'monthly', customMonthlyFeeUsd: null, stripeSubscriptionId: null, stripeMonthlyUsd: null, stripeLive: null };
  const of = (p: Partial<IncomeInput>) => { const r = incomeOf({ ...base, ...p }, plan, now); return [r.kind, r.monthlyUsd, r.atRiskUsd]; };
  const live = { stripeSubscriptionId: 'sub_1', stripeLive: true };
  assert.deepEqual(of({}), ['free', 0, 0], 'switched on by hand');
  assert.deepEqual(of({ customMonthlyFeeUsd: 50 }), ['custom', 50, 0]);
  assert.deepEqual(of({ ...live, stripeMonthlyUsd: 29 }), ['stripe', 29, 0], 'what Stripe charges, not the price of today');
  assert.deepEqual(of({ ...live, billingCycle: 'annual' }), ['stripe', 65.83, 0]);
  assert.deepEqual(of({ ...live, stripeLive: false }), ['test', 0, 0]);
  assert.deepEqual(of({ ...live, status: 'past_due', stripeMonthlyUsd: 79 }), ['failed', 0, 79]);
  assert.deepEqual(of({ ...live, status: 'cancelled' }), ['none', 0, 0]);
  assert.deepEqual(of({ status: 'trialing' }), ['trial', 0, 0]);
  assert.deepEqual(of({ status: 'trialing', currentPeriodEnd: new Date('2027-01-09') }), ['trial_ended', 0, 0]);
});
