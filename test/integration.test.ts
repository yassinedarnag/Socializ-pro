/**
 * Runs the real server against a real PostgreSQL database, with fake Stripe and LinkedIn servers.
 *
 * Needs an empty database with the schema pushed, and the usual SQL_* variables. SQL_DB_NAME
 * must contain "test", so this can never write to a live database by accident.
 */
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import pg from 'pg';

const skip = (process.env.SQL_DB_NAME || '').includes('test') ? false : 'set SQL_* with a SQL_DB_NAME containing "test" to run';
const PORT = 3987;
const BASE = `http://127.0.0.1:${PORT}`;
const run = crypto.randomBytes(4).toString('hex');
const SETUP_TOKEN = 'setup-token-for-tests';

let server: ChildProcess;
let pool: pg.Pool;
let serverLog = '';

// ---- fake providers ----
type Call = { method: string; path: string; body: string; headers: http.IncomingHttpHeaders };
const calls: Call[] = [];
const stripeSubs = new Map<string, any>();
let linkedInStatus = 201;
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const path = req.url!;
    calls.push({ method: req.method!, path, body, headers: req.headers });
    const send = (status: number, json: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(json));
    };
    if (path.startsWith('/api.stripe.com/v1/checkout/sessions')) return send(200, { url: 'https://checkout.stripe.com/pay' });
    if (path.startsWith('/api.stripe.com/v1/billing_portal')) return send(200, { url: 'https://billing.stripe.com/p' });
    if (path.startsWith('/api.stripe.com/v1/subscriptions/')) {
      const sub = stripeSubs.get(path.split('/').pop()!);
      if (!sub) return send(404, { error: { message: 'No such subscription' } });
      if (req.method === 'POST') {
        const p = new URLSearchParams(body);
        for (const k of ['workspaceId', 'planId', 'billingCycle']) sub.metadata[k] = p.get(`metadata[${k}]`);
      }
      return send(200, sub);
    }
    if (path.startsWith('/www.linkedin.com/oauth/v2/accessToken')) return send(200, { access_token: 'li-secret-token', expires_in: 5_184_000 });
    if (path.startsWith('/api.linkedin.com/v2/userinfo')) return send(200, { sub: 'member1', name: 'Test Member' });
    if (path.startsWith('/api.linkedin.com/v2/ugcPosts')) {
      // Slow enough for a double click to overlap.
      return setTimeout(() => send(linkedInStatus, linkedInStatus === 201 ? { id: `urn:li:share:${calls.length}` } : { message: 'nope' }), 300);
    }
    return send(404, {});
  });
});
const linkedInPosts = () => calls.filter((c) => c.path.includes('/ugcPosts'));

// ---- helpers ----
async function call(method: string, path: string, opts: { token?: string; body?: unknown; headers?: Record<string, string>; raw?: string } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}), ...opts.headers },
    body: opts.raw ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
}

// Sign-up is rate limited per address, so tests share one "someone else" account.
let strangerAccount: ReturnType<typeof register> | undefined;
const stranger = () => (strangerAccount ??= register('stranger'));

let earlyAccount: Awaited<ReturnType<typeof register>>;

