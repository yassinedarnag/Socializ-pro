import { and, eq, max } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { activityEvents, businessTransactions, clients } from '../db/schema.ts';
import { buildLeadBoard } from '../utils/leadBoard.ts';

export async function getLeadBoard(workspaceId: string, options: { search?: string; limit?: number }, now = new Date()) {
  const [rows, moves, sales] = await Promise.all([
    db
      .select({
        id: clients.id,
        name: clients.name,
        email: clients.email,
        phone: clients.phone,
        leadSource: clients.leadSource,
        monthlyValueUsd: clients.monthlyValueUsd,
        pipelineStage: clients.pipelineStage,
        nextAction: clients.nextAction,
        notes: clients.notes,
        fromShop: clients.fromShop,
        createdAt: clients.createdAt,
      })
      .from(clients)
      .where(eq(clients.workspaceId, workspaceId)),
    db
      .select({ id: activityEvents.entityId, at: max(activityEvents.occurredAt) })
      .from(activityEvents)
      .where(and(eq(activityEvents.workspaceId, workspaceId), eq(activityEvents.type, 'lead.stage_changed')))
      .groupBy(activityEvents.entityId),
    db
      .select({ id: businessTransactions.sourceRef })
      .from(businessTransactions)
      .where(and(eq(businessTransactions.workspaceId, workspaceId), eq(businessTransactions.source, 'won_lead'))),
  ]);
  return buildLeadBoard(rows, new Map(moves.flatMap((m) => (m.at ? [[m.id, m.at] as const] : []))), new Set(sales.flatMap((s) => (s.id ? [s.id] : []))), now, options);
}
