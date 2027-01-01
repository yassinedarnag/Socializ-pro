import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { and, count, eq, gt, lt, ne, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { auditLogs, localAuthAccounts, localAuthSessions, passwordResets, users, workspaces } from '../db/schema.ts';
import { ensureUserWorkspace, seedWorkspaceIfNeeded } from '../db/seed.ts';
import { broadcastWorkspaceEvent } from './realtimeBus.ts';
import { HttpError } from '../middleware/security.ts';
import { getLegalStatus } from '../routes/legalRoutes.ts';
import { canResetPasswords, requestPasswordReset, resetPassword } from '../services/passwordReset.ts';
import { findInvite, hasLocalAccount, registerFromInvite } from '../services/teamService.ts';
import {
  createOpaqueSessionToken,
  hashPassword,
  hashSessionToken,
  isLocalSessionToken,
  isValidEmailFormat,
  isValidUsernameFormat,
  normalizeIdentifier,
  verifyPassword,
} from '../utils/passwordHash.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Customers stay signed in for a week after their last visit. The platform owner signs in daily. */
const sessionTtlMs = (role: string) => (role === 'customer' ? 7 * DAY_MS : DAY_MS);
const SESSION_COOKIE = 'mv_session';
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

export interface VerifiedLocalUser {
  uid: string;
  email: string;
  name: string;
  username: string;
  role: string;
  authProvider: 'local';
}

export interface LocalPublicUser {
  uid: string;
  email: string;
  username: string;
  displayName: string;
  role: string;
  authProvider: 'local';
}

function toPublicUser(row: typeof localAuthAccounts.$inferSelect): LocalPublicUser {
  return {
    uid: row.uid,
    email: row.email,
    username: row.username,
    displayName: row.displayName,
    role: row.role,
    authProvider: 'local',
  };
}

/** True once an owner exists. Customer accounts must not count, or they would block owner setup. */
export async function hasOwnerAccount(): Promise<boolean> {
  const [row] = await db
    .select({ total: count() })
    .from(localAuthAccounts)
    .where(eq(localAuthAccounts.role, 'owner'));
  return Number(row?.total ?? 0) > 0;
}

/**
 * Owner setup is a public endpoint, so in production it needs proof of server access.
 */
function isSetupTokenRequired(): boolean {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.OWNER_SETUP_TOKEN?.trim());
}

function safeEqual(a: string, b: string): boolean {
  const digest = (v: string) => crypto.createHash('sha256').update(v).digest();
  return crypto.timingSafeEqual(digest(a), digest(b));
}

export async function createLocalSession(uid: string, role: string): Promise<{ token: string; expiresAt: string }> {
  // Opportunistic expired-session cleanup
  await db.delete(localAuthSessions).where(lt(localAuthSessions.expiresAt, new Date())).catch(() => {});

  const rawToken = createOpaqueSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + sessionTtlMs(role));

  await db.insert(localAuthSessions).values({
    tokenHash,
    uid,
    expiresAt,
  });

  return { token: rawToken, expiresAt: expiresAt.toISOString() };
}

/**
 * Lets a page reload pick up the session. Page scripts cannot read this cookie, the browser never
 * sends it with requests from other sites, and only /api/auth uses it: every other route still
 * needs the Authorization header, so it cannot be used to act on someone's behalf.
 */
function setSessionCookie(res: Response, session: { token: string; expiresAt: string }): void {
  res.cookie(SESSION_COOKIE, session.token, { ...sessionCookieOptions(), expires: new Date(session.expiresAt) });
}

export const clearSessionCookie = (res: Response) => void res.clearCookie(SESSION_COOKIE, sessionCookieOptions());

const sessionCookieOptions = () => ({
  httpOnly: true,
  sameSite: 'strict' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/api/auth',
});

