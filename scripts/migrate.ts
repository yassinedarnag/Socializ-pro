/**
 * Applies migrations/*.sql in order, each one once and in its own transaction.
 * From 0003 on, write files so they also work when the objects exist (IF NOT EXISTS).
 * Uses the SQL_ADMIN_* account. For an empty database run `db:push` first, then this.
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config();
const dir = path.resolve(import.meta.dirname, '../migrations');
const client = new pg.Client({
  host: process.env.SQL_HOST,
  user: process.env.SQL_ADMIN_USER,
  password: process.env.SQL_ADMIN_PASSWORD,
  database: process.env.SQL_DB_NAME,
});

await client.connect();
try {
  // Two servers deploying at once must not run the same migration.
  await client.query(`SELECT pg_advisory_lock(hashtext('app_migrations'))`);
  await client.query('CREATE SCHEMA IF NOT EXISTS migrations');
  await client.query('CREATE TABLE IF NOT EXISTS migrations.applied (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');

  const { rows: base } = await client.query(`SELECT to_regclass('public.workspaces') AS workspaces, to_regclass('public.business_goals') AS goals`);
  if (!base[0].workspaces) throw new Error('The database is empty. Run "npm run db:push" first.');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const { rows } = await client.query('SELECT name FROM migrations.applied');
  const applied = new Set(rows.map((r) => r.name as string));

  if (applied.size === 0 && base[0].goals) {
    // Created by db:push, so these two are already in place. Later files may or may not be:
    // they are written to be safe either way, and simply run.
    for (const f of ['0001_payments_and_publishing.sql', '0002_business_intelligence.sql']) {
      await client.query('INSERT INTO migrations.applied (name) VALUES ($1)', [f]);
      applied.add(f);
    }
  }
  for (const f of files.filter((x) => !applied.has(x))) {
    await client.query('BEGIN');
    try {
      await client.query(fs.readFileSync(path.join(dir, f), 'utf8'));
      await client.query('INSERT INTO migrations.applied (name) VALUES ($1)', [f]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw new Error(`${f} failed and was rolled back: ${(err as Error).message}`);
    }
    console.log(`Applied ${f}`);
  }
  console.log('Database is up to date.');
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await client.end();
}