async function register(name: string) {
  const r = await call('POST', '/api/auth/register', {
    body: { email: `${name}-${run}@example.com`, username: `${name}-${run}`, displayName: name, businessName: `${name} Shop`, password: 'correct horse 9' },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const token = r.body.token as string;
  const boot = await call('GET', '/api/bootstrap', { token });
  assert.equal(boot.status, 200, JSON.stringify(boot.body));
  return { token, ws: boot.body.activeWorkspaceId as string, uid: boot.body.user.uid as string };
}

function stripeEvent(type: string, object: unknown) {
  const raw = JSON.stringify({ type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const v1 = crypto.createHmac('sha256', 'whsec_test').update(`${t}.${raw}`).digest('hex');
  return call('POST', '/api/webhooks/stripe', { raw, headers: { 'Stripe-Signature': `t=${t},v1=${v1}` } });
}

const overview = async (u: { token: string; ws: string }) => (await call('GET', `/api/customer/overview?workspaceId=${u.ws}`, { token: u.token })).body;

async function connectLinkedIn(u: { token: string; ws: string }) {
  const start = await call('POST', '/api/customer/linkedin/start', { token: u.token, body: { workspaceId: u.ws } });
  assert.equal(start.status, 200, JSON.stringify(start.body));
  const state = new URL(start.body.url).searchParams.get('state')!;
  const done = await call('POST', '/api/customer/linkedin/complete', { token: u.token, body: { workspaceId: u.ws, code: 'code', state } });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  return state;
}

async function createPost(u: { token: string; ws: string }, platform = 'LinkedIn', extra = {}) {
  const r = await call('POST', '/api/customer/posts/quick-create', { token: u.token, body: { workspaceId: u.ws, platform, topic: 'Opening day', ...extra } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.post;
}

before(async () => {
  if (skip) return;
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  pool = new pg.Pool({ host: process.env.SQL_HOST, user: process.env.SQL_USER, password: process.env.SQL_PASSWORD, database: process.env.SQL_DB_NAME });
  // A previous run may have left an owner, which would close owner setup.
  await pool.query(`DELETE FROM local_auth_accounts WHERE role = 'owner'`);
  server = spawn(process.execPath, ['--import', 'tsx', '--import', './test/fake-providers.mjs', 'server.ts'], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(PORT),
      FAKE_PROVIDER_URL: `http://127.0.0.1:${(fake.address() as AddressInfo).port}`,
      APP_URL: 'https://app.example.com',
      OWNER_SETUP_TOKEN: SETUP_TOKEN,
      STRIPE_SECRET_KEY: 'sk_test_x',
      STRIPE_WEBHOOK_SECRET: 'whsec_test',
      LINKEDIN_CLIENT_ID: 'li-id',
      LINKEDIN_CLIENT_SECRET: 'li-secret',
      SOCIAL_TOKEN_KEY: crypto.randomBytes(32).toString('base64'),
      GEMINI_API_KEY: '',
      TRUST_PROXY_HOPS: '1',
      PUBLISH_INTERVAL_SECONDS: '1',
      HEALTH_INTERVAL_SECONDS: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout!.on('data', (d) => (serverLog += d));
  server.stderr!.on('data', (d) => (serverLog += d));
  for (let i = 0; i < 120; i += 1) {
    if (await fetch(`${BASE}/api/health`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server did not start:\n${serverLog.slice(-3000)}`);
});

after(async () => {
  if (skip) return;
  server?.kill('SIGKILL');
  fake.close();
  fake.closeAllConnections();
  await pool?.end();
});

test('an owner can still be created after customers sign up, but only with the token', { skip }, async () => {
  earlyAccount = await register('early');
  const cfg = await call('GET', '/api/auth/config');
  assert.equal(cfg.body.ownerSetupAvailable, true);
  assert.equal(cfg.body.ownerSetupTokenRequired, true);

  const setup = (email: string, setupToken?: string) =>
    call('POST', '/api/auth/setup', { body: { email, username: email.split('@')[0], displayName: 'Owner', password: 'correct horse 9', setupToken } });
  assert.equal((await setup(`owner-${run}@example.com`)).status, 403);
  assert.equal((await setup(`owner-${run}@example.com`, 'wrong')).status, 403);
  assert.equal((await setup(`early-${run}@example.com`, SETUP_TOKEN)).status, 409, 'must not take over a customer account');

  const ok = await setup(`owner-${run}@example.com`, SETUP_TOKEN);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal((await setup(`second-${run}@example.com`, SETUP_TOKEN)).status, 409);

  // The rest of the owner checks reuse this session.
  const token = ok.body.token as string;
  const boot = (await call('GET', '/api/bootstrap', { token })).body;
  const ws = boot.activeWorkspaceId as string;

  // Approving one campaign leaves the other one alone.
  const make = async (name: string, budgetUsd: number) => {
    const r = await call('POST', '/api/campaigns', { token, body: { workspaceId: ws, name, objective: 'x', budgetUsd } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
  };
  await make(`small-${run}`, 1000);
  await make(`huge-${run}`, 500_000);
  const { rows: aprs } = await pool.query(`SELECT a.id FROM approvals a JOIN campaigns c ON c.id = a.entity_id WHERE c.name = $1`, [`small-${run}`]);
  assert.equal(aprs.length, 1);
  const decided = await call('POST', `/api/approvals/${aprs[0].id}/decide`, { token, body: { workspaceId: ws, decision: 'approved', comments: 'ok' } });
  assert.equal(decided.status, 200, JSON.stringify(decided.body));
  const { rows: camps } = await pool.query(`SELECT name, status FROM campaigns WHERE name LIKE $1 ORDER BY budget_usd`, [`%-${run}`]);
  assert.deepEqual(camps.map((c) => c.status), ['approved', 'pending_approval']);

  // The seeded contract approval releases its own contract only.
  const { rows: seeded } = await pool.query(`SELECT id, entity_id FROM approvals WHERE workspace_id = $1 AND category = 'contract' AND status = 'pending'`, [ws]);
  await pool.query(`INSERT INTO contracts SELECT (jsonb_populate_record(c, jsonb_build_object('id', c.id || '-copy'))).* FROM contracts c WHERE id = $1`, [seeded[0].entity_id]);
  await call('POST', `/api/approvals/${seeded[0].id}/decide`, { token, body: { workspaceId: ws, decision: 'approved' } });
  const { rows: cons } = await pool.query(`SELECT status FROM contracts WHERE id LIKE $1 ORDER BY id`, [`${seeded[0].entity_id}%`]);
  assert.deepEqual(cons.map((c) => c.status), ['active', 'awaiting_approval']);

  // Labs are off for the owner too.
  for (const path of ['/api/media/podcast', '/api/media/generate-3d', '/api/agents/council-debate', '/api/training-jobs', '/api/resources/human-staff']) {
    assert.equal((await call('POST', path, { token, body: { workspaceId: ws } })).status, 404, path);
  }
});

test('customers are kept out of company tools and other workspaces', { skip }, async () => {
  const a = await register('ann');
  const b = await stranger();
  for (const path of ['/api/ai-providers', '/api/mcp-servers', '/api/analytics/nl2sql', '/api/campaigns']) {
    assert.equal((await call('POST', path, { token: a.token, body: { workspaceId: a.ws } })).status, 403, path);
  }
  assert.equal((await call('GET', `/api/customer/overview?workspaceId=${b.ws}`, { token: a.token })).status, 403);
  assert.equal((await call('POST', '/api/customer/linkedin/start', { token: a.token, body: { workspaceId: b.ws } })).status, 403);
  assert.equal((await call('POST', '/api/customer/approval-link', { token: a.token, body: { workspaceId: b.ws } })).status, 403);
});

test('the approval link is separate from the public lead form and can be replaced', { skip }, async () => {
  const u = await register('link');
  const post = await createPost(u);
  assert.equal((await call('GET', `/api/public/approval-board/${u.ws}`)).status, 404);

  const link = async (rotate = false) => (await call('POST', '/api/customer/approval-link', { token: u.token, body: { workspaceId: u.ws, rotate } })).body.token as string;
  const first = await link();
  assert.equal(await link(), first, 'the link is stable');
  const board = await call('GET', `/api/public/approval-board/${first}`);
  assert.equal(board.status, 200);
  assert.equal(JSON.stringify(board.body).includes(u.ws), false);

  // Approving by link cannot reopen a post that is already out.
  await pool.query(`UPDATE posts SET status = 'published' WHERE id = $1`, [post.id]);
  await call('POST', `/api/public/approval-board/${first}/approve`, { body: { postIds: [post.id], action: 'approve' } });
  assert.equal((await pool.query(`SELECT status FROM posts WHERE id = $1`, [post.id])).rows[0].status, 'published');

  const second = await link(true);
  assert.notEqual(second, first);
  assert.equal((await call('GET', `/api/public/approval-board/${first}`)).status, 404);
});

test('sign up, pay, generate, approve, publish', { skip }, async () => {
  const u = await register('path');
  const before = await overview(u);
  assert.equal(before.subscription.status, 'trialing');

  // Pay. Asking for a plan never grants it.
  const buy = await call('POST', '/api/customer/upgrade-plan', { token: u.token, body: { workspaceId: u.ws, planSlug: 'scale' } });
  assert.deepEqual([buy.status, buy.body.checkoutUrl], [200, 'https://checkout.stripe.com/pay']);
  const scale = before.plans.find((p: any) => p.slug === 'scale');
  const checkout = new URLSearchParams(calls.filter((c) => c.path.includes('/checkout/sessions')).at(-1)!.body);
  assert.equal(checkout.get('line_items[0][price_data][unit_amount]'), String(scale.monthlyPriceUsd * 100));
  assert.equal(checkout.get('subscription_data[metadata][workspaceId]'), u.ws);
  assert.equal((await overview(u)).subscription.status, 'trialing');

  const now = Math.floor(Date.now() / 1000);
  const subId = `sub_${run}`;
  stripeSubs.set(subId, {
    id: subId,
    status: 'incomplete',
    customer: 'cus_1',
    metadata: { workspaceId: u.ws, planId: scale.id, billingCycle: 'monthly' },
    items: { data: [{ id: 'si_1', current_period_start: now, current_period_end: now + 2_592_000, price: { product: 'prod_1' } }] },
  });
  const forged = await call('POST', '/api/webhooks/stripe', { body: { type: 'checkout.session.completed', data: { object: { subscription: subId } } }, headers: { 'Stripe-Signature': `t=${now},v1=${'0'.repeat(64)}` } });
  assert.equal(forged.status, 400);
  assert.equal((await stripeEvent('customer.subscription.created', { id: subId })).status, 200);
  assert.equal((await overview(u)).subscription.status, 'trialing', 'an unfinished payment changes nothing');

  stripeSubs.get(subId).status = 'active';
  assert.equal((await stripeEvent('checkout.session.completed', { subscription: subId })).status, 200);
  const paid = await overview(u);
  assert.deepEqual([paid.subscription.status, paid.subscription.plan.slug, paid.subscription.canManageBilling], ['active', 'scale', true]);

  // Changing plan updates the existing subscription instead of selling a second one.
  const checkouts = calls.filter((c) => c.path.includes('/checkout/sessions')).length;
  const change = await call('POST', '/api/customer/upgrade-plan', { token: u.token, body: { workspaceId: u.ws, planSlug: 'starter' } });
  assert.deepEqual(change.body, { updated: true });
  assert.equal(calls.filter((c) => c.path.includes('/checkout/sessions')).length, checkouts);
  assert.equal((await overview(u)).subscription.plan.slug, 'starter');

  // Connect LinkedIn.
  const state = await connectLinkedIn(u);
  const other = await stranger();
  assert.equal((await call('POST', '/api/customer/linkedin/complete', { token: other.token, body: { workspaceId: other.ws, code: 'c', state } })).status, 400);
  const { rows: conn } = await pool.query(`SELECT access_token_enc FROM social_connections WHERE workspace_id = $1`, [u.ws]);
  assert.equal(conn[0].access_token_enc.includes('li-secret-token'), false);
  assert.equal(JSON.stringify(await overview(u)).includes('access_token'), false);

  // Generate: always a draft, and a draft cannot be published.
  const post = await createPost(u, 'LinkedIn', { scheduledFor: '2020-01-01' });
  assert.equal(post.status, 'draft');
  const publish = (id: string) => call('POST', `/api/customer/posts/${id}/publish`, { token: u.token, body: { workspaceId: u.ws } });
  assert.equal((await publish(post.id)).status, 409);
  assert.equal(linkedInPosts().length, 0);

  // Approve through the client link, then edit: the approval no longer counts.
  const { token: board } = (await call('POST', '/api/customer/approval-link', { token: u.token, body: { workspaceId: u.ws } })).body;
  const approve = () => call('POST', `/api/public/approval-board/${board}/approve`, { body: { postIds: [post.id], action: 'approve' } });
  assert.equal((await approve()).status, 200);
  const edited = await call('PATCH', `/api/customer/posts/${post.id}`, { token: u.token, body: { workspaceId: u.ws, caption: 'Final text' } });
  assert.equal(edited.body.post?.status ?? edited.body.status, 'pending_review', JSON.stringify(edited.body));
  assert.equal((await publish(post.id)).status, 409);
  await approve();

  // Publish: a double click posts once.
  const results = await Promise.all([publish(post.id), publish(post.id)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal(linkedInPosts().length, 1);
  const sent = linkedInPosts()[0];
  assert.equal(sent.headers.authorization, 'Bearer li-secret-token');
  const payload = JSON.parse(sent.body);
  assert.equal(payload.author, 'urn:li:person:member1');
  assert.match(payload.specificContent['com.linkedin.ugc.ShareContent'].shareCommentary.text, /^Final text/);
  const live = (await overview(u)).posts.find((p: any) => p.id === post.id);
  assert.equal(live.status, 'published');
  assert.match(live.publishedUrl, /^https:\/\/www\.linkedin\.com\/feed\/update\/urn:li:share:/);
  assert.equal((await publish(post.id)).status, 409);
  assert.equal((await call('PATCH', `/api/customer/posts/${post.id}`, { token: u.token, body: { workspaceId: u.ws, status: 'draft' } })).status, 409);

  // Cancelling stops new content but keeps the customer's data readable.
  stripeSubs.get(subId).status = 'canceled';
  await stripeEvent('customer.subscription.deleted', { id: subId });
  assert.equal((await overview(u)).subscription.status, 'cancelled');
  assert.equal((await call('POST', '/api/customer/posts/quick-create', { token: u.token, body: { workspaceId: u.ws, platform: 'LinkedIn', topic: 'x' } })).status, 402);
});

test('the scheduler publishes approved, due LinkedIn posts and nothing else', { skip }, async () => {
  const u = await register('sched');
  await connectLinkedIn(u);
  const sentBefore = linkedInPosts().length;
  const past = new Date(Date.now() - 34 * 3_600_000).toISOString().slice(0, 10);
  const future = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const [due, draft, later, insta] = [
    await createPost(u, 'LinkedIn', { scheduledFor: past }),
    await createPost(u, 'LinkedIn', { scheduledFor: past }),
    await createPost(u, 'LinkedIn', { scheduledFor: future }),
    await createPost(u, 'Instagram', { scheduledFor: past }),
  ];
  for (const p of [due, later, insta]) {
    assert.equal((await call('PATCH', `/api/customer/posts/${p.id}`, { token: u.token, body: { workspaceId: u.ws, status: 'scheduled' } })).status, 200);
  }
  // A row marked scheduled before approvals were recorded must not go out by itself.
  await pool.query(`UPDATE posts SET status = 'scheduled', approved_at = NULL WHERE id = $1`, [draft.id]);

  const status = async (id: string) => (await pool.query(`SELECT status FROM posts WHERE id = $1`, [id])).rows[0].status;
  for (let i = 0; i < 40 && (await status(due.id)) !== 'published'; i += 1) await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(await Promise.all([due, draft, later, insta].map((p) => status(p.id))), ['published', 'scheduled', 'scheduled', 'scheduled']);
  assert.equal(linkedInPosts().length, sentBefore + 1);

  // A refusal is shown to the customer and can be retried.
  linkedInStatus = 401;
  const publish = () => call('POST', `/api/customer/posts/${later.id}/publish`, { token: u.token, body: { workspaceId: u.ws } });
  const failed = await publish();
  assert.equal(failed.status, 502);
  assert.match(failed.body.error, /Reconnect LinkedIn/);
  linkedInStatus = 201;
  assert.equal((await publish()).status, 200);
});

test('business review: goal, real sales, action and written review', { skip }, async () => {
  const u = await register('review');
  const outsider = await stranger();
  const ym = new Date().toISOString().slice(0, 7);
  const day = new Date().toISOString().slice(0, 10);
  const lastMonth = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5)) - 2, 1)).toISOString().slice(0, 7);
  const as = (who: { token: string }) => (method: string, path: string, body?: object) =>
    call(method, body ? path : `${path}${path.includes('?') ? '&' : '?'}workspaceId=${u.ws}`, { token: who.token, body: body && { workspaceId: u.ws, ...body } });
  const mine = as(u);
  const view = async () => (await mine('GET', `/api/customer/intelligence?period=${ym}`)).body;
  const metric = (v: any, key: string) => v.metrics.find((m: any) => m.key === key);

  // Empty: unknown stays unknown, and there is nothing to review.
  const start = await view();
  assert.equal(metric(start, 'revenue').value, null);
  assert.deepEqual([start.goals, start.transactions, start.findings, start.review], [[], [], [], null]);
  assert.equal((await mine('POST', '/api/customer/reviews/generate', { period: ym })).status, 409);

  // Goal.
  assert.equal((await mine('PUT', '/api/customer/goals', { metric: 'revenue', period: ym, targetValue: 500 })).status, 200);
  assert.equal((await mine('PUT', '/api/customer/goals', { metric: 'revenue', period: ym, targetValue: 1000 })).status, 200);
  assert.equal((await mine('PUT', '/api/customer/goals', { metric: 'revenue', period: lastMonth, targetValue: 1 })).status, 409);
  assert.equal((await mine('PUT', '/api/customer/goals', { metric: 'vibes', period: ym, targetValue: 1 })).status, 400);

  // A won lead becomes one customer and one sale, however often the button is pressed.
  const lead = (await mine('POST', '/api/customer/leads', { name: 'Dana', leadSource: 'LinkedIn', monthlyValueUsd: 9999 })).body.lead;
  const convert = () => mine('POST', `/api/customer/leads/${lead.id}/convert-to-revenue`, { revenueUsd: 600 });
  assert.deepEqual((await Promise.all([convert(), convert()])).map((r) => r.status).sort(), [200, 409]);

  // More sales, a refund, and bad input.
  const add = (body: object) => mine('POST', '/api/customer/transactions', { amountUsd: 100, occurredOn: day, ...body });
  assert.equal((await add({ amountUsd: 450.5, clientId: lead.id })).status, 201);
  assert.equal((await add({ kind: 'refund', amountUsd: 50.5 })).status, 201);
  const mistake = await add({ amountUsd: 777 });
  assert.equal((await add({ occurredOn: '2090-01-01' })).status, 400);
  assert.equal((await add({ amountUsd: -5 })).status, 400);
  const foreignLead = (await call('POST', '/api/customer/leads', { token: outsider.token, body: { workspaceId: outsider.ws, name: 'Foreign' } })).body.lead;
  assert.equal((await add({ clientId: foreignLead.id })).status, 404, 'cannot link another workspace\'s customer');
  assert.equal((await mine('DELETE', `/api/customer/transactions/${mistake.body.transaction.id}`)).status, 200);
  assert.ok((await pool.query('SELECT voided_at FROM business_transactions WHERE id = $1', [mistake.body.transaction.id])).rows[0].voided_at);

  const result = await view();
  assert.equal(metric(result, 'revenue').value, 1000);
  assert.equal(metric(result, 'new_customers').value, 1);
  assert.equal(result.goals.length, 1);
  assert.deepEqual([result.goals[0].status, result.goals[0].pct], ['reached', 100]);
  assert.deepEqual(result.contributions[0], { source: 'LinkedIn', leads: 1, revenueUsd: 1050.5 });
  assert.equal(result.dataSources.find((s: any) => s.key === 'website').status, 'not_connected');

  // A post marked as published by hand counts in the month.
  const post = await createPost(u);
  assert.equal((await mine('POST', '/api/customer/actions', { period: ym, findingKey: 'made-up' })).status, 409);
  const action = await mine('POST', '/api/customer/actions', { period: ym, findingKey: 'waiting-drafts' });
  assert.deepEqual([action.status, action.body.action.goalMetric], [201, 'posts_published']);
  await mine('PATCH', `/api/customer/posts/${post.id}`, { status: 'published' });
  assert.equal(metric(await view(), 'posts_published').value, 1);
  assert.equal((await mine('PATCH', `/api/customer/actions/${action.body.action.id}`, { status: 'done' })).body.action.status, 'done');

  // Review: saved, honest about its source, and unchanged by later sales until rewritten.
  const written = await mine('POST', '/api/customer/reviews/generate', { period: ym });
  assert.equal(written.status, 200, JSON.stringify(written.body));
  assert.equal(written.body.review.summarySource, 'rules');
  assert.equal(written.body.review.isFinal, false);
  assert.match(written.body.review.summary, /Revenue: \$1000/);
  await add({ amountUsd: 1 });
  assert.match((await view()).review.summary, /Revenue: \$1000\b/);
  await mine('POST', '/api/customer/reviews/generate', { period: ym });
  assert.match((await view()).review.summary, /Revenue: \$1001/);

  // Audit history, and no access for anyone else.
  const { rows: audit } = await pool.query(`SELECT action FROM audit_logs WHERE workspace_id = $1`, [u.ws]);
  for (const a of ['customer.goal_set', 'customer.sale_recorded', 'customer.transaction_voided', 'customer.action_done', 'customer.review_generated']) {
    assert.ok(audit.some((r) => r.action === a), a);
  }
  const theirs = as(outsider);
  for (const [method, path, body] of [
    ['GET', `/api/customer/intelligence?period=${ym}`, undefined],
    ['PUT', '/api/customer/goals', { metric: 'revenue', period: ym, targetValue: 1 }],
    ['POST', '/api/customer/transactions', { amountUsd: 1, occurredOn: day }],
    ['DELETE', `/api/customer/goals/${result.goals[0].id}`, undefined],
    ['POST', '/api/customer/reviews/generate', { period: ym }],
  ] as const) {
    assert.equal((await theirs(method, path, body)).status, 403, path);
  }
  // Naming your own workspace does not help with someone else's record.
  const cross = await call('DELETE', `/api/customer/goals/${result.goals[0].id}?workspaceId=${outsider.ws}`, { token: outsider.token });
  assert.equal(cross.status, 404);
});

test('health and radar: daily check, opportunity, action and its real result', { skip }, async () => {
  const u = await register('radar');
  const other = await stranger();
  const ym = new Date().toISOString().slice(0, 7);
  const mine = (method: string, path: string, body?: object) =>
    call(method, body ? path : `${path}?workspaceId=${u.ws}`, { token: u.token, body: body && { workspaceId: u.ws, ...body } });
  const health = async () => (await mine('GET', '/api/customer/health')).body;
  const radar = async () => (await mine('GET', '/api/customer/radar')).body;
  const statusOf = (h: any, key: string) => h.checks.find((c: any) => c.key === key).status;
  const addLead = async (name: string, ageDays: number, monthlyValueUsd = 0) => {
    const { lead } = (await mine('POST', '/api/customer/leads', { name, leadSource: 'Web', monthlyValueUsd })).body;
    await pool.query(`UPDATE clients SET created_at = now() - make_interval(days => $2) WHERE id = $1`, [lead.id, ageDays]);
    return lead.id as string;
  };
  const snapshots = async (ws: string) => (await pool.query('SELECT * FROM health_snapshots WHERE workspace_id = $1 ORDER BY day', [ws])).rows;
  const waitForSnapshot = async () => {
    for (let i = 0; i < 40 && (await snapshots(u.ws)).length === 0; i++) await new Promise((r) => setTimeout(r, 100));
    return snapshots(u.ws);
  };

  // Empty business: nothing is judged and nothing is suggested.
  const start = await health();
  assert.ok(start.checks.every((c: any) => c.status === 'unknown'));
  assert.deepEqual((await radar()).opportunities, []);

  // A waiting lead shows up in both places, and the customer's own limit decides.
  const dana = await addLead('Dana', 5, 800);
  const erik = await addLead('Erik', 4);
  assert.equal(statusOf(await health(), 'lead_response'), 'watch');
  assert.equal((await mine('PUT', '/api/customer/health/limits', { leadWaitDays: 0, postGapDays: 7 })).status, 400);
  assert.equal((await mine('PUT', '/api/customer/health/limits', { leadWaitDays: 10, postGapDays: 7 })).status, 200);
  assert.equal(statusOf(await health(), 'lead_response'), 'good');
  assert.equal((await radar()).total, 0);
  await mine('PUT', '/api/customer/health/limits', { leadWaitDays: 2, postGapDays: 7 });
  const found = (await radar()).opportunities;
  assert.deepEqual(found.map((o: any) => [o.clientId, o.estimateUsd]), [[dana, 800], [erik, null]]);

  // The monitor saves one check a day by itself, and compares it with the day before.
  await waitForSnapshot();
  await pool.query('DELETE FROM health_snapshots WHERE workspace_id = $1', [u.ws]);
  await pool.query(`INSERT INTO health_snapshots (id, workspace_id, day, checks) VALUES ($1, $2, to_char(now() AT TIME ZONE 'utc' - interval '1 day', 'YYYY-MM-DD'), $3)`, [
    `hs-${run}`,
    u.ws,
    JSON.stringify([{ key: 'lead_response', status: 'good' }]),
  ]);
  for (let i = 0; i < 40 && (await snapshots(u.ws)).length < 2; i++) await new Promise((r) => setTimeout(r, 100));
  const watched = await health();
  assert.equal(watched.daysMonitored, 2);
  assert.deepEqual(watched.changes.map((c: any) => [c.key, c.from, c.to]), [['lead_response', 'good', 'problem']]);

  // Accept one, hide the other. Both leave the list; a second click changes nothing.
  const decide = (o: any, status: string) => mine('POST', '/api/customer/actions', { period: ym, findingKey: o.key, status });
  const [accepted] = await Promise.all([decide(found[0], 'open'), decide(found[0], 'open')]);
  assert.equal(accepted.status, 201, JSON.stringify(accepted.body));
  assert.equal(accepted.body.action.sourceModule, 'opportunity_radar');
  assert.equal((await decide(found[1], 'dismissed')).status, 201);
  let view = await radar();
  assert.equal(view.total, 0);
  assert.equal(view.actions.length, 1);
  assert.deepEqual(view.actions[0].outcome, { movedTo: null, salesUsd: null });
  assert.equal((await mine('POST', '/api/customer/actions', { period: ym, findingKey: 'radar:waiting_lead:nobody' })).status, 409);

  // Do it: message, then win the deal. The result comes from the records.
  const draft = await mine('POST', `/api/customer/leads/${dana}/ai-followup`, { channel: 'email' });
  assert.match(draft.body.message, /Dana/);
  assert.equal((await mine('POST', `/api/customer/leads/${dana}/convert-to-revenue`, { revenueUsd: 640 })).status, 200);
  await mine('PATCH', `/api/customer/actions/${view.actions[0].id}`, { status: 'done' });
  view = await radar();
  assert.deepEqual([view.actions[0].status, view.actions[0].outcome], ['done', { movedTo: 'won', salesUsd: 640 }]);
  const review = (await call('GET', `/api/customer/intelligence?workspaceId=${u.ws}&period=${ym}`, { token: u.token })).body;
  assert.ok(review.actions.some((a: any) => a.id === view.actions[0].id), 'the Business Review shows the same action');

  // Without AI, the explanation is built from the checks.
  const explained = await mine('POST', '/api/customer/health/explain', {});
  assert.deepEqual([explained.status, explained.body.source], [200, 'rules']);

  // Another customer sees none of it.
  for (const path of ['/api/customer/health', '/api/customer/radar']) {
    assert.equal((await call('GET', `${path}?workspaceId=${u.ws}`, { token: other.token })).status, 403, path);
  }
  assert.equal((await call('PUT', '/api/customer/health/limits', { token: other.token, body: { workspaceId: u.ws, leadWaitDays: 1, postGapDays: 1 } })).status, 403);
  const foreign = await call('POST', '/api/customer/actions', { token: other.token, body: { workspaceId: other.ws, period: ym, findingKey: found[1].key } });
  assert.equal(foreign.status, 409);

  // Trial over: results stay readable, but paid work and daily checks stop.
  await pool.query(`UPDATE workspace_subscriptions SET status = 'trialing', current_period_end = now() - interval '1 day' WHERE workspace_id = $1`, [u.ws]);
  await pool.query('DELETE FROM health_snapshots WHERE workspace_id = $1', [u.ws]);
  for (const path of ['/api/customer/health/explain', '/api/customer/reviews/generate']) {
    assert.equal((await mine('POST', path, { period: ym })).status, 402, path);
  }
  assert.equal((await mine('GET', '/api/customer/health')).status, 200);
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal((await snapshots(u.ws)).length, 0);
});

test('team: invite, join, write, review, approve, leave; and staying signed in', { skip }, async () => {
  const owner = earlyAccount;
  const other = await stranger();
  const ws = owner.ws;
  await pool.query(`UPDATE workspace_subscriptions SET plan_id = 'plan-growth' WHERE workspace_id = $1`, [ws]);
  const as = (token: string) => (method: string, path: string, body?: object) =>
    call(method, body ? path : `${path}${path.includes('?') ? '&' : '?'}workspaceId=${ws}`, { token, body: body && { workspaceId: ws, ...body } });
  const boss = as(owner.token);
  const mail = (name: string) => `${name}-${run}@example.com`;
  const invite = async (name: string, role: string, by = boss) => {
    const r = await by('POST', '/api/customer/team', { email: mail(name).toUpperCase(), displayName: name, role });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body as { memberId: string; inviteToken: string };
  };
  const join = (token: string, name: string) => call('POST', '/api/auth/invitation/register', { body: { token, displayName: name, password: 'correct horse 9' } });

  // Knowing the invited email is not enough: only the link lets someone in.
  const eva = await invite('eva', 'editor');
  const info = await call('POST', '/api/auth/invitation', { body: { token: eva.inviteToken } });
  assert.deepEqual([info.body.email, info.body.role, info.body.hasAccount], [mail('eva'), 'editor', false]);
  assert.equal((await call('POST', '/api/auth/invitation', { body: { token: 'wrong' } })).status, 404);
  const wrongPerson = await call('POST', '/api/customer/invitations/accept', { token: other.token, body: { token: eva.inviteToken } });
  assert.equal(wrongPerson.status, 403);
  const sameEmail = await pool.query(`UPDATE local_auth_accounts SET email = $1 WHERE uid = $2 RETURNING uid`, [mail('eva'), other.uid]);
  assert.equal(sameEmail.rowCount, 1);
  assert.equal((await as(other.token)('GET', '/api/customer/overview')).status, 403, 'a matching email gives no access');
  await pool.query(`UPDATE local_auth_accounts SET email = $1 WHERE uid = $2`, [mail('stranger'), other.uid]);

  // A replaced link stops working, an expired one too, and a used one cannot be used twice.
  const fresh = (await boss('POST', `/api/customer/team/${eva.memberId}/invite-link`, {})).body.inviteToken;
  assert.equal((await join(eva.inviteToken, 'Eva')).status, 404);
  await pool.query(`UPDATE workspace_members SET invite_expires_at = now() - interval '1 minute' WHERE id = $1`, [eva.memberId]);
  assert.equal((await join(fresh, 'Eva')).status, 404);
  const evaLink = (await boss('POST', `/api/customer/team/${eva.memberId}/invite-link`, {})).body.inviteToken;
  const joined = await Promise.all([join(evaLink, 'Eva'), join(evaLink, 'Eva')]);
  // The loser is told the link was used or that the account exists, depending on timing.
  assert.equal(joined.filter((r) => r.status === 201).length, 1);
  assert.ok(joined.some((r) => [404, 409].includes(r.status)));
  assert.equal((await join(evaLink, 'Eva')).status, 404);
  const evaToken = joined.find((r) => r.status === 201)!.body.token as string;
  const editor = as(evaToken);

  // She sees this workspace and no other, and did not get one of her own.
  const boot = (await call('GET', '/api/bootstrap', { token: evaToken })).body;
  assert.deepEqual(boot.workspaces.map((w: any) => w.id), [ws]);
  assert.deepEqual(Object.keys(boot).sort(), ['activeWorkspaceId', 'user', 'workspaces']);
  assert.equal((await editor('GET', '/api/customer/overview')).body.role, 'editor');
  assert.equal((await call('GET', `/api/customer/overview?workspaceId=${other.ws}`, { token: evaToken })).status, 403);

  // An existing account joins by signing in with the invited email, and keeps its own workspace.
  const max = await invite('stranger', 'manager');
  assert.equal((await call('POST', '/api/auth/invitation', { body: { token: max.inviteToken } })).body.hasAccount, true);
  assert.equal((await join(max.inviteToken, 'Fake')).status, 409, 'cannot take over an existing account');
  assert.equal((await call('POST', '/api/customer/invitations/accept', { token: other.token, body: { token: max.inviteToken } })).status, 200);
  const manager = as(other.token);
  assert.deepEqual((await call('GET', '/api/bootstrap', { token: other.token })).body.workspaces.map((w: any) => w.id), [other.ws, ws]);

  // The editor writes and sends for review, but no road leads to publishing.
  const post = (await editor('POST', '/api/customer/posts/quick-create', { platform: 'LinkedIn', topic: 'Spring offer' })).body.post;
  const patch = (who: typeof boss, body: object) => who('PATCH', `/api/customer/posts/${post.id}`, body);
  for (const [method, path, body] of [
    ['PATCH', `/api/customer/posts/${post.id}`, { status: 'scheduled' }],
    ['PATCH', `/api/customer/posts/${post.id}`, { status: 'published' }],
    ['POST', '/api/customer/posts/bulk-approve', {}],
    ['POST', `/api/customer/posts/${post.id}/publish`, {}],
    ['POST', '/api/customer/approval-link', {}],
    ['POST', `/api/customer/posts/${post.id}/comments`, { body: 'no', requestChanges: true }],
    ['PUT', '/api/customer/brand-kit', { businessName: 'x' }],
    ['POST', '/api/customer/leads', { name: 'x' }],
    ['POST', '/api/customer/transactions', { amountUsd: 5, occurredOn: '2026-01-01' }],
    ['POST', '/api/customer/linkedin/start', {}],
    ['POST', '/api/customer/team', { email: mail('friend'), role: 'viewer' }],
    ['POST', '/api/customer/upgrade-plan', { planSlug: 'growth' }],
  ] as const) {
    assert.equal((await editor(method, path, body)).status, 403, `${method} ${path}`);
  }
  assert.equal((await patch(editor, { status: 'pending_review' })).status, 200);

  // The manager sends it back with a comment, the editor fixes it, the manager approves.
  assert.equal((await manager('POST', `/api/customer/posts/${post.id}/comments`, { body: 'Shorter, please', requestChanges: true })).status, 201);
  assert.equal((await pool.query('SELECT status FROM posts WHERE id = $1', [post.id])).rows[0].status, 'draft');
  await editor('POST', `/api/customer/posts/${post.id}/comments`, { body: 'Done' });
  const talk = (await manager('GET', `/api/customer/posts/${post.id}/comments`)).body.comments;
  assert.deepEqual(talk.map((c: any) => [c.authorName, c.body]), [['stranger', 'Shorter, please'], ['Eva', 'Done']]);
  assert.equal((await patch(manager, { status: 'scheduled', scheduledFor: '2099-01-01' })).status, 200);

  // After approval, saving without a change keeps it. Changing the text or the date takes it back.
  const saved = (await patch(editor, { status: 'scheduled', scheduledFor: '2099-01-01' })).body.post;
  assert.ok(saved.status === 'scheduled' && saved.approvedAt);
  assert.equal((await editor('DELETE', `/api/customer/posts/${post.id}`)).status, 404);
  const moved = (await patch(editor, { status: 'scheduled', scheduledFor: '2026-01-01' })).body.post;
  assert.deepEqual([moved.status, moved.approvedAt], ['pending_review', null]);

  // Managers do not run the team. Admins do, except for other admins and billing.
  assert.equal((await manager('DELETE', `/api/customer/team/${eva.memberId}`)).status, 403);
  assert.equal((await boss('PATCH', `/api/customer/team/${max.memberId}`, { role: 'admin' })).status, 200);
  assert.equal((await manager('POST', '/api/customer/team', { email: mail('zed'), role: 'admin' })).status, 403);
  assert.equal((await manager('PATCH', `/api/customer/team/${eva.memberId}`, { role: 'admin' })).status, 403);
  assert.equal((await manager('PATCH', `/api/customer/team/${max.memberId}`, { role: 'viewer' })).status, 403);
  assert.equal((await manager('POST', '/api/customer/upgrade-plan', { planSlug: 'scale' })).status, 403);
  assert.equal((await boss('PATCH', `/api/customer/team/${eva.memberId}`, { role: 'owner' })).status, 400);
  assert.equal((await call('DELETE', `/api/customer/team/${eva.memberId}?workspaceId=${other.ws}`, { token: other.token })).status, 404);

  // Seats: 5 on this plan, 3 used. Two people inviting at once cannot share the last one.
  await invite('vic', 'viewer', manager);
  const race = await Promise.all(['wes', 'xia'].map((n) => boss('POST', '/api/customer/team', { email: mail(n), role: 'viewer' })));
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 402]);
  assert.equal((await boss('POST', '/api/customer/upgrade-plan', { planSlug: 'starter' })).status, 409, 'team is too big for Starter');

  const team = (await editor('GET', '/api/customer/team')).body;
  assert.deepEqual([team.seats.used, team.members.length, team.owner.isYou], [5, 4, false]);
  assert.ok(!JSON.stringify(team).toLowerCase().includes('hash'));
  const log = (await boss('GET', '/api/customer/activity')).body.activity;
  assert.ok(log.some((a: any) => a.actorName === 'Eva' && a.details.includes('joined as editor')));
  assert.ok(log.some((a: any) => a.actorName === 'stranger' && a.details.includes('It is now approved')));

  // Removed: access and live updates end at once, although she is still signed in.
  const stream = await fetch(`${BASE}/api/events/stream?workspaceId=${ws}`, { headers: { Authorization: `Bearer ${evaToken}` } });
  assert.equal(stream.status, 200);
  assert.equal((await boss('DELETE', `/api/customer/team/${eva.memberId}`)).status, 200);
  assert.match(await stream.text(), /left the team/); // resolves only because the server ended the stream
  assert.equal((await editor('GET', '/api/customer/overview')).status, 403);

  // Staying signed in: a protected cookie, usable for nothing but restoring the session.
  const login = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: mail('early'), password: 'correct horse 9' }) });
  const setCookie = login.headers.get('set-cookie')!;
  for (const part of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/api/auth']) assert.ok(setCookie.includes(part), part);
  const cookie = { Cookie: setCookie.split(';')[0] };
  const restored = await call('POST', '/api/auth/restore', { headers: cookie });
  assert.equal(restored.body.user.email, mail('early'));
  assert.equal((await call('GET', `/api/customer/overview?workspaceId=${ws}`, { headers: cookie })).status, 401);
  assert.deepEqual((await call('POST', '/api/auth/restore')).body, { user: null });
  await call('POST', '/api/auth/logout', { headers: cookie });
  assert.deepEqual((await call('POST', '/api/auth/restore', { headers: cookie })).body, { user: null });
});

test('usage: real counts, history, fitting plan and a planned cancellation', { skip }, async () => {
  const u = earlyAccount;
  const get = async () => (await call('GET', `/api/customer/usage?workspaceId=${u.ws}`, { token: u.token })).body;
  const before = await get();
  assert.equal(before.fit, null, 'no finished month yet');

  // Ten at once must count as ten.
  await Promise.all(Array.from({ length: 10 }, (_, i) => call('POST', '/api/customer/posts/quick-create', { token: u.token, body: { workspaceId: u.ws, platform: 'X', caption: `Post ${i}` } })));
  assert.equal((await get()).posts.used, before.posts.used + 10);

  const now = new Date();
  const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
  await pool.query(`INSERT INTO workspace_usage_monthly (id, workspace_id, period_ym, posts_created, ai_credits_used, ai_cost_usd) VALUES ($1, $2, $3, 100, 40, 9.99)`, [`use-${run}`, u.ws, last]);
  await pool.query(`UPDATE workspace_usage_monthly SET ai_credits_used = 1000000 WHERE workspace_id = $1 AND period_ym <> $2`, [u.ws, last]);

  // Stripe reports that the customer cancelled for the end of the period.
  const end = Math.floor(Date.now() / 1000) + 10 * 86_400;
  stripeSubs.set('sub_cancel', {
    id: 'sub_cancel', status: 'active', customer: 'cus_c', cancel_at_period_end: true, cancel_at: null,
    metadata: { workspaceId: u.ws, planId: 'plan-growth', billingCycle: 'monthly' },
    items: { data: [{ id: 'si_c', current_period_start: end - 30 * 86_400, current_period_end: end, price: { product: 'prod_1' } }] },
  });
  assert.equal((await stripeEvent('customer.subscription.updated', { id: 'sub_cancel' })).status, 200);
  const usage = await get();
  assert.deepEqual([usage.fit.planName, usage.fit.posts, usage.fit.aiCredits], ['Growth', 100, 40]);
  assert.equal(usage.months.length, 2);
  assert.ok(usage.notices.some((n: any) => n.text.includes(`ends on ${new Date(end * 1000).toISOString().slice(0, 10)}`)));
  assert.ok(usage.notices.some((n: any) => n.text.includes('AI credits')));
  assert.ok(!JSON.stringify(usage).includes('9.99'), 'our own AI cost is not shown to customers');

  // Changing their mind clears it.
  stripeSubs.get('sub_cancel').cancel_at_period_end = false;
  await stripeEvent('customer.subscription.updated', { id: 'sub_cancel' });
  assert.ok(!(await get()).notices.some((n: any) => n.text.includes('cancelled')));
});

test('landing page: draft, publish, visit, request, sale, attribution and journey', { skip }, async () => {
  const u = earlyAccount;
  const other = await stranger();
  const api = (method: string, path: string, body?: object, token = u.token) =>
    call(method, body ? path : `${path}${path.includes('?') ? '&' : '?'}workspaceId=${u.ws}`, { token, body: body && { workspaceId: u.ws, ...body } });
  const month = new Date().toISOString().slice(0, 7);
  const today = new Date().toISOString().slice(0, 10);

  // Without AI the first version uses the customer's own words, and makes no promises for them.
  const draft = (await api('POST', '/api/customer/pages/draft', { offer: 'Free garden check' })).body;
  assert.deepEqual([draft.source, draft.content.headline, draft.content.benefits, draft.content.quote], ['template', 'Free garden check', [], '']);
  const content = { ...draft.content, benefits: ['<script>alert(1)</script>'], quote: '"><img src=x onerror=alert(1)>', quoteName: 'Ann', privacyUrl: 'https://example.com/privacy' };
  assert.equal((await api('POST', '/api/customer/pages', { name: 'x', content: { ...content, privacyUrl: 'javascript:alert(1)' } })).status, 400);
  const page = (await api('POST', '/api/customer/pages', { name: 'Garden Check!', content })).body.page;
  assert.match(page.slug, /^garden-check-[a-f0-9]{8}$/);

  // Offline until published; and only the version that was looked at can be published.
  const open = (query = '', init: RequestInit = {}) => fetch(`${BASE}/p/${page.slug}${query}`, { redirect: 'manual', ...init });
  assert.equal((await open()).status, 404);
  assert.equal((await api('PUT', `/api/customer/pages/${page.id}`, { name: 'Garden Check', content, version: 1 })).status, 200);
  assert.equal((await api('PUT', `/api/customer/pages/${page.id}`, { name: 'Late', content, version: 1 })).status, 409);
  assert.equal((await api('POST', `/api/customer/pages/${page.id}/publish`, { version: 1 })).status, 409);
  assert.equal((await api('POST', `/api/customer/pages/${page.id}/publish`, { version: 2 })).status, 200);
  assert.equal((await call('POST', `/api/customer/pages/${page.id}/publish`, { token: other.token, body: { workspaceId: other.ws, version: 2 } })).status, 404);
  await api('PUT', `/api/customer/pages/${page.id}`, { name: 'Garden Check', content: { ...content, headline: 'Not public yet' }, version: 2 });

  const live = await open('?utm_source=ig&utm_campaign="><b>');
  const html = await live.text();
  assert.equal(live.status, 200);
  assert.ok(html.includes('Free garden check') && !html.includes('Not public yet'));
  assert.ok(!html.includes('<script>alert') && !html.includes('<img') && !html.includes('"><b>'), 'typed text never becomes code');
  assert.match(live.headers.get('content-security-policy')!, /default-src 'none'.*script-src 'nonce-/);
  assert.equal(live.headers.get('set-cookie'), null);

  const post = await createPost(u, 'LinkedIn', { topic: undefined, caption: 'Come to our garden day' });
  const visitId = () => `vis-${crypto.randomBytes(12).toString('hex')}`;
  const view = (id: string, query: string, extra: { referrer?: string; ua?: string; ip?: string } = {}) =>
    call('POST', '/api/public/visits', { headers: { 'User-Agent': extra.ua ?? 'Mozilla/5.0', 'X-Forwarded-For': extra.ip ?? '10.0.0.1' }, body: { slug: page.slug, visitId: id, query, referrer: extra.referrer ?? '' } });
  const submit = (fields: Record<string, string>, ip = '10.0.0.2') =>
    open('', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': ip }, body: new URLSearchParams(fields).toString() });
  const mail = (n: string) => `${n}-${run}@example.com`;

  // Two views of one visit count once, bots not at all, and an address from the page itself is no source.
  const mia = visitId();
  const fromPost = `?post=${post.id}`;
  await Promise.all([view(mia, fromPost), view(mia, fromPost)]);
  await view(visitId(), '', { referrer: 'https://www.google.com/' });
  await view(visitId(), '', { ua: 'Googlebot/2.1' });

  // A wrong entry keeps what was typed. A double click makes one lead. The bot trap makes none.
  const bad = await submit({ name: 'Mia "M"', email: 'nope', visitId: mia, query: fromPost });
  assert.equal(bad.status, 400);
  assert.ok((await bad.text()).includes('Mia &#34;M&#34;'));
  const form = { name: 'Mia', email: mail('mia'), message: 'Please call', visitId: mia, query: fromPost };
  const sent = await Promise.all([submit(form), submit(form)]);
  assert.deepEqual(sent.map((r) => [r.status, r.headers.get('location')]), [[303, `/p/${page.slug}?sent=1`], [303, `/p/${page.slug}?sent=1`]]);
  await submit({ ...form, name: 'Robot', email: mail('robot'), visitId: visitId(), website: 'spam' });
  const thanks = await (await open('?sent=1')).text();
  assert.ok(thanks.includes('We received your request') && !thanks.includes('<form'));

  // She comes back through a campaign, without scripts, writing her email differently: still one lead.
  await submit({ name: 'Mia', email: mail('mia').toUpperCase(), message: 'Any news?', visitId: visitId(), query: '?utm_source=facebook&utm_medium=cpc&utm_campaign=Spring%20Sale' });
  const leads = (await pool.query('SELECT id, lead_source, next_action FROM clients WHERE workspace_id = $1 AND lower(email) = $2', [u.ws, mail('mia')])).rows;
  assert.equal(leads.length, 1);
  assert.equal(leads[0].lead_source, 'LinkedIn');
  assert.match(leads[0].next_action, /Wrote again/);

  // The general lead form is tracked the same way, but never counted as a page visit.
  assert.equal((await call('POST', `/api/public/lead-form/${u.ws}`, { body: { name: 'Lou', email: mail('lou'), source: 'ig', utmCampaign: 'Spring Sale' } })).status, 201);

  // Mia buys, and the spend for the campaign is logged under its normal name.
  const miaId = leads[0].id;
  await api('PATCH', `/api/customer/leads/${miaId}`, { pipelineStage: 'qualified' });
  assert.equal((await api('POST', `/api/customer/leads/${miaId}/convert-to-revenue`, { revenueUsd: 300 })).status, 200);
  await api('POST', '/api/customer/transactions', { amountUsd: 50, occurredOn: today });
  const logged = await api('POST', '/api/customer/roi', { platform: 'Facebook', campaignName: 'Spring Sale', periodYm: month, adSpendUsd: 100, leads: 0 });
  assert.ok(logged.status < 300, JSON.stringify(logged.body));

  const journeys = async (model: string) => (await api('GET', `/api/customer/journeys?period=${month}&model=${model}`)).body;
  const row = (rows: any[], key: string) => rows.find((r) => r.key === key);
  const first = await journeys('first');
  assert.deepEqual(first.attribution.totals, { records: 2, revenueUsd: 350, trackedUsd: 300, reportedUsd: 0, unlinkedUsd: 50 });
  assert.deepEqual(row(first.attribution.channels, 'LinkedIn'), { key: 'LinkedIn', visits: 1, leads: 1, revenueUsd: 300 });
  assert.equal(row(first.attribution.channels, 'Google').visits, 1);
  assert.deepEqual(row(first.attribution.posts, post.id), { key: post.id, visits: 1, leads: 1, revenueUsd: 300, label: 'LinkedIn: Come to our garden day' });
  assert.deepEqual(row(first.attribution.campaigns, 'spring-sale'), { key: 'spring-sale', visits: 1, leads: 1, revenueUsd: 0, spendUsd: 100, costPerLeadUsd: 100, returnOnSpend: 0 });
  assert.equal(row((await journeys('last')).attribution.campaigns, 'spring-sale').returnOnSpend, 3);
  assert.equal(row((await journeys('even')).attribution.channels, 'LinkedIn').revenueUsd, 150);
  assert.deepEqual(first.pageVisits, { visits: 3, requests: 2 });
  assert.equal((await api('GET', `/api/customer/journeys?period=${month}`, undefined, other.token)).status, 200, 'the stranger joined this team earlier');
  assert.equal((await call('GET', `/api/customer/leads/${miaId}/journey?workspaceId=${other.ws}`, { token: other.token })).status, 404);

  const story = (await api('GET', `/api/customer/leads/${miaId}/journey`)).body.timeline;
  assert.deepEqual(story.map((t: any) => t.title).sort(), ['Moved to Qualified', 'Moved to Won', 'Sale of $300', 'Sent the form on "Garden Check"', 'Sent the form on "Garden Check"', 'Wrote again']);
  assert.equal(story[0].detail, 'Came from LinkedIn, your post "Come to our garden day"');
  assert.equal(story.at(-1).title, 'Sale of $300');
  assert.ok(first.journey.steps[0].count >= first.journey.steps[4].count && first.journey.steps[5].count >= 1);

  // 30 visits without a request become a suggestion, and an accepted one becomes an action for a goal.
  const second = (await api('POST', '/api/customer/pages', { name: 'Quiet page', content })).body.page;
  await api('POST', `/api/customer/pages/${second.id}/publish`, { version: 1 });
  await pool.query(`INSERT INTO web_visits (id, workspace_id, kind, page_id, channel) SELECT 'vis-' || $1 || g, $2, 'page', $3, 'Direct' FROM generate_series(1, 30) g`, [run, u.ws, second.id]);
  const key = `page:no-requests:${second.id}`;
  const list = (await api('GET', '/api/customer/pages')).body;
  assert.ok(list.suggestions.some((s: any) => s.key === key));
  assert.deepEqual([row(list.pages.map((p: any) => ({ ...p, key: p.id })), page.id).visits, list.pages.length], [3, 2]);
  const action = await api('POST', '/api/customer/actions', { period: month, findingKey: key, status: 'open' });
  assert.deepEqual([action.status, action.body.action?.sourceModule, action.body.action?.goalMetric], [201, 'page', 'new_leads']);
  assert.ok(!(await api('GET', '/api/customer/pages')).body.suggestions.some((s: any) => s.key === key));

  // Editors may write pages, but not put them online, take them offline or delete live ones.
  await pool.query(`UPDATE workspace_members SET role = 'editor' WHERE workspace_id = $1 AND uid = $2`, [u.ws, other.uid]);
  const editor = (method: string, path: string, body?: object) => api(method, path, body, other.token);
  assert.equal((await editor('PUT', `/api/customer/pages/${second.id}`, { name: 'Quiet page', content, version: 1 })).status, 200);
  assert.equal((await editor('POST', `/api/customer/pages/${second.id}/publish`, { version: 2 })).status, 403);
  assert.equal((await editor('POST', `/api/customer/pages/${second.id}/unpublish`, {})).status, 403);
  assert.equal((await editor('DELETE', `/api/customer/pages/${second.id}`)).status, 403);

  // One busy visitor is slowed down; others are not.
  const busy = await Promise.all(Array.from({ length: 25 }, () => submit({ name: '' }, '10.0.0.9')));
  assert.equal(busy.filter((r) => r.status === 429).length, 5);
  assert.equal((await submit({ name: '' }, '10.0.0.10')).status, 400);

  // Offline when the plan ends, or when the customer says so. Deleting a page keeps its leads.
  await pool.query(`UPDATE workspace_subscriptions SET status = 'canceled' WHERE workspace_id = $1`, [u.ws]);
  assert.equal((await open()).status, 404);
  assert.equal((await submit({ name: 'Late', email: mail('late') })).status, 404);
  await pool.query(`UPDATE workspace_subscriptions SET status = 'active' WHERE workspace_id = $1`, [u.ws]);
  assert.equal((await open()).status, 200);
  assert.equal((await api('POST', `/api/customer/pages/${page.id}/unpublish`, {})).status, 200);
  assert.equal((await open()).status, 404);
  assert.equal((await api('DELETE', `/api/customer/pages/${page.id}`)).status, 200);
  assert.equal(row((await journeys('first')).attribution.channels, 'LinkedIn').revenueUsd, 300);

  // Deleting the lead also deletes what she wrote.
  assert.equal((await api('DELETE', `/api/customer/leads/${miaId}`)).status, 200);
  assert.equal((await pool.query(`SELECT 1 FROM activity_events WHERE entity_id = $1 AND type = 'lead.returned'`, [miaId])).rowCount, 0);
});