function readSessionCookie(req: Request): string {
  const pair = (req.headers.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  return pair ? pair.slice(SESSION_COOKIE.length + 1) : '';
}

export async function verifyLocalSessionToken(rawToken: string): Promise<VerifiedLocalUser | null> {
  if (!isLocalSessionToken(rawToken)) return null;
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();

  const [row] = await db
    .select({
      uid: localAuthAccounts.uid,
      email: localAuthAccounts.email,
      displayName: localAuthAccounts.displayName,
      username: localAuthAccounts.username,
      role: localAuthAccounts.role,
      isActive: localAuthAccounts.isActive,
      expiresAt: localAuthSessions.expiresAt,
    })
    .from(localAuthSessions)
    .innerJoin(localAuthAccounts, eq(localAuthSessions.uid, localAuthAccounts.uid))
    .where(and(eq(localAuthSessions.tokenHash, tokenHash), gt(localAuthSessions.expiresAt, now)))
    .limit(1);

  if (!row || !row.isActive) return null;

  return {
    uid: row.uid,
    email: row.email,
    name: row.displayName,
    username: row.username,
    role: row.role,
    authProvider: 'local',
  };
}

export async function revokeLocalSessionToken(rawToken: string): Promise<void> {
  if (!isLocalSessionToken(rawToken)) return;
  const tokenHash = hashSessionToken(rawToken);
  await db.delete(localAuthSessions).where(eq(localAuthSessions.tokenHash, tokenHash));
}

export async function authenticateLocalAccount(identifierRaw: string, password: string) {
  const identifier = normalizeIdentifier(identifierRaw);
  if (!identifier || !password || password.length > MAX_PASSWORD_LENGTH) {
    return null;
  }

  const [account] = await db
    .select()
    .from(localAuthAccounts)
    .where(or(eq(localAuthAccounts.email, identifier), eq(localAuthAccounts.username, identifier)))
    .limit(1);

  if (!account || !account.isActive) {
    // Perform dummy scrypt work to reduce timing discrepancies for missing accounts
    verifyPassword(password, `scrypt$${'00'.repeat(16)}$${'00'.repeat(64)}`);
    return null;
  }

  const ok = verifyPassword(password, account.passwordHash);
  if (!ok) return null;

  await db
    .update(localAuthAccounts)
    .set({ lastLoginAt: new Date(), updatedAt: new Date() })
    .where(eq(localAuthAccounts.id, account.id));

  const session = await createLocalSession(account.uid, account.role);
  return {
    token: session.token,
    expiresAt: session.expiresAt,
    user: toPublicUser(account),
  };
}

export async function upsertLocalOwnerAccount(input: {
  uid?: string;
  email: string;
  username: string;
  displayName: string;
  password: string;
  role?: 'owner' | 'admin' | 'manager' | 'viewer';
}) {
  const email = normalizeIdentifier(input.email);
  const username = normalizeIdentifier(input.username);
  const displayName = input.displayName.trim() || username;
  const role = input.role ?? 'owner';
  const uid = input.uid || `local-${crypto.createHash('sha1').update(email).digest('hex').slice(0, 16)}`;
  const passwordHash = hashPassword(input.password);

  await db
    .insert(users)
    .values({
      uid,
      email,
      displayName,
      role,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email,
        displayName,
        role,
        updatedAt: new Date(),
      },
    });

  const [existing] = await db
    .select()
    .from(localAuthAccounts)
    .where(or(eq(localAuthAccounts.email, email), eq(localAuthAccounts.username, username), eq(localAuthAccounts.uid, uid)))
    .limit(1);

  let account: typeof localAuthAccounts.$inferSelect;
  if (existing) {
    const [updated] = await db
      .update(localAuthAccounts)
      .set({
        email,
        username,
        displayName,
        role,
        passwordHash,
        isActive: true,
        updatedAt: new Date(),
      })
      .where(eq(localAuthAccounts.id, existing.id))
      .returning();
    account = updated;
  } else {
    const [inserted] = await db
      .insert(localAuthAccounts)
      .values({
        id: `acc-${crypto.randomBytes(8).toString('hex')}`,
        uid,
        email,
        username,
        displayName,
        role,
        passwordHash,
        isActive: true,
      })
      .returning();
    account = inserted;
  }

  await ensureUserWorkspace(account.uid, account.email, account.displayName, role);
  return toPublicUser(account);
}

function sendAuthError(res: Response, error: unknown, fallback: string): void {
  if (error instanceof HttpError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }
  console.error(fallback, error);
  res.status(500).json({ error: fallback });
}

