/**
 * Hands emails to the sending service. Three modes:
 *  - live: Resend, once its keys and a verified sending address are set
 *  - test: a stand-in that sends nothing. The app shows what would have been sent
 *  - off:  the default. Campaigns can be written, but not sent
 */
import crypto from 'node:crypto';
import { getPublicAppUrl } from '../config/env.ts';

export type EmailMode = 'live' | 'test' | 'off';

export interface OutgoingEmail {
  messageId: string;
  fromName: string;
  replyTo: string | null;
  to: string;
  subject: string;
  html: string;
  text: string;
  /** One-click address for the mail app's own unsubscribe button. */
  unsubscribeUrl: string | null;
}

/**
 * retry:    not known whether it was taken. Safe to send again, because the service sends each messageId once
 * rejected: refused, and it always will be
 * paused:   a problem with our account or its limits, so no email can go out now
 */
export type SendResult = { kind: 'accepted'; id: string } | { kind: 'retry' } | { kind: 'rejected' } | { kind: 'paused' };

const fromAddress = (env: NodeJS.ProcessEnv) => (env.EMAIL_FROM_ADDRESS || '').trim().toLowerCase();

export function getEmailMode(env: NodeJS.ProcessEnv = process.env): EmailMode {
  if (!getPublicAppUrl(env)) return 'off'; // links in emails need a full address
  // The stand-in wins, so a test can never turn into real emails.
  if ((env.EMAIL_PROVIDER || '').trim() === 'test') return 'test';
  const ready = env.RESEND_API_KEY?.trim() && env.RESEND_WEBHOOK_SECRET?.trim() && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(fromAddress(env));
  return ready ? 'live' : 'off';
}

/** "Ann's Shop" <news@…>. Quotes and line breaks could otherwise change the sender or add headers. */
export const formatSender = (name: string, address: string) => `"${name.replace(/[\p{Cc}"\\<>]/gu, ' ').replace(/\s+/g, ' ').trim()}" <${address}>`;

export async function sendEmail(e: OutgoingEmail): Promise<SendResult> {
  let res: Response;
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${(process.env.RESEND_API_KEY || '').trim()}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': e.messageId,
      },
      body: JSON.stringify({
        from: formatSender(e.fromName, fromAddress(process.env)),
        to: [e.to],
        ...(e.replyTo ? { reply_to: e.replyTo } : {}),
        subject: e.subject,
        html: e.html,
        text: e.text,
        ...(e.unsubscribeUrl ? { headers: { 'List-Unsubscribe': `<${e.unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {}),
      }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return { kind: 'retry' };
  }
  const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (res.ok && body.id) return { kind: 'accepted', id: body.id };
  console.error('Email service did not take an email', { status: res.status, message: body.message });
  if (res.status === 400 || res.status === 422) return { kind: 'rejected' };
  return { kind: [401, 403, 429].includes(res.status) ? 'paused' : 'retry' };
}

const TOLERANCE_SEC = 300;

/** Delivery reports are signed: base64 HMAC-SHA256 over "id.timestamp.body". */
export function verifyEmailWebhook(rawBody: Buffer | string, headers: { id: string; timestamp: string; signature: string }, secret: string, nowMs = Date.now()): boolean {
  const key = Buffer.from(secret.trim().replace(/^whsec_/, ''), 'base64');
  if (key.length === 0 || !headers.id || !/^\d+$/.test(headers.timestamp)) return false;
  if (Math.abs(nowMs / 1000 - Number(headers.timestamp)) > TOLERANCE_SEC) return false;
  const expected = crypto.createHmac('sha256', key).update(`${headers.id}.${headers.timestamp}.`).update(rawBody).digest();
  return headers.signature.split(' ').some((part) => {
    const [version, value] = part.split(',');
    const given = Buffer.from(value ?? '', 'base64');
    return version === 'v1' && given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
}
