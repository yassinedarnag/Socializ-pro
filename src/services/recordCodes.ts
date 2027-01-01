import { eq, max, sql } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { db } from '../db/index.ts';
import { aiAgents, clients, invoices, tasks, tickets } from '../db/schema.ts';

const KINDS = {
  client: { table: clients, column: clients.code, workspace: clients.workspaceId, prefix: 'CL-', from: 101, digits: 3 },
  lead: { table: clients, column: clients.code, workspace: clients.workspaceId, prefix: 'LD-', from: 1001, digits: 4 },
  ticket: { table: tickets, column: tickets.code, workspace: tickets.workspaceId, prefix: 'CS-', from: 201, digits: 3 },
  task: { table: tasks, column: tasks.taskCode, workspace: tasks.workspaceId, prefix: 'MV-', from: 101, digits: 3 },
  agent: { table: aiAgents, column: aiAgents.employeeCode, workspace: aiAgents.workspaceId, prefix: 'AI-', from: 1, digits: 3 },
  invoice: { table: invoices, column: invoices.number, workspace: invoices.workspaceId, prefix: 'INV-', from: 1001, digits: 4 },
} satisfies Record<string, { table: PgTable; column: PgColumn; workspace: PgColumn; prefix: string; from: number; digits: number }>;

/**
 * The next free number for a record, such as CL-104 after CL-103.
 * Only codes of exactly this form count, so INV-2026-001 does not push the next one to 2026.
 */
export async function nextCode(kind: keyof typeof KINDS, workspaceId: string): Promise<string> {
  const { table, column, workspace, prefix, from, digits } = KINDS[kind];
  const number = sql<string | null>`substring(${column} from ${`^${prefix}([0-9]{1,9})$`})`;
  const [row] = await db.select({ last: max(sql`${number}::int`) }).from(table as PgTable).where(eq(workspace, workspaceId));
  return prefix + String(Math.max(from, Number(row?.last ?? 0) + 1)).padStart(digits, '0');
}
