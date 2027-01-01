import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { accountDeletions, saasPlans, workspaceSubscriptions } from '../db/schema.ts';
import { getPublicAppUrl } from '../config/env.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { HttpError } from '../middleware/security.ts';

const STRIPE_API = 'https://api.stripe.com/v1';
// Pinned so response shapes stay stable whatever the Stripe account default is.
const STRIPE_VERSION = '2026-12-16.endive';
const SIGNATURE_TOLERANCE_SEC = 300;

type Plan = typeof saasPlans.$inferSelect;
type Subscription = typeof workspaceSubscriptions.$inferSelect;
export type BillingCycle = 'monthly' | 'annual';

interface StripeSubscription {
  id: string;
  status: string;
  livemode?: boolean;
  customer: string;
  cancel_at?: number | null;
  cancel_at_period_end?: boolean;
  metadata: Record<string, string>;
  items: { data: Array<{ id: string; current_period_start: number; current_period_end: number; price: { product: string; unit_amount?: number | null; recurring?: { interval: string } | null } }> };
}

export function isStripeConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.STRIPE_SECRET_KEY?.trim() && env.STRIPE_WEBHOOK_SECRET?.trim() && getPublicAppUrl(env));
}

async function stripeRequest<T>(method: 'GET' | 'POST' | 'DELETE', path: string, params: Record<string, string> = {}): Promise<T> {
  const res = await fetch(`${STRIPE_API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${(process.env.STRIPE_SECRET_KEY || '').trim()}`,
      'Stripe-Version': STRIPE_VERSION,
      ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
    body: method === 'POST' ? new URLSearchParams(params).toString() : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; type?: string } };
  if (!res.ok) {
    // Card errors are written for the cardholder. Anything else may describe our configuration.
    if (body.error?.type === 'card_error') throw new HttpError(402, body.error.message || 'Your card was declined.');
    console.error('Stripe request failed', { path, status: res.status, message: body.error?.message });
    throw Object.assign(new HttpError(502, 'The payment provider could not complete this request. Please try again.'), { stripeStatus: res.status });
  }
  return body;
}

function requireBillingConfigured(): string {
  const appUrl = getPublicAppUrl();
  if (!isStripeConfigured() || !appUrl) {
    throw new HttpError(503, 'Card payments are not set up on this server yet. Please contact support.');
  }
  return appUrl;
}

function planPrice(plan: Plan, cycle: BillingCycle) {
  const usd = cycle === 'annual' ? plan.annualPriceUsd : plan.monthlyPriceUsd;
  const cents = Math.round(usd * 100);
  if (cents <= 0) throw new HttpError(400, 'This plan cannot be bought online.');
  return { cents: String(cents), interval: cycle === 'annual' ? 'year' : 'month' };
}

/**
 * Starts a purchase, or changes the plan on an existing Stripe subscription.
 * Neither path touches our own plan or status: only syncStripeSubscription does,
 * from what Stripe reports, so nobody gets a plan they have not paid for.
 */
