/**
 * Prepares the database for this version of the app: run it before each start of a new version.
 * A new, empty database gets the pgvector extension and all tables first. After that, and on
 * every existing database, only the migrations that are still missing are applied.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config();
const root = path.resolve(import.meta.dirname, '..');

function run(...args: string[]): void {
  const { status } = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  if (status !== 0) process.exit(status || 1);
}

const missing = ['SQL_HOST', 'SQL_DB_NAME', 'SQL_ADMIN_USER', 'SQL_ADMIN_PASSWORD'].filter((n) => !process.env[n]?.trim());
if (missing.length) {
  console.error(`Set these variables first: ${missing.join(', ')}.`);
  process.exit(1);
}

const client = new pg.Client({
  host: process.env.SQL_HOST,
  user: process.env.SQL_ADMIN_USER,
  password: process.env.SQL_ADMIN_PASSWORD,
  database: process.env.SQL_DB_NAME,
});
let tables = 0;
let ready = false;
try {
  await client.connect();
  const { rows } = await client.query(
    `SELECT (SELECT count(*)::int FROM pg_tables WHERE schemaname = 'public') AS tables, to_regclass('public.workspaces') IS NOT NULL AS ready`,
  );
  ({ tables, ready } = rows[0]);
  if (!ready && tables === 0) await client.query('CREATE EXTENSION IF NOT EXISTS vector');
} catch (err) {
  console.error(`Could not prepare the database: ${(err as Error).message}`);
  process.exit(1);
} finally {
  await client.end().catch(() => {});
}

if (!ready) {
  // Never let db:push loose on a database that holds something else.
  if (tables > 0) {
    console.error('This database has tables, but not the ones of this app. Use an empty database, or check SQL_DB_NAME.');
    process.exit(1);
  }
  console.log('Empty database: creating the tables.');
  run(path.join(root, 'node_modules/drizzle-kit/bin.cjs'), 'push', '--config=src/db/drizzle.config.ts', '--force');
}
run('--import', 'tsx', path.join(root, 'scripts/migrate.ts'));
