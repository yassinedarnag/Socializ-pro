import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  accounts,
  agentMemories,
  aiAgents,
  approvals,
  clients,
  invoices,
  journalEntries,
  opportunities,
  taskExecutions,
  tasks,
  tickets,
} from '../db/schema.ts';
import type {
  CohortRetentionResponse,
  ExecutiveDigestResponse,
} from '../types/api.ts';
import { computeFinancialStatements } from '../utils/bosMetrics.ts';
import {
  computeCohortRetention,
  type CustomerSignupRecord,
} from '../utils/frontierAiEngines.ts';

function toYearMonth(date: Date | string): string {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function roundUsd(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

/**
 * Computes real customer cohort retention from PostgreSQL `clients` and `invoices` rows.
 */
export async function getWorkspaceCohortRetention(
  workspaceId: string,
  maxPeriods = 6,
): Promise<CohortRetentionResponse> {
  const safeMaxPeriods = Math.max(2, Math.min(24, Math.floor(maxPeriods)));

  const [clientRows, invoiceRows] = await Promise.all([
    db.select().from(clients).where(eq(clients.workspaceId, workspaceId)),
    db.select().from(invoices).where(eq(invoices.workspaceId, workspaceId)),
  ]);

  const activeMonthsByClient = new Map<string, Set<string>>();
  for (const inv of invoiceRows) {
    if (!inv.clientId) continue;
    if (inv.type !== 'receivable') continue;
    if (inv.status === 'draft') continue;
    const months = activeMonthsByClient.get(inv.clientId) ?? new Set<string>();
    months.add(toYearMonth(inv.issuedAt));
    activeMonthsByClient.set(inv.clientId, months);
  }

  const nowMonth = toYearMonth(new Date());
  const records: CustomerSignupRecord[] = clientRows.map((c) => {
    const signupMonth = toYearMonth(c.createdAt);
    const activeSet = activeMonthsByClient.get(c.id) ?? new Set<string>();
    activeSet.add(signupMonth);
    if (c.status === 'active') {
      activeSet.add(nowMonth);
    }
    return {
      clientId: c.id,
      signupMonth,
      activeMonths: Array.from(activeSet).sort(),
    };
  });

  const cohorts = computeCohortRetention(records, safeMaxPeriods);

  // Weighted M1 retention across cohorts that have at least M1 calculated
  let weightedM1Sum = 0;
  let weightedM1Base = 0;
  for (const row of cohorts) {
    if (row.retentionPcts.length >= 2 && row.size > 0) {
      weightedM1Sum += row.retentionPcts[1] * row.size;
      weightedM1Base += row.size;
    }
  }
  const overallM1RetentionPct =
    weightedM1Base > 0 ? Math.round((weightedM1Sum / weightedM1Base) * 10) / 10 : null;

  const activeClientsCount = clientRows.filter((c) => c.status === 'active').length;
  const atRiskClientsCount = clientRows.filter(
    (c) => c.status === 'at_risk' || c.status === 'overdue',
  ).length;

  return {
    workspaceId,
    totalClientsAnalyzed: clientRows.length,
    maxPeriods: safeMaxPeriods,
    cohorts,
    summary: {
      overallM1RetentionPct,
      activeClientsCount,
      atRiskClientsCount,
    },
  };
}

/**
 * Aggregates a unified cross-department executive digest directly from PostgreSQL.
 */
export async function getWorkspaceExecutiveDigest(
  workspaceId: string,
): Promise<ExecutiveDigestResponse> {
  const [
    accRows,
    jeRows,
    invRows,
    taskRows,
    approvalRows,
    clientRows,
    oppRows,
    ticketRows,
    agentRows,
    execRows,
    memoryRows,
  ] = await Promise.all([
    db.select().from(accounts).where(eq(accounts.workspaceId, workspaceId)),
    db.select().from(journalEntries).where(eq(journalEntries.workspaceId, workspaceId)),
    db.select().from(invoices).where(eq(invoices.workspaceId, workspaceId)),
    db.select().from(tasks).where(eq(tasks.workspaceId, workspaceId)),
    db.select().from(approvals).where(eq(approvals.workspaceId, workspaceId)),
    db.select().from(clients).where(eq(clients.workspaceId, workspaceId)),
    db.select().from(opportunities).where(eq(opportunities.workspaceId, workspaceId)),
    db.select().from(tickets).where(eq(tickets.workspaceId, workspaceId)),
    db.select().from(aiAgents).where(eq(aiAgents.workspaceId, workspaceId)),
    db.select().from(taskExecutions).where(eq(taskExecutions.workspaceId, workspaceId)),
    db.select().from(agentMemories).where(eq(agentMemories.workspaceId, workspaceId)),
  ]);

  const fs = computeFinancialStatements(
    accRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
    jeRows.map((j) => ({ ...j, createdAt: j.createdAt.toISOString() })),
    invRows.map((i) => ({ ...i, issuedAt: i.issuedAt.toISOString() })),
  );

  const overdueInvoices = invRows.filter(
    (inv) => inv.type === 'receivable' && inv.status === 'overdue',
  );
  const overdueAmountUsd = roundUsd(
    overdueInvoices.reduce((sum, inv) => sum + Number(inv.amountUsd || 0), 0),
  );

  const completedTasks = taskRows.filter((t) => t.status === 'completed').length;
  const failedTasks = taskRows.filter((t) => t.status === 'failed').length;
  const openTasks = taskRows.filter(
    (t) => t.status !== 'completed' && t.status !== 'cancelled' && t.status !== 'failed',
  ).length;
  const pendingApprovals = approvalRows.filter((a) => a.status === 'pending').length;

  const activeMrrUsd = roundUsd(
    clientRows
      .filter((c) => c.status === 'active')
      .reduce((sum, c) => sum + Number(c.monthlyValueUsd || 0), 0),
  );
  const weightedPipelineUsd = roundUsd(
    oppRows
      .filter((o) => !['lost', 'closed_lost'].includes(o.stage))
      .reduce(
        (sum, o) => sum + Number(o.valueUsd || 0) * (Number(o.probabilityPct || 0) / 100),
        0,
      ),
  );

  const openTickets = ticketRows.filter((t) => t.status !== 'resolved').length;
  const highPriorityTickets = ticketRows.filter(
    (t) => t.status !== 'resolved' && (t.priority === 'high' || t.priority === 'critical'),
  ).length;

  const activeAgents = agentRows.filter(
    (a) => a.status === 'active' || a.status === 'executing',
  ).length;

  const risks: string[] = [];
  if (overdueInvoices.length > 0) {
    risks.push(`${overdueInvoices.length} overdue receivable invoice(s) totaling $${overdueAmountUsd.toLocaleString()}.`);
  }
  if (pendingApprovals > 0) {
    risks.push(`${pendingApprovals} approval gate(s) awaiting human executive decision.`);
  }
  if (failedTasks > 0) {
    risks.push(`${failedTasks} failed task(s) require retry or investigation.`);
  }
  if (highPriorityTickets > 0) {
    risks.push(`${highPriorityTickets} high/critical priority support ticket(s) remain unresolved.`);
  }
  const atRiskClients = clientRows.filter((c) => c.status === 'at_risk' || c.status === 'overdue').length;
  if (atRiskClients > 0) {
    risks.push(`${atRiskClients} client account(s) flagged at-risk or overdue.`);
  }
  if (fs.netProfit < 0) {
    risks.push(`Operating net profit is currently negative ($${roundUsd(fs.netProfit).toLocaleString()}).`);
  }

  return {
    workspaceId,
    generatedAt: new Date().toISOString(),
    financials: {
      revenueUsd: roundUsd(fs.revenue),
      expensesUsd: roundUsd(fs.expenses),
      netProfitUsd: roundUsd(fs.netProfit),
      cashBalanceUsd: roundUsd(fs.cashBalance),
      overdueInvoicesCount: overdueInvoices.length,
      overdueAmountUsd,
    },
    operations: {
      totalTasks: taskRows.length,
      openTasks,
      completedTasks,
      failedTasks,
      pendingApprovals,
    },
    crmAndSupport: {
      totalClients: clientRows.length,
      activeMrrUsd,
      weightedPipelineUsd,
      openTickets,
      highPriorityTickets,
    },
    aiWorkforce: {
      totalAgents: agentRows.length,
      activeAgents,
      totalExecutions: execRows.length,
      totalMemories: memoryRows.length,
    },
    risks,
  };
}