export async function startPlanPurchase(input: {
  workspaceId: string;
  plan: Plan;
  cycle: BillingCycle;
  subscription: Subscription;
  email?: string;
}): Promise<{ checkoutUrl: string } | { updated: true }> {
  const appUrl = requireBillingConfigured();
  const { workspaceId, plan, cycle, subscription } = input;
  if (subscription.customMonthlyFeeUsd !== null) {
    throw new HttpError(409, 'Your workspace has a custom price. Please contact support to change it.');
  }
  const price = planPrice(plan, cycle);
  const metadata = { workspaceId, planId: plan.id, billingCycle: cycle };

  if (subscription.stripeSubscriptionId && subscription.status !== 'cancelled') {
    const current = await stripeRequest<StripeSubscription>('GET', `/subscriptions/${encodeURIComponent(subscription.stripeSubscriptionId)}`);
    if (current.status !== 'canceled' && current.status !== 'incomplete_expired') {
      const item = current.items.data[0];
      await stripeRequest('POST', `/subscriptions/${encodeURIComponent(current.id)}`, {
        'items[0][id]': item.id,
        'items[0][price_data][currency]': 'usd',
        'items[0][price_data][product]': item.price.product,
        'items[0][price_data][unit_amount]': price.cents,
        'items[0][price_data][recurring][interval]': price.interval,
        proration_behavior: 'always_invoice',
        payment_behavior: 'error_if_incomplete',
        ...Object.fromEntries(Object.entries(metadata).map(([k, v]) => [`metadata[${k}]`, v])),
      });
      await syncStripeSubscription(current.id);
      return { updated: true };
    }
  }

  const session = await stripeRequest<{ url: string }>('POST', '/checkout/sessions', {
    mode: 'subscription',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': price.cents,
    'line_items[0][price_data][recurring][interval]': price.interval,
    'line_items[0][price_data][product_data][name]': 'Growth Studio subscription',
    'line_items[0][price_data][product_data][description]': `${plan.name} plan`,
    client_reference_id: workspaceId,
    success_url: `${appUrl}/return/billing?result=success`,
    cancel_url: `${appUrl}/return/billing?result=cancelled`,
    ...(subscription.stripeCustomerId
      ? { customer: subscription.stripeCustomerId }
      : input.email
        ? { customer_email: input.email }
        : {}),
    ...Object.fromEntries(Object.entries(metadata).map(([k, v]) => [`subscription_data[metadata][${k}]`, v])),
  });
  return { checkoutUrl: session.url };
}

/** Stripe-hosted page where a customer updates their card, sees invoices or cancels. */
export async function createBillingPortalUrl(subscription: Subscription): Promise<string> {
  const appUrl = requireBillingConfigured();
  if (!subscription.stripeCustomerId) throw new HttpError(400, 'There is no paid subscription to manage yet.');
  const session = await stripeRequest<{ url: string }>('POST', '/billing_portal/sessions', {
    customer: subscription.stripeCustomerId,
    return_url: `${appUrl}/return/billing?result=portal`,
  });
  return session.url;
}

/** Ends a subscription at once. Stripe takes no further payments for it. Safe to repeat. */
export async function cancelStripeSubscription(id: string): Promise<void> {
  if (!isStripeConfigured()) throw new HttpError(503, 'The paid plan could not be ended, because card payments are not set up on this server. Please contact support.');
  const path = `/subscriptions/${encodeURIComponent(id)}`;
  const current = await stripeRequest<StripeSubscription>('GET', path);
  if (current.status === 'canceled' || current.status === 'incomplete_expired') return;
  await stripeRequest('DELETE', path);
}

export function mapStripeStatus(status: string): 'active' | 'past_due' | 'cancelled' | null {
  if (status === 'active' || status === 'trialing') return 'active';
  if (status === 'past_due' || status === 'unpaid' || status === 'paused') return 'past_due';
  if (status === 'canceled' || status === 'incomplete_expired') return 'cancelled';
  return null; // "incomplete": the first payment has not gone through, so nothing changes yet
}

/**
 * Copies the current state of a Stripe subscription onto its workspace. It re-reads Stripe
 * instead of trusting event contents, so repeated or out-of-order webhooks are harmless.
 */