export async function registerPublicAuthRoutes(
  app: Express,
  applyRateLimit: (bucket: string, maxPerMin: number) => (req: Request, res: Response, next: () => void) => void,
) {
  app.get('/api/auth/config', async (_req: Request, res: Response) => {
    try {
      const hasOwner = await hasOwnerAccount();
      res.json({
        localLoginEnabled: true,
        googleLoginEnabled: true,
        // The setup form is only offered through /?setup=owner, so customers see the normal sign-in.
        ownerSetupAvailable: !hasOwner,
        ownerSetupTokenRequired: isSetupTokenRequired(),
        passwordResetAvailable: canResetPasswords(),
        legal: await getLegalStatus(),
      });
    } catch (error) {
      console.error('GET /api/auth/config error:', error);
      res.status(500).json({ error: 'Unable to check authentication status.' });
    }
  });

  app.post('/api/auth/login', applyRateLimit('auth_login', 12), async (req: Request, res: Response) => {
    try {
      const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!identifier.trim() || !password) {
        res.status(400).json({ error: 'Please enter your email or username and password.' });
        return;
      }

      const result = await authenticateLocalAccount(identifier, password);
      if (!result) {
        res.status(401).json({ error: 'Invalid username/email or password.' });
        return;
      }

      setSessionCookie(res, result);
      res.json(result);
    } catch (error) {
      console.error('POST /api/auth/login error:', error);
      res.status(500).json({ error: 'Sign-in failed. Please try again.' });
    }
  });

  // First-run owner setup (only available when zero local accounts exist)
  app.post('/api/auth/setup', applyRateLimit('auth_setup', 5), async (req: Request, res: Response) => {
    try {
      const alreadyExists = await hasOwnerAccount();
      if (alreadyExists) {
        res.status(409).json({ error: 'Platform owner account is already configured. Please sign in.' });
        return;
      }

      if (isSetupTokenRequired()) {
        const expected = (process.env.OWNER_SETUP_TOKEN || '').trim();
        if (!expected) {
          res.status(503).json({ error: 'Set OWNER_SETUP_TOKEN on the server before creating the owner account.' });
          return;
        }
        if (!safeEqual(String(req.body?.setupToken || '').trim(), expected)) {
          res.status(403).json({ error: 'The owner setup token is incorrect.' });
          return;
        }
      }

      const email = normalizeIdentifier(typeof req.body?.email === 'string' ? req.body.email : '');
      const rawUsername = typeof req.body?.username === 'string' ? req.body.username : '';
      const username = normalizeIdentifier(rawUsername || email.split('@')[0] || '');
      const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : username;
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!isValidEmailFormat(email)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (!isValidUsernameFormat(username)) {
        res.status(400).json({ error: 'Username must be 3-40 characters (letters, numbers, ., _, -).' });
        return;
      }
      if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
        res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` });
        return;
      }

      // Never convert or overwrite an existing customer's account.
      const [taken] = await db
        .select({ id: localAuthAccounts.id })
        .from(localAuthAccounts)
        .where(or(eq(localAuthAccounts.email, email), eq(localAuthAccounts.username, username)))
        .limit(1);
      if (taken) {
        res.status(409).json({ error: 'This email or username already belongs to a customer account. Choose another.' });
        return;
      }

      const user = await upsertLocalOwnerAccount({
        email,
        username,
        displayName,
        password,
        role: 'owner',
      });
      const session = await createLocalSession(user.uid, user.role);
      setSessionCookie(res, session);
      res.status(201).json({
        token: session.token,
        expiresAt: session.expiresAt,
        user,
      });
    } catch (error) {
      console.error('POST /api/auth/setup error:', error);
      res.status(500).json({ error: 'Failed to create owner account.' });
    }
  });

  // Public customer self-signup (always assigns 'customer' role, never owner/admin)
  app.post('/api/auth/register', applyRateLimit('auth_register', 8), async (req: Request, res: Response) => {
    try {
      const email = normalizeIdentifier(typeof req.body?.email === 'string' ? req.body.email : '');
      const rawUsername = typeof req.body?.username === 'string' ? req.body.username : '';
      const username = normalizeIdentifier(rawUsername || email.split('@')[0] || '');
      const displayName = typeof req.body?.displayName === 'string' && req.body.displayName.trim()
        ? req.body.displayName.trim().slice(0, 80)
        : username;
      const businessName = typeof req.body?.businessName === 'string' && req.body.businessName.trim()
        ? req.body.businessName.trim().slice(0, 80)
        : `${displayName} Brand`;
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!isValidEmailFormat(email)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (!isValidUsernameFormat(username)) {
        res.status(400).json({ error: 'Username must be 3-40 characters (letters, numbers, ., _, -).' });
        return;
      }
      if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
        res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` });
        return;
      }

      const [existing] = await db
        .select({ id: localAuthAccounts.id })
        .from(localAuthAccounts)
        .where(or(eq(localAuthAccounts.email, email), eq(localAuthAccounts.username, username)))
        .limit(1);

      if (existing) {
        res.status(409).json({ error: 'An account with this email or username already exists.' });
        return;
      }

      const uid = `cust-${crypto.createHash('sha1').update(email).digest('hex').slice(0, 16)}`;
      const passwordHash = hashPassword(password);

      await db
        .insert(users)
        .values({
          uid,
          email,
          displayName,
          role: 'customer',
        })
        .onConflictDoNothing();

      const [account] = await db
        .insert(localAuthAccounts)
        .values({
          id: `acc-${crypto.randomBytes(8).toString('hex')}`,
          uid,
          email,
          username,
          displayName,
          role: 'customer',
          passwordHash,
          isActive: true,
        })
        .returning();

      const wsId = `ws-${crypto.createHash('sha1').update(`${uid}:${businessName}`).digest('hex').slice(0, 12)}`;
      const slug = businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'brand';
      await db
        .insert(workspaces)
        .values({
          id: wsId,
          ownerUid: uid,
          name: businessName,
          slug,
          type: 'customer_workspace',
          industry: 'Digital Marketing',
          plan: 'starter',
          monthlyFee: 0,
          currency: 'USD',
          timezone: 'UTC',
          status: 'active',
        })
        .onConflictDoNothing();

      await seedWorkspaceIfNeeded(wsId, uid, email, displayName, businessName, 'customer_workspace');
      const { ensureWorkspaceSubscription, ensureCustomerBrandKit } = await import('../services/saasPlatformService.ts');
      await ensureWorkspaceSubscription(wsId, 'starter', 'trialing');
      await ensureCustomerBrandKit(wsId, businessName);

      const session = await createLocalSession(account.uid, account.role);
      setSessionCookie(res, session);
      res.status(201).json({
        token: session.token,
        expiresAt: session.expiresAt,
        workspaceId: wsId,
        user: toPublicUser(account),
      });
    } catch (error) {
      console.error('POST /api/auth/register error:', error);
      res.status(500).json({ error: 'Unable to create customer account right now.' });
    }
  });

  app.post('/api/auth/restore', applyRateLimit('auth_restore', 120), async (req: Request, res: Response) => {
    try {
      const token = readSessionCookie(req);
      const user = token ? await verifyLocalSessionToken(token) : null;
      if (!user) {
        if (token) res.clearCookie(SESSION_COOKIE, sessionCookieOptions());
        res.json({ user: null });
        return;
      }
      if (user.role === 'customer') {
        const expiresAt = new Date(Date.now() + sessionTtlMs(user.role));
        await db.update(localAuthSessions).set({ expiresAt }).where(eq(localAuthSessions.tokenHash, hashSessionToken(token)));
        setSessionCookie(res, { token, expiresAt: expiresAt.toISOString() });
      }
      const { name, ...rest } = user;
      res.json({ token, user: { ...rest, displayName: name } satisfies LocalPublicUser });
    } catch (error) {
      console.error('POST /api/auth/restore error:', error);
      res.status(500).json({ error: 'Could not restore your session.' });
    }
  });

  // Invitations. The key is sent in the body, so it never ends up in access logs.
  app.post('/api/auth/invitation', applyRateLimit('auth_invitation', 30), async (req: Request, res: Response) => {
    try {
      const { email, displayName, role, workspaceName } = await findInvite(String(req.body?.token || ''));
      res.json({ email, displayName, role, workspaceName, hasAccount: await hasLocalAccount(email) });
    } catch (error) {
      sendAuthError(res, error, 'Could not open this invitation.');
    }
  });

  app.post('/api/auth/invitation/register', applyRateLimit('auth_invitation_register', 8), async (req: Request, res: Response) => {
    try {
      const displayName = String(req.body?.displayName || '').trim().slice(0, 80);
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!displayName) throw new HttpError(400, 'Please enter your name.');
      if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
        throw new HttpError(400, `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      }
      const { account, member } = await registerFromInvite(String(req.body?.token || ''), { displayName, password });
      await db.insert(auditLogs).values({
        id: `aud-${crypto.randomUUID().slice(0, 18)}`,
        workspaceId: member.workspaceId,
        actorUid: account.uid,
        actorName: displayName,
        action: 'customer.team_joined',
        entityType: 'workspace_member',
        entityId: member.id,
        details: `${account.email} joined as ${member.role}.`,
      });
      broadcastWorkspaceEvent({ type: 'team_updated', workspaceId: member.workspaceId, entityId: member.id, summary: `${displayName} joined the team.` });
      const session = await createLocalSession(account.uid, account.role);
      setSessionCookie(res, session);
      res.status(201).json({ ...session, workspaceId: member.workspaceId, user: toPublicUser(account) });
    } catch (error) {
      sendAuthError(res, error, 'Could not create your account.');
    }
  });

  app.post('/api/auth/password/forgot', applyRateLimit('auth_forgot', 5), (req: Request, res: Response) => {
    const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim().slice(0, 200) : '';
    if (!identifier) return void res.status(400).json({ error: 'Please enter your email or username.' });
    if (!canResetPasswords()) return void res.status(503).json({ error: 'Password emails are not switched on yet. Please contact the person who runs this site.' });
    // Answered before looking anything up: neither the words nor the time tell whether there is an account.
    res.json({ ok: true });
    requestPasswordReset(identifier).catch((error) => console.error('Password reset request failed:', error));
  });

  app.post('/api/auth/password/reset', applyRateLimit('auth_reset', 10), async (req: Request, res: Response) => {
    try {
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
        throw new HttpError(400, `Password must be ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.`);
      }
      await resetPassword(String(req.body?.token || ''), password);
      res.json({ ok: true });
    } catch (error) {
      sendAuthError(res, error, 'Could not change your password.');
    }
  });

  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.slice('Bearer '.length).trim();
        await revokeLocalSessionToken(token);
      }
      await revokeLocalSessionToken(readSessionCookie(req));
      res.clearCookie(SESSION_COOKIE, sessionCookieOptions());
      res.json({ ok: true });
    } catch (error) {
      console.error('POST /api/auth/logout error:', error);
      res.json({ ok: true });
    }
  });
}

export function registerProtectedAuthRoutes(app: Express) {
  app.get('/api/auth/me', async (req: Request & { user?: { uid?: string; email?: string; name?: string; role?: string; authProvider?: string; username?: string } }, res: Response) => {
    if (!req.user?.uid) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    res.json({
      uid: req.user.uid,
      email: req.user.email || '',
      displayName: req.user.name || req.user.email?.split('@')[0] || 'User',
      username: req.user.username || null,
      role: req.user.role || 'customer',
      authProvider: req.user.authProvider || 'google',
    });
  });

  app.post('/api/auth/change-password', async (req: Request & { user?: { uid?: string; authProvider?: string } }, res: Response) => {
    try {
      if (!req.user?.uid || req.user.authProvider !== 'local') {
        res.status(400).json({ error: 'Password changes apply only to email/username accounts.' });
        return;
      }
      const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      if (!currentPassword || newPassword.length < MIN_PASSWORD_LENGTH || newPassword.length > MAX_PASSWORD_LENGTH) {
        res.status(400).json({ error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters.` });
        return;
      }

      const [account] = await db
        .select()
        .from(localAuthAccounts)
        .where(eq(localAuthAccounts.uid, req.user.uid))
        .limit(1);

      if (!account || !verifyPassword(currentPassword, account.passwordHash)) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }

      await db
        .update(localAuthAccounts)
        .set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() })
        .where(eq(localAuthAccounts.id, account.id));
      await db.delete(passwordResets).where(eq(passwordResets.uid, account.uid)); // an old emailed link must not undo this

      // Keep only the caller's current session token active
      const authHeader = req.headers.authorization || '';
      const currentToken = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
      if (isLocalSessionToken(currentToken)) {
        await db
          .delete(localAuthSessions)
          .where(and(eq(localAuthSessions.uid, req.user.uid), ne(localAuthSessions.tokenHash, hashSessionToken(currentToken))));
      }

      res.json({ ok: true });
    } catch (error) {
      console.error('POST /api/auth/change-password error:', error);
      res.status(500).json({ error: 'Failed to update password.' });
    }
  });
}
