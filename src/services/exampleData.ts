/** The invented clients, invoices and so on that a new owner account starts with: find them and take them out. */
import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { seedId } from '../db/seed.ts';
import { HttpError } from '../middleware/security.ts';

/** Table -> [id prefix, key] as written by the seed. */
const EXAMPLES: Record<string, Array<[string, string]>> = {
  notifications: [['ntf', 'n1']],
  procurements: [['prc', 'p1']],
  decisions: [['dec', 'd1']],
  objectives: [['obj', 'o1'], ['obj', 'o2']],
  announcements: [['ann', 'a1']],
  meetings: [['mtg', 'm1']],
  messages: [['msg', 'm1']],
  content_assets: [['cnt', 'a1']],
  posts: [['pst', 'p1']],
  tickets: [['tkt', 'k1']],
  seo_items: [['seo', 's1']],
  contracts: [['con', 'k1'], ['con', 'k2']],
  proposals: [['prp', 'p1']],
  campaigns: [['cmp', 'c1']],
  approvals: [['apr', 'a1'], ['apr', 'a2']],
  tasks: [['tsk', 't1'], ['tsk', 't2'], ['tsk', 't3']],
  invoices: [['inv', 'i1'], ['inv', 'i2'], ['inv', 'i3'], ['inv', 'i4']],
  journal_entries: [['je', 'cap'], ['je', 'rev1'], ['je', 'rev2'], ['je', 'exp1'], ['je', 'exp2']],
  projects: [['prj', 'p1']],
  opportunities: [['opp', 'o1'], ['opp', 'o2']],
  clients: [['cli', 'lhg'], ['cli', 'dm'], ['cli', 'atlas']],
};
const CLIENT_NAMES = ['Luxury Hotels Group', 'Digital Morocco Labs', 'Atlas Property Ventures'];
type Executor = Pick<typeof db, 'execute'>;
const list = (ids: string[]) => sql.join(ids.map((i) => sql`${i}`), sql`, `);

async function present(wsId: string, executor: Executor): Promise<Map<string, string[]>> {
  const found = new Map<string, string[]>();
  for (const [table, keys] of Object.entries(EXAMPLES)) {
    const { rows } = await executor.execute<{ id: string }>(sql`SELECT id FROM ${sql.identifier(table)} WHERE workspace_id = ${wsId} AND id IN (${list(keys.map(([p, k]) => seedId(p, wsId, k)))})`);
    if (rows.length) found.set(table, rows.map((r) => r.id));
  }
  return found;
}

export async function countExamples(wsId: string): Promise<number> {
  return [...(await present(wsId, db)).values()].reduce((n, ids) => n + ids.length, 0);
}

/** Keeps every example that the owner's own records are tied to, so nothing of theirs is lost. */
export async function removeExamples(wsId: string): Promise<{ removed: number; kept: number }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM workspaces WHERE id = ${wsId} FOR UPDATE`);
    const going = await present(wsId, tx);
    const total = [...going.values()].flat().length;
    if (!total) throw new HttpError(409, 'There are no example records left.');
    // Renamed by the owner: it is a real client now.
    if (going.has('clients')) {
      const { rows } = await tx.execute<{ id: string }>(sql`SELECT id FROM clients WHERE id IN (${list(going.get('clients')!)}) AND name IN (${list(CLIENT_NAMES)})`);
      going.set('clients', rows.map((r) => r.id));
    }
    const { rows: links } = await tx.execute<{ child: string; col: string; parent: string }>(sql`
      SELECT c.relname AS child, a.attname AS col, p.relname AS parent FROM pg_constraint k
      JOIN pg_class c ON c.oid = k.conrelid JOIN pg_class p ON p.oid = k.confrelid
      JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
      WHERE k.contype = 'f' AND k.connamespace = 'public'::regnamespace AND p.relname IN (${list(Object.keys(EXAMPLES))})`);
    // Keeping one record can mean keeping another that it belongs to, so look again until nothing changes.
    for (let changed = true; changed; ) {
      changed = false;
      for (const { child, col, parent } of links) {
        const ids = going.get(parent);
        if (!ids?.length) continue;
        const own = going.get(child) ?? [];
        const { rows } = await tx.execute<{ id: string }>(sql`SELECT DISTINCT ${sql.identifier(col)} AS id FROM ${sql.identifier(child)} WHERE ${sql.identifier(col)} IN (${list(ids)})${own.length ? sql` AND id NOT IN (${list(own)})` : sql``}`);
        if (!rows.length) continue;
        const used = new Set(rows.map((r) => r.id));
        going.set(parent, ids.filter((i) => !used.has(i)));
        changed = true;
      }
    }
    for (const table of Object.keys(EXAMPLES)) {
      const ids = going.get(table);
      if (ids?.length) await tx.execute(sql`DELETE FROM ${sql.identifier(table)} WHERE id IN (${list(ids)})`);
    }
    const removed = [...going.values()].flat().length;
    return { removed, kept: total - removed };
  });
}