export async function syncStripeSubscription(stripeSubscriptionId: string): Promise<boolean> {
  const remote = await stripeRequest<StripeSubscription>('GET', `/subscriptions/${encodeURIComponent(stripeSubscriptionId)}`);
  const status = mapStripeStatus(remote.status);
  const { workspaceId, planId, billingCycle } = remote.metadata ?? {};
  if (!status || !workspaceId || !planId) return false;

  const [[local], [plan]] = await Promise.all([
    db.select().from(workspaceSubscriptions).where(eq(workspaceSubscriptions.workspaceId, workspaceId)).limit(1),
    db.select().from(saasPlans).where(eq(saasPlans.id, planId)).limit(1),
  ]);
  if (!local && status !== 'cancelled') {
    // Paid in a checkout page that was still open when the account was deleted.
    const [gone] = await db.select().from(accountDeletions).where(eq(accountDeletions.workspaceId, workspaceId)).limit(1);
    if (gone) {
      await cancelStripeSubscription(remote.id);
      console.error('Ended a subscription that was bought for a deleted account. Check at Stripe if a refund is due.', { subscription: remote.id });
    }
  }
  if (!local || !plan) return false;
  // An old subscription ending must not switch off the one that replaced it.
  if (local.stripeSubscriptionId !== remote.id && (status === 'cancelled' || (local.stripeSubscriptionId && status !== 'active'))) return false;

  const item = remote.items.data[0];
  // Stripe reports a planned cancellation in either of these, depending on how it was made.
  const cancelAt = remote.cancel_at ?? (remote.cancel_at_period_end ? item?.current_period_end : null);
  await db
    .update(workspaceSubscriptions)
    .set({
      planId: plan.id,
      status,
      billingCycle: billingCycle === 'annual' ? 'annual' : 'monthly',
      aiCostBudgetUsd: Math.max(5, Math.round(plan.monthlyPriceUsd * 0.25)),
      stripeCustomerId: remote.customer,
      stripeSubscriptionId: remote.id,
      stripeMonthlyUsd: typeof item?.price.unit_amount === 'number' ? item.price.unit_amount / 100 / (item.price.recurring?.interval === 'year' ? 12 : 1) : null,
      stripeLive: remote.livemode === true,
      cancelsOn: cancelAt ? new Date(cancelAt * 1000) : null,
      ...(item
        ? {
            currentPeriodStart: new Date(item.current_period_start * 1000),
            currentPeriodEnd: new Date(item.current_period_end * 1000),
          }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(workspaceSubscriptions.id, local.id));
  broadcastWorkspaceEvent({ type: 'billing_updated', workspaceId, summary: `Subscription is now ${status} on ${plan.name}.` });
  return true;
}

const NEEDED_EVENTS = ['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'];

/** For the owner: does Stripe accept the key, and does it report payments to this address? Changes nothing at Stripe. */
export async function checkStripeSetup(): Promise<{ ok: boolean; note: string }> {
  const appUrl = getPublicAppUrl();
  if (!isStripeConfigured() || !appUrl) return { ok: false, note: 'The Stripe settings are not complete.' };
  try {
    const { data } = await stripeRequest<{ data: Array<{ url: string; status: string; enabled_events: string[] }> }>('GET', '/webhook_endpoints?limit=100');
    const address = `${appUrl}/api/webhooks/stripe`;
    const hook = data.find((w) => w.url === address && w.status === 'enabled');
    if (!hook) return { ok: false, note: `Stripe accepts the key, but has no active webhook to ${address}. Paid plans would not start.` };
    const lacking = hook.enabled_events.includes('*') ? [] : NEEDED_EVENTS.filter((e) => !hook.enabled_events.includes(e));
    if (lacking.length) return { ok: false, note: `Add these events to the webhook at Stripe: ${lacking.join(', ')}.` };
    return { ok: true, note: 'Stripe accepts the key and has the webhook. A test payment shows if the signing secret is right.' };
  } catch {
    return { ok: false, note: 'Stripe did not accept the key, or could not be reached. The server log has the reason.' };
  }
}

/** Verifies the Stripe-Signature header against the exact request bytes. */
export function verifyStripeSignature(rawBody: Buffer | string, header: string, secret: string, nowMs = Date.now()): boolean {
  if (!secret || !header) return false;
  const parts = header.split(',').map((p) => p.trim().split('='));
  const timestamp = parts.find(([k]) => k === 't')?.[1] ?? '';
  if (!/^\d+$/.test(timestamp) || Math.abs(nowMs / 1000 - Number(timestamp)) > SIGNATURE_TOLERANCE_SEC) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest();
  return parts.some(([k, v]) => {
    if (k !== 'v1' || !/^[0-9a-f]{64}$/.test(v ?? '')) return false;
    return crypto.timingSafeEqual(Buffer.from(v, 'hex'), expected);
  });
}

export async function handleStripeEvent(event: { type?: string; data?: { object?: Record<string, unknown> } }): Promise<void> {
  const obj = event.data?.object ?? {};
  let subscriptionId: unknown;
  if (event.type === 'checkout.session.completed') subscriptionId = obj.subscription;
  else if (event.type?.startsWith('customer.subscription.')) subscriptionId = obj.id;
  if (typeof subscriptionId === 'string' && subscriptionId) await syncStripeSubscription(subscriptionId);
}
