import { sql } from 'drizzle-orm';
import { db, pgPool } from './index.ts';
import type { DatabaseHealthReport } from '../types/api.ts';

export interface ClassifiedDbError {
  isDatabaseError: boolean;
  code: string | undefined;
  httpStatus: number;
  message: string;
  transient: boolean;
}

const TRANSIENT_PG_CODES = new Set(['40001', '40P01', '53300', '57P01', '57P02', '57P03', '08003', '08006']);

export function extractPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const e = error as { code?: unknown; cause?: { code?: unknown } };
  if (typeof e.code === 'string') return e.code;
  if (e.cause && typeof e.cause.code === 'string') return e.cause.code;
  return undefined;
}

export function classifyDbError(error: unknown): ClassifiedDbError {
  const code = extractPgErrorCode(error);
  if (code === '23505') {
    return {
      isDatabaseError: true,
      code,
      httpStatus: 409,
      message: 'A record with this unique key already exists.',
      transient: false,
    };
  }
  if (code === '23503') {
    return {
      isDatabaseError: true,
      code,
      httpStatus: 400,
      message: 'Referenced parent record does not exist.',
      transient: false,
    };
  }
  if (code === '22P02') {
    return {
      isDatabaseError: true,
      code,
      httpStatus: 400,
      message: 'Invalid input format for database field.',
      transient: false,
    };
  }
  if (code === '23502') {
    return {
      isDatabaseError: true,
      code,
      httpStatus: 400,
      message: 'A required database field was missing.',
      transient: false,
    };
  }
  if (code === '42P01') {
    return {
      isDatabaseError: true,
      code,
      httpStatus: 500,
      message: 'Database schema table is missing. Run migrations.',
      transient: false,
    };
  }
  if (code && TRANSIENT_PG_CODES.has(code)) {
    return {
      isDatabaseError: true,
      code,
      httpStatus: 503,
      message: 'Database is temporarily busy. Please retry.',
      transient: true,
    };
  }
  return {
    isDatabaseError: false,
    code,
    httpStatus: 500,
    message: 'Database operation failed. Please try again later.',
    transient: false,
  };
}

/**
 * Retries transient PostgreSQL errors (deadlock, serialization failure, brief disconnect).
 */
export async function withDbRetry<T>(
  operation: () => Promise<T>,
  options: { maxAttempts?: number; baseDelayMs?: number } = {},
): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const baseDelayMs = Math.max(20, options.baseDelayMs ?? 120);
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      const info = classifyDbError(err);
      if (!info.transient || attempt >= maxAttempts) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 40);
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * attempt + jitter));
    }
  }
  throw lastError;
}

/**
 * Checks PostgreSQL connectivity, version, pgvector extension status, and connection pool stats.
 */
export async function checkDatabaseHealth(): Promise<DatabaseHealthReport> {
  const start = Date.now();
  try {
    const versionRes = await db.execute(sql`SELECT version() AS version`);
    const versionRow = (versionRes.rows?.[0] ?? {}) as { version?: string };
    const extRes = await db.execute(sql`SELECT extversion FROM pg_extension WHERE extname = 'vector' LIMIT 1`);
    const extRow = (extRes.rows?.[0] ?? {}) as { extversion?: string };

    return {
      ok: true,
      latencyMs: Date.now() - start,
      postgresVersion: versionRow.version ? String(versionRow.version).split(' ').slice(0, 2).join(' ') : null,
      pgVectorEnabled: Boolean(extRow.extversion),
      pgVectorVersion: extRow.extversion ? String(extRow.extversion) : null,
      pool: {
        totalCount: pgPool.totalCount,
        idleCount: pgPool.idleCount,
        waitingCount: pgPool.waitingCount,
      },
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      postgresVersion: null,
      pgVectorEnabled: false,
      pgVectorVersion: null,
      pool: {
        totalCount: pgPool.totalCount,
        idleCount: pgPool.idleCount,
        waitingCount: pgPool.waitingCount,
      },
      error: err instanceof Error ? err.message : 'Database health check failed',
    };
  }
}

/**
 * Counts public tables and total estimated row counts cleanly via pg_stat_user_tables.
 */
export async function getDatabaseTableStats(): Promise<{
  tableCount: number;
  tables: Array<{ tableName: string; estimatedRows: number }>;
}> {
  const res = await db.execute(
    sql`SELECT relname AS table_name, n_live_tup::int AS estimated_rows
        FROM pg_stat_user_tables
        WHERE schemaname = 'public'
        ORDER BY relname ASC`,
  );
  const rows = (res.rows ?? []) as Array<{ table_name?: string; estimated_rows?: number }>;
  const tables = rows.map((r) => ({
    tableName: String(r.table_name || ''),
    estimatedRows: Math.max(0, Number(r.estimated_rows ?? 0)),
  }));
  return { tableCount: tables.length, tables };
}

/**
 * Safely closes the shared PostgreSQL pool during graceful shutdown.
 */
export async function closeDatabasePool(): Promise<void> {
  await pgPool.end();
}
