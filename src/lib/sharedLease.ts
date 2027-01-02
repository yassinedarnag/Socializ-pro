import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';

/**
 * Runs something on one server at a time, even when several servers share the database. Returns
 * `ran: false` when another one is busy with it. The turn is kept alive while the work goes on; if
 * the server stops in the middle, the turn ends by itself after `seconds`.
 */
export async function withLease<T>(name: string, seconds: number, work: () => Promise<T>): Promise<{ ran: true; result: T } | { ran: false }> {
  const holder = crypto.randomUUID();
  const until = sql`now() + make_interval(secs => ${seconds})`;
  const got = await db.execute(sql`
    INSERT INTO shared_leases (name, holder, expires_at) VALUES (${name}, ${holder}, ${until})
    ON CONFLICT (name) DO UPDATE SET holder = excluded.holder, expires_at = excluded.expires_at
    WHERE shared_leases.expires_at <= now() RETURNING name`);
  if (got.rows.length === 0) return { ran: false };
  const keep = setInterval(() => {
    db.execute(sql`UPDATE shared_leases SET expires_at = ${until} WHERE name = ${name} AND holder = ${holder}`).catch((err) => console.error('Could not keep a shared turn', { name, err }));
  }, (seconds * 1000) / 3);
  keep.unref();
  try {
    return { ran: true, result: await work() };
  } finally {
    clearInterval(keep);
    await db.execute(sql`DELETE FROM shared_leases WHERE name = ${name} AND holder = ${holder}`).catch((err) => console.error('Could not end a shared turn', { name, err }));
  }
}
