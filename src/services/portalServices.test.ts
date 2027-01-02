import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import { createState, decryptToken, encryptToken, isValidState } from '../lib/socialTokens.ts';
import { isDueForAutoPublish } from './postPublisher.ts';
import { mapStripeStatus, verifyStripeSignature } from './stripeBilling.ts';
import { evaluateEntitlement } from '../utils/saasGrowthEngine.ts';

process.env.APP_URL = 'https://app.example.com';
process.env.LINKEDIN_CLIENT_ID = 'id';
process.env.LINKEDIN_CLIENT_SECRET = 'secret';
process.env.SOCIAL_TOKEN_KEY = crypto.randomBytes(32).toString('base64');

describe('stripe', () => {
  it('accepts only fresh, correctly signed webhooks', () => {
    const now = Date.now();
    const sign = (body: string, t: number, secret = 'whsec') =>
      `t=${t},v1=${crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
    const t = Math.floor(now / 1000);
    assert.equal(verifyStripeSignature('{}', sign('{}', t), 'whsec', now), true);
    assert.equal(verifyStripeSignature('{"a":1}', sign('{}', t), 'whsec', now), false);
    assert.equal(verifyStripeSignature('{}', sign('{}', t, 'wrong'), 'whsec', now), false);
    assert.equal(verifyStripeSignature('{}', sign('{}', t - 301), 'whsec', now), false);
    assert.equal(verifyStripeSignature('{}', sign('{}', t, ''), '', now), false);
    assert.equal(verifyStripeSignature('{}', '', 'whsec', now), false);
  });

  it('does not treat an unfinished first payment as a purchase', () => {
    assert.equal(mapStripeStatus('incomplete'), null);
    assert.equal(mapStripeStatus('active'), 'active');
    assert.equal(mapStripeStatus('unpaid'), 'past_due');
    assert.equal(mapStripeStatus('canceled'), 'cancelled');
  });

  it('allows paid plans and live trials only', () => {
    const now = new Date('2027-01-10T00:00:00Z');
    const ok = (status: string, end: string) => evaluateEntitlement({ status, currentPeriodEnd: end }, now).ok;
    assert.equal(ok('active', '2026-01-01'), true);
    assert.equal(ok('trialing', '2027-01-11'), true);
    assert.equal(ok('trialing', '2027-01-09'), false);
    assert.equal(ok('past_due', '2027-02-01'), false);
    assert.equal(ok('cancelled', '2027-02-01'), false);
  });
});

describe('linkedin', () => {
  it('encrypts tokens and ties them to one workspace', () => {
    const enc = encryptToken('tok', 'ws-a');
    assert.equal(enc.includes('tok'), false);
    assert.equal(decryptToken(enc, 'ws-a'), 'tok');
    assert.throws(() => decryptToken(enc, 'ws-b'));
  });

  it('ties the sign-in to one user, workspace and time window', () => {
    const now = Date.now();
    const state = createState('linkedin', 'u1', 'ws-a', now);
    assert.equal(isValidState('linkedin', state, 'u1', 'ws-a', now), true);
    assert.equal(isValidState('linkedin', state, 'u2', 'ws-a', now), false);
    assert.equal(isValidState('linkedin', state, 'u1', 'ws-b', now), false);
    assert.equal(isValidState('linkedin', state, 'u1', 'ws-a', now + 16 * 60_000), false);
    assert.equal(isValidState('linkedin', `${state}x`, 'u1', 'ws-a', now), false);
    assert.equal(isValidState('meta', state, 'u1', 'ws-a', now), false);
    assert.equal(isValidState('linkedin', 'junk', 'u1', 'ws-a', now), false);
  });

  it('publishes on the day, and never releases an old backlog', () => {
    const at = (iso: string) => new Date(iso).getTime();
    assert.equal(isDueForAutoPublish('2027-01-10', at('2027-01-10T08:59:00Z')), false);
    assert.equal(isDueForAutoPublish('2027-01-10', at('2027-01-10T09:00:00Z')), true);
    assert.equal(isDueForAutoPublish('2027-01-10', at('2027-01-13T09:00:00Z')), false);
    assert.equal(isDueForAutoPublish('', at('2027-01-10T09:00:00Z')), false);
    assert.equal(isDueForAutoPublish('next week', at('2027-01-10T09:00:00Z')), false);
  });
});
