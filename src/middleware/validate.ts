import type { PaginationParams } from '../types/api.ts';
import { HttpError } from './security.ts';

const SAFE_ID_RE = /^[a-zA-Z0-9._:-]{1,128}$/;
const SAFE_ENV_RE = /^[A-Z][A-Z0-9_]{1,64}$/;

export function asRecord(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, 'Request body must be a JSON object.', { code: 'INVALID_BODY' });
  }
  return input as Record<string, unknown>;
}

export function assertNonEmptyString(
  value: unknown,
  fieldName: string,
  options: { minLen?: number; maxLen?: number; trim?: boolean } = {},
): string {
  if (typeof value !== 'string') {
    throw new HttpError(400, `${fieldName} must be a string.`, { code: 'VALIDATION_ERROR' });
  }
  const out = options.trim === false ? value : value.trim();
  const minLen = options.minLen ?? 1;
  const maxLen = options.maxLen ?? 10_000;
  if (out.length < minLen) {
    throw new HttpError(400, `${fieldName} is required (minimum ${minLen} character${minLen === 1 ? '' : 's'}).`, {
      code: 'VALIDATION_ERROR',
    });
  }
  if (out.length > maxLen) {
    throw new HttpError(400, `${fieldName} exceeds maximum length of ${maxLen} characters.`, {
      code: 'VALIDATION_ERROR',
    });
  }
  return out;
}

export function optionalString(
  value: unknown,
  fieldName: string,
  options: { maxLen?: number } = {},
): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return assertNonEmptyString(value, fieldName, { minLen: 1, maxLen: options.maxLen ?? 10_000 });
}

export function assertFiniteNumber(
  value: unknown,
  fieldName: string,
  options: { min?: number; max?: number; integer?: boolean } = {},
): number {
  const num = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(num)) {
    throw new HttpError(400, `${fieldName} must be a finite number.`, { code: 'VALIDATION_ERROR' });
  }
  if (options.integer && !Number.isInteger(num)) {
    throw new HttpError(400, `${fieldName} must be an integer.`, { code: 'VALIDATION_ERROR' });
  }
  if (options.min !== undefined && num < options.min) {
    throw new HttpError(400, `${fieldName} must be >= ${options.min}.`, { code: 'VALIDATION_ERROR' });
  }
  if (options.max !== undefined && num > options.max) {
    throw new HttpError(400, `${fieldName} must be <= ${options.max}.`, { code: 'VALIDATION_ERROR' });
  }
  return num;
}

export function assertEnumValue<T extends string>(
  value: unknown,
  fieldName: string,
  allowed: ReadonlyArray<T>,
  fallback?: T,
): T {
  if ((value === undefined || value === null || value === '') && fallback !== undefined) {
    return fallback;
  }
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new HttpError(400, `${fieldName} must be one of: ${allowed.join(', ')}.`, {
      code: 'VALIDATION_ERROR',
    });
  }
  return value as T;
}

export function assertBoolean(value: unknown, fieldName: string, fallback?: boolean): boolean {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== 'boolean') {
    throw new HttpError(400, `${fieldName} must be a boolean.`, { code: 'VALIDATION_ERROR' });
  }
  return value;
}

export function assertWorkspaceId(value: unknown): string {
  const id = assertNonEmptyString(value, 'workspaceId', { minLen: 1, maxLen: 128 });
  if (!SAFE_ID_RE.test(id)) {
    throw new HttpError(400, 'Invalid workspaceId format.', { code: 'VALIDATION_ERROR' });
  }
  return id;
}

export function assertSafeEnvVarName(value: unknown, fallback = 'WEBHOOK_SIGNING_SECRET'): string {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const cleaned = String(value).trim().toUpperCase();
  if (!SAFE_ENV_RE.test(cleaned)) {
    throw new HttpError(400, 'Invalid environment variable identifier.', { code: 'VALIDATION_ERROR' });
  }
  return cleaned;
}

export function parsePaginationParams(
  query: Record<string, unknown>,
  defaults: { limit?: number; maxLimit?: number } = {},
): PaginationParams {
  const defaultLimit = defaults.limit ?? 25;
  const maxLimit = defaults.maxLimit ?? 200;

  const rawLimit = query.limit !== undefined ? Number(query.limit) : defaultLimit;
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(maxLimit, Math.floor(rawLimit))) : defaultLimit;

  const rawPage = query.page !== undefined ? Number(query.page) : NaN;
  if (Number.isFinite(rawPage) && rawPage >= 1) {
    const page = Math.floor(rawPage);
    return { limit, page, offset: (page - 1) * limit };
  }

  const rawOffset = query.offset !== undefined ? Number(query.offset) : 0;
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
  const page = Math.floor(offset / limit) + 1;
  return { limit, offset, page };
}

export function assertStringArray(
  value: unknown,
  fieldName: string,
  options: { maxItems?: number; maxItemLen?: number } = {},
): string[] {
  if (!Array.isArray(value)) {
    throw new HttpError(400, `${fieldName} must be an array of strings.`, { code: 'VALIDATION_ERROR' });
  }
  const maxItems = options.maxItems ?? 100;
  const maxItemLen = options.maxItemLen ?? 256;
  if (value.length > maxItems) {
    throw new HttpError(400, `${fieldName} exceeds maximum of ${maxItems} items.`, { code: 'VALIDATION_ERROR' });
  }
  return value.map((item, idx) =>
    assertNonEmptyString(item, `${fieldName}[${idx}]`, { minLen: 1, maxLen: maxItemLen }),
  );
}
