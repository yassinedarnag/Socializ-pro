import crypto from 'node:crypto';

const SCRYPT_KEY_LENGTH = 64;
const SALT_BYTES = 16;
const TOKEN_BYTES = 32;
export const LOCAL_TOKEN_PREFIX = 'mv_';

export function normalizeIdentifier(raw: string): string {
  return raw.trim().toLowerCase();
}

export function hashPassword(password: string): string {
  const saltHex = crypto.randomBytes(SALT_BYTES).toString('hex');
  const derived = crypto.scryptSync(password, saltHex, SCRYPT_KEY_LENGTH).toString('hex');
  return `scrypt$${saltHex}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, saltHex, hashHex] = parts;
  if (!saltHex || !hashHex || !/^[0-9a-f]+$/i.test(saltHex) || !/^[0-9a-f]+$/i.test(hashHex)) {
    return false;
  }
  const expectedBuf = Buffer.from(hashHex, 'hex');
  if (expectedBuf.length !== SCRYPT_KEY_LENGTH) return false;
  const derivedBuf = crypto.scryptSync(password, saltHex, SCRYPT_KEY_LENGTH);
  if (derivedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, expectedBuf);
}

export function createOpaqueSessionToken(): string {
  return `${LOCAL_TOKEN_PREFIX}${crypto.randomBytes(TOKEN_BYTES).toString('base64url')}`;
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function isLocalSessionToken(token: string): boolean {
  return typeof token === 'string' && token.startsWith(LOCAL_TOKEN_PREFIX) && token.length > LOCAL_TOKEN_PREFIX.length + 16;
}

export function isValidEmailFormat(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function isValidUsernameFormat(username: string): boolean {
  return /^[a-z0-9._-]{3,40}$/.test(username);
}
