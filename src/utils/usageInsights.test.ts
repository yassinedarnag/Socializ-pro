import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CUSTOMER_PERMISSIONS, roleCan, toCustomerRole, type CustomerRole } from '../config/customerRoles.ts';
import { getReportingPeriod } from './businessIntelligence.ts';
import { buildUsageNotices, findFittingPlan, projectUsage } from './usageInsights.ts';

const plan = (id: string, monthlyPriceUsd: number, posts: number, credits: number, maxTeamSeats: number) => ({ id, name: id, monthlyPriceUsd, maxPostsPerMonth: posts, maxAiCreditsPerMonth: credits, maxTeamSeats });
const plans = [plan('big', 100, 500, 5000, 20), plan('small', 10, 30, 300, 2)];
const month = (ym: string, posts: number, aiCredits = 0) => ({ ym, posts, aiCredits });

describe('usage insights', () => {
  it('projects only after a week of the current month', () => {
    const at = (d: string) => getReportingPeriod('2027-06', new Date(d))!;
    assert.equal(projectUsage(10, at('2027-06-05T00:00:00Z')), null);
    assert.equal(projectUsage(10, at('2027-06-11T00:00:00Z')), 30);
    assert.equal(projectUsage(10, at('2027-08-01T00:00:00Z')), null);
  });

  it('recommends the cheapest plan that covers real use, from finished months only', () => {
    assert.equal(findFittingPlan([month('2027-06', 400)], 1, plans, '2027-06'), null);
    assert.equal(findFittingPlan([month('2027-05', 30), month('2027-06', 400)], 2, plans, '2027-06')!.planId, 'small');
    assert.equal(findFittingPlan([month('2027-05', 30)], 3, plans, '2027-06')!.planId, 'big', 'seats count');
    assert.equal(findFittingPlan([month('2027-01', 400), month('2027-03', 1), month('2027-04', 1), month('2027-05', 1)], 1, plans, '2027-06')!.planId, 'small', 'older than 3 months');
    assert.equal(findFittingPlan([month('2027-05', 900)], 1, plans, '2027-06')!.planId, null);
  });

  it('warns at 80% and at the limit', () => {
    const texts = (used: number, extra = {}) =>
      buildUsageNotices({ posts: { used, limit: 10 }, aiCredits: { used: 0, limit: 10 }, seats: { used: 1, limit: 2 }, status: 'active', currentPeriodEnd: new Date('2027-07-01'), cancelsOn: null, now: new Date('2027-06-10'), ...extra }).map((n) => n.text);
    assert.deepEqual(texts(7), []);
    assert.deepEqual(texts(8), ['You used 8 of 10 posts for this month.']);
    assert.deepEqual(texts(10), ['You used all 10 posts for this month.']);
    assert.equal(texts(0, { status: 'trialing', seats: { used: 3, limit: 2 }, cancelsOn: new Date('2027-06-20') }).length, 3);
  });
});

it('gives each customer role exactly its permissions', () => {
  const allowed = (r: CustomerRole) => CUSTOMER_PERMISSIONS.filter((p) => roleCan(r, p)).join(' ');
  assert.equal(allowed('viewer'), 'view business');
  assert.equal(allowed('editor'), 'view business content design');
  assert.equal(allowed('manager'), 'view business content design approve leads results settings review');
  assert.equal(allowed('account_manager'), 'view business content design approve leads results review');
  assert.deepEqual([allowed('copywriter'), allowed('designer'), allowed('client')], ['view content', 'view design', 'review']);
  assert.equal(allowed('admin'), 'view business content design approve leads results settings team clients review');
  assert.equal(allowed('owner'), CUSTOMER_PERMISSIONS.join(' '));
  assert.deepEqual(['owner', 'cfo', '', 'admin'].map(toCustomerRole), ['viewer', 'viewer', 'viewer', 'admin']);
});
