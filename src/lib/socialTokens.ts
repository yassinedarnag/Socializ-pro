import crypto from 'node:crypto';
import { HttpError } from '../middleware/security.ts';

/** Keys of connected social accounts are stored encrypted, and the sign-in round trip is signed. Both with SOCIAL_TOKEN_KEY. */
const STATE_TTL_MS = 15 * 60_000;

function encryptionKey(env: NodeJS.ProcessEnv = process.env): Buffer | null {
  const key = Buffer.from((env.SOCIAL_TOKEN_KEY || '').trim(), 'base64');
  return key.length === 32 ? key : null;
}
export const hasTokenKey = (env: NodeJS.ProcessEnv = process.env) => encryptionKey(env) !== null;

function requireKey(): Buffer {
  const key = encryptionKey();
  if (!key) throw new HttpError(503, 'Connecting social accounts is not set up on this server yet.');
  return key;
}

/** AES-256-GCM. The workspace id is authenticated, so a token cannot be moved to another workspace. */
export function encryptToken(token: string, workspaceId: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', requireKey(), iv);
  cipher.setAAD(Buffer.from(workspaceId));
  const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

export function decryptToken(stored: string, workspaceId: string): string {
  const raw = Buffer.from(stored, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', requireKey(), raw.subarray(0, 12), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(workspaceId));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

export function sameText(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** A short text that only this server can have written, for one purpose and a limited time. */
export function signTicket(purpose: string, data: Record<string, string>, ttlMs: number, nowMs = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ ...data, exp: nowMs + ttlMs, n: crypto.randomBytes(8).toString('hex') })).toString('base64url');
  return `${payload}.${crypto.createHmac('sha256', requireKey()).update(`${purpose}:${payload}`).digest('base64url')}`;
}
export function readTicket(purpose: string, ticket: string, nowMs = Date.now()): Record<string, string> | null {
  const [payload, signature] = ticket.split('.');
  if (!payload || !signature) return null;
  if (!sameText(crypto.createHmac('sha256', requireKey()).update(`${purpose}:${payload}`).digest('base64url'), signature)) return null;
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, string> & { exp: unknown };
  return Number(data.exp) > nowMs ? data : null;
}

type SignIn = 'linkedin' | 'meta';
/** Binds the sign-in round trip to one signed-in user and workspace. */
export const createState = (network: SignIn, uid: string, workspaceId: string, nowMs = Date.now()) => signTicket(`${network}-state`, { uid, workspaceId }, STATE_TTL_MS, nowMs);
export function isValidState(network: SignIn, state: string, uid: string, workspaceId: string, nowMs = Date.now()): boolean {
  const data = readTicket(`${network}-state`, state, nowMs);
  return data !== null && data.uid === uid && data.workspaceId === workspaceId;
}
