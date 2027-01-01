import crypto from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  accounts,
  aiAgents,
  approvals,
  budgets,
  campaigns,
  clients,
  invoices,
  journalEntries,
  knowledgeItems,
  notifications,
  ragQueryLogs,
  taskExecutions,
  tasks,
  tickets,
  trainingExamples,
  workflowRuns,
  workflows,
} from '../db/schema.ts';
import { analyzeWorkspaceIntelligence, evaluateWorkflowTriggerCondition, type IntelligenceReport } from '../utils/intelligenceEngine.ts';

const newId = (prefix: string) => `${prefix}-${crypto.randomBytes(6).toString('hex')}`;

/** Every record the rules look at. Used by the buttons and by the scheduled check alike. */
async function loadRuleRecords(workspaceId: string) {
  const [taskRows, invRows, cmpRows, cliRows, bdgRows, knRows] = await Promise.all([
    db.select().from(tasks).where(eq(tasks.workspaceId, workspaceId)),
    db.select().from(invoices).where(eq(invoices.workspaceId, workspaceId)),
    db.select().from(campaigns).where(eq(campaigns.workspaceId, workspaceId)),
    db.select({ id: clients.id }).from(clients).where(eq(clients.workspaceId, workspaceId)),
    db.select().from(budgets).where(eq(budgets.workspaceId, workspaceId)),
    db.select().from(knowledgeItems).where(eq(knowledgeItems.workspaceId, workspaceId)),
  ]);
  return {
    tasks: taskRows.map((t) => ({ ...t, createdAt: t.createdAt.toISOString(), completedAt: t.completedAt?.toISOString() ?? null })),
    invoices: invRows.map((i) => ({ ...i, issuedAt: i.issuedAt.toISOString() })),
    campaigns: cmpRows.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() })),
    clientsCount: cliRows.length,
    budgets: bdgRows.map((b) => ({ ...b, createdAt: b.createdAt.toISOString() })),
    knowledgeItems: knRows.map((k) => ({ ...k, updatedAt: k.updatedAt.toISOString(), lastIndexedAt: k.lastIndexedAt?.toISOString() ?? null })),
  };
}

export type WorkflowRow = typeof workflows.$inferSelect;

/** Checks the rules on the real records, stores each run with its real status and sends the alerts. */
export async function runWorkflowRules(workspaceId: string, rules: WorkflowRow[]) {
  const records = await loadRuleRecords(workspaceId);
  const results = [];
  for (const rule of rules) {
    const outcome = evaluateWorkflowTriggerCondition(rule.triggerEvent, records);
    const run = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(workflowRuns)
        .values({
          id: newId('wfr'),
          workspaceId,
          workflowId: rule.id,
          status: outcome.status,
          errorDetails: outcome.status === 'failed' ? outcome.summary : null,
          outputSummary: outcome.summary,
          finishedAt: new Date(),
        })
        .returning();
      await tx
        .update(workflows)
        .set({ executionsCount: sql`${workflows.executionsCount} + 1`, lastStatus: outcome.status, updatedAt: new Date() })
        .where(eq(workflows.id, rule.id));
      if (outcome.shouldAlert) {
        await tx.insert(notifications).values({
          id: newId('ntf'),
          workspaceId,
          title: `Automation: ${rule.name}`,
          body: outcome.summary,
          category: 'warning',
        });
      }
      return row;
    });
    results.push({ rule, run, outcome });
  }
  return results;
}

export function loadEnabledRules(workspaceId: string) {
  return db.select().from(workflows).where(and(eq(workflows.workspaceId, workspaceId), eq(workflows.enabled, true)));
}

/** The health report of a workspace from its stored records: the only figures a briefing may use. */
export async function loadIntelligenceReport(workspaceId: string): Promise<IntelligenceReport> {
  const [records, accRows, jeRows, agentRows, execRows, aprRows, tktRows, ragRows, trRows] = await Promise.all([
    loadRuleRecords(workspaceId),
    db.select().from(accounts).where(eq(accounts.workspaceId, workspaceId)),
    db.select().from(journalEntries).where(eq(journalEntries.workspaceId, workspaceId)),
    db.select().from(aiAgents).where(eq(aiAgents.workspaceId, workspaceId)),
    db.select().from(taskExecutions).where(eq(taskExecutions.workspaceId, workspaceId)),
    db.select().from(approvals).where(eq(approvals.workspaceId, workspaceId)),
    db.select().from(tickets).where(eq(tickets.workspaceId, workspaceId)),
    db.select().from(ragQueryLogs).where(eq(ragQueryLogs.workspaceId, workspaceId)),
    db.select().from(trainingExamples).where(eq(trainingExamples.workspaceId, workspaceId)),
  ]);
  return analyzeWorkspaceIntelligence({
    ...records,
    accounts: accRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
    journalEntries: jeRows.map((j) => ({ ...j, createdAt: j.createdAt.toISOString() })),
    agents: agentRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
    taskExecutions: execRows.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
    approvals: aprRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString(), decidedAt: a.decidedAt?.toISOString() ?? null })),
    tickets: tktRows.map((t) => ({ ...t, createdAt: t.createdAt.toISOString() })),
    ragQueryLogs: ragRows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    trainingExamples: trRows.map((t) => ({ ...t, lastEvalAt: t.lastEvalAt?.toISOString() ?? null, createdAt: t.createdAt.toISOString() })),
  });
}
