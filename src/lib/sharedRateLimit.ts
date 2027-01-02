import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import type { SharedRateStore } from '../middleware/security.ts';

const GIVE_UP_MS = 1500;
const PAUSE_MS = 10_000;

/**
 * Counts requests for all servers together, in the database. The count of the running minute plus the
 * still valid share of the minute before, so nobody gets a double amount around the full minute.
 * Returns null when the database does not answer in time; the caller then counts for itself.
 */
export function createSharedRateStore(): SharedRateStore {
  let pausedUntil = 0;
  let lastCleanup = 0;
  return async (rawKey, max, windowMs) => {
    if (Date.now() < pausedUntil) return null;
    // Addresses of visitors are not written down, only a fingerprint, and that only for minutes.
    const key = crypto.createHash('sha256').update(rawKey).digest('base64url').slice(0, 32);
    const count = async () => {
      const { rows } = await db.execute<{ allowed: boolean; used: number; left_ms: number }>(sql`
        WITH t AS (SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS ms),
        w AS (SELECT ms / ${windowMs}::bigint AS n, ms % ${windowMs}::bigint AS gone FROM t),
        before AS (SELECT COALESCE((SELECT c.hits FROM rate_counters c, w WHERE c.key = ${key} AND c.period = w.n - 1), 0) * (1 - w.gone::float / ${windowMs}::float) AS hits FROM w),
        added AS (
          INSERT INTO rate_counters AS r (key, period, hits, expires_at)
          SELECT ${key}, w.n, 1, now() + make_interval(secs => ${(windowMs * 2) / 1000}::float) FROM w, before WHERE before.hits + 1 <= ${max}::float
          ON CONFLICT (key, period) DO UPDATE SET hits = r.hits + 1 WHERE r.hits + 1 + (SELECT hits FROM before) <= ${max}::float
          RETURNING hits)
        SELECT EXISTS (SELECT 1 FROM added) AS allowed, ceil(COALESCE((SELECT hits FROM added), ${max}) + before.hits)::int AS used, (${windowMs}::bigint - w.gone)::int AS left_ms FROM w, before`);
      return rows[0];
    };
    let timer: NodeJS.Timeout | undefined;
    try {
      const row = await Promise.race([
        count(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('The shared counter took too long.')), GIVE_UP_MS);
        }),
      ]);
      if (Date.now() - lastCleanup > 60_000) {
        lastCleanup = Date.now();
        db.execute(sql`DELETE FROM rate_counters WHERE expires_at < now()`).catch((err) => console.error('Could not clean the request counters', err));
      }
      return { allowed: row.allowed, remaining: Math.max(0, max - row.used), retryAfterMs: row.left_ms };
    } catch (err) {
      pausedUntil = Date.now() + PAUSE_MS;
      console.error('Requests are counted per server for a moment', err);
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
}
