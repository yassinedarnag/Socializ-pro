import assert from 'node:assert/strict';
import test from 'node:test';
import { canMakeReels } from '../lib/reelRenderer.ts';
import { launchItems } from './launchCheck.ts';

const reels = canMakeReels() ? 'ready' : 'look';

const visitor = { ip: '203.0.113.9', forwarded: true };
const states = (env: Record<string, string>, v = visitor) => Object.fromEntries(launchItems(env as NodeJS.ProcessEnv, v).map((i) => [i.key, i.status]));

const live = {
  NODE_ENV: 'production', APP_URL: 'https://app.example.com', TRUST_PROXY_HOPS: '1', GEMINI_API_KEY: 'hidden-ai',
  STRIPE_SECRET_KEY: 'sk_live_hidden', STRIPE_WEBHOOK_SECRET: 'whsec_hidden',
  LINKEDIN_CLIENT_ID: 'hidden-id', LINKEDIN_CLIENT_SECRET: 'hidden-li', SOCIAL_TOKEN_KEY: Buffer.alloc(32, 1).toString('base64'),
  RESEND_API_KEY: 're_hidden', RESEND_WEBHOOK_SECRET: 'whsec_hidden2', EMAIL_FROM_ADDRESS: 'news@example.com',
};

test('launch check: an empty server and a finished one', () => {
  assert.deepEqual(states({}), { mode: 'missing', address: 'missing', visitors: 'missing', ai: 'missing', reels, media: 'look', payments: 'missing', linkedin: 'missing', meta: 'missing', email: 'missing' });
  assert.deepEqual(states(live), { mode: 'ready', address: 'ready', visitors: 'look', ai: 'ready', reels, media: 'look', payments: 'ready', linkedin: 'ready', meta: 'missing', email: 'ready' });
});

test('launch check: test modes and leftovers are pointed out', () => {
  const s = states({ ...live, APP_URL: 'http://app.example.com', STRIPE_SECRET_KEY: 'sk_test_x', EMAIL_PROVIDER: 'test', OWNER_SETUP_TOKEN: 'x' });
  assert.deepEqual([s.address, s.payments, s.email, s.token], ['missing', 'look', 'look', 'look']);
  const inside = launchItems(live as unknown as NodeJS.ProcessEnv, { ip: '10.0.0.4', forwarded: true }).find((i) => i.key === 'visitors');
  assert.match(inside!.note, /internal address/);
});

test('launch check: no secret ever leaves the server', () => {
  const text = JSON.stringify(launchItems({ ...live, OWNER_SETUP_TOKEN: 'hidden-token' } as unknown as NodeJS.ProcessEnv, visitor));
  assert.ok(!text.includes('hidden'), text);
});
