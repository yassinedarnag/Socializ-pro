/** "Forgot password": a link by email that works once, for half an hour. */
import crypto from 'node:crypto';
import { and, eq, gt, gte, lt, or } from 'drizzle-orm';
import { getPublicAppUrl } from '../config/env.ts';
import { db } from '../db/index.ts';
import { localAuthAccounts, localAuthSessions, passwordResets } from '../db/schema.ts';
import { HttpError } from '../middleware/security.ts';
import { renderPasswordChanged, renderPasswordReset } from '../utils/emailContent.ts';
import { hashPassword, normalizeIdentifier } from '../utils/passwordHash.ts';
import { getEmailMode, sendEmail } from './emailProvider.ts';

export const RESET_MINUTES = 30;
const HOUR = 3_600_000;
const EMAILS_PER_HOUR = 3;
const TOKEN_RE = /^[a-f0-9]{64}$/;
const fingerprint = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

/** Test mode sends nothing. The link may not be shown on the page instead: it would open anyone's account. */
export const canResetPasswords = () => getEmailMode() === 'live';

/** For emails about the account itself. */
export async function deliver(to: string, mail: { subject: string; html: string; text: string }): Promise<void> {
  const messageId = `acc-${crypto.randomBytes(16).toString('hex')}`;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, attempt * 2000));
    const result = await sendEmail({ messageId, fromName: 'MULTIVERSE ADVANCE', replyTo: null, to, unsubscribeUrl: null, ...mail });
    if (result.kind === 'accepted') return;
    if (result.kind !== 'retry') break;
  }
  console.error('An account email could not be sent', { messageId });
}

/** Tells nobody whether there is an account: the answer goes only to the mailbox. */
export async function requestPasswordReset(identifierRaw: string): Promise<void> {
  const identifier = normalizeIdentifier(identifierRaw);
  if (!identifier || !canResetPasswords()) return;
  const token = crypto.randomBytes(32).toString('hex');
  const email = await db.transaction(async (tx) => {
    const [account] = await tx
      .select()
      .from(localAuthAccounts)
      .where(and(or(eq(localAuthAccounts.email, identifier), eq(localAuthAccounts.username, identifier)), eq(localAuthAccounts.isActive, true)))
      .limit(1)
      .for('update');
    if (!account) return null;
    await tx.delete(passwordResets).where(lt(passwordResets.createdAt, new Date(Date.now() - 24 * HOUR)));
    // Anyone can type any address here, so this must not become a way to flood someone.
    const recent = await tx.select({ at: passwordResets.createdAt }).from(passwordResets).where(and(eq(passwordResets.uid, account.uid), gte(passwordResets.createdAt, new Date(Date.now() - HOUR))));
    if (recent.length >= EMAILS_PER_HOUR) return null;
    await tx.insert(passwordResets).values({ tokenHash: fingerprint(token), uid: account.uid, createdAt: new Date(), expiresAt: new Date(Date.now() + RESET_MINUTES * 60_000) });
    return account.email;
  });
  if (email) await deliver(email, renderPasswordReset({ url: `${getPublicAppUrl()}/#reset=${token}`, minutes: RESET_MINUTES }));
}

/** Sets the new password and signs the account out everywhere. */
export async function resetPassword(token: string, password: string): Promise<void> {
  const passwordHash = hashPassword(password);
  const email = await db.transaction(async (tx) => {
    const [used] = TOKEN_RE.test(token)
      ? await tx.delete(passwordResets).where(and(eq(passwordResets.tokenHash, fingerprint(token)), gt(passwordResets.expiresAt, new Date()))).returning()
      : [];
    const [account] = used
      ? await tx.update(localAuthAccounts).set({ passwordHash, updatedAt: new Date() }).where(and(eq(localAuthAccounts.uid, used.uid), eq(localAuthAccounts.isActive, true))).returning()
      : [];
    if (!account) throw new HttpError(410, 'This link was already used or is too old. Ask for a new one.');
    await tx.delete(passwordResets).where(eq(passwordResets.uid, account.uid));
    await tx.delete(localAuthSessions).where(eq(localAuthSessions.uid, account.uid));
    return account.email;
  });
  if (canResetPasswords()) void deliver(email, renderPasswordChanged({ appUrl: getPublicAppUrl()! })).catch((err) => console.error('Password notice failed', err));
}
