import type {
  AccountRecord,
  AiAgentRecord,
  InvoiceRecord,
  JournalEntryRecord,
  TaskExecutionRecord,
  TaskRecord,
} from '../types/bos.ts';

export interface TrialBalanceLine {
  code: string;
  name: string;
  accountType: string;
  debitTotal: number;
  creditTotal: number;
  netBalance: number;
}

export interface FinancialStatements {
  trialBalance: TrialBalanceLine[];
  totalDebits: number;
  totalCredits: number;
  isBalanced: boolean;
  /** Posted entries that name an account which is not in the list of accounts. */
  unmatchedEntries: number;
  revenue: number;
  expenses: number;
  netProfit: number;
  assets: number;
  liabilities: number;
  equity: number;
  cashBalance: number;
  receivablesOpen: number;
  payablesOpen: number;
  overdueInvoicesCount: number;
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * A reversed entry still counts, and the entry that reverses it takes the amount off again.
 * Leaving the original out would take it off twice.
 */
export const isBooked = (entry: Pick<JournalEntryRecord, 'status'>) => entry.status === 'posted' || entry.status === 'reversed';

export function computeFinancialStatements(
  accounts: AccountRecord[],
  journalEntries: JournalEntryRecord[],
  invoices: InvoiceRecord[] = [],
  todayIso: string = new Date().toISOString().slice(0, 10),
): FinancialStatements {
  const byCode = new Map<string, TrialBalanceLine>();
  for (const acc of accounts) {
    byCode.set(acc.code, {
      code: acc.code,
      name: acc.name,
      accountType: acc.accountType,
      debitTotal: 0,
      creditTotal: 0,
      netBalance: 0,
    });
  }

  // An entry on an account that no longer exists adds to one side only, so the check can really fail.
  let unmatchedEntries = 0;
  let totalDebits = 0;
  let totalCredits = 0;

  for (const entry of journalEntries) {
    if (!isBooked(entry) || !Number.isFinite(entry.amountUsd) || entry.amountUsd <= 0) {
      continue;
    }
    const amt = roundMoney(entry.amountUsd);
    const debitLine = byCode.get(entry.debitAccountCode);
    if (debitLine) {
      debitLine.debitTotal = roundMoney(debitLine.debitTotal + amt);
      totalDebits = roundMoney(totalDebits + amt);
    }
    const creditLine = byCode.get(entry.creditAccountCode);
    if (!debitLine || !creditLine) unmatchedEntries += 1;
    if (creditLine) {
      creditLine.creditTotal = roundMoney(creditLine.creditTotal + amt);
      totalCredits = roundMoney(totalCredits + amt);
    }
  }

  let revenue = 0;
  let expenses = 0;
  let assets = 0;
  let liabilities = 0;
  let equity = 0;
  let cashBalance = 0;

  const trialBalance = Array.from(byCode.values())
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((line) => {
      // Normal balance conventions
      const isDebitNormal = line.accountType === 'asset' || line.accountType === 'expense';
      const net = isDebitNormal
        ? roundMoney(line.debitTotal - line.creditTotal)
        : roundMoney(line.creditTotal - line.debitTotal);

      if (line.accountType === 'revenue') revenue = roundMoney(revenue + net);
      if (line.accountType === 'expense') expenses = roundMoney(expenses + net);
      if (line.accountType === 'asset') assets = roundMoney(assets + net);
      if (line.accountType === 'liability') liabilities = roundMoney(liabilities + net);
      if (line.accountType === 'equity') equity = roundMoney(equity + net);
      if (line.code === '1000' || line.name.toLowerCase().includes('cash')) {
        cashBalance = roundMoney(cashBalance + net);
      }

      return { ...line, netBalance: net };
    });

  let receivablesOpen = 0;
  let payablesOpen = 0;
  let overdueInvoicesCount = 0;

  for (const inv of invoices) {
    if (inv.status === 'paid') continue;
    if (inv.type === 'receivable') {
      receivablesOpen = roundMoney(receivablesOpen + inv.amountUsd);
    } else if (inv.type === 'payable') {
      payablesOpen = roundMoney(payablesOpen + inv.amountUsd);
    }
    if (inv.status === 'overdue' || (inv.dueDate && inv.dueDate < todayIso)) {
      overdueInvoicesCount += 1;
    }
  }

  return {
    trialBalance,
    totalDebits,
    totalCredits,
    isBalanced: unmatchedEntries === 0 && Math.abs(totalDebits - totalCredits) < 0.01,
    unmatchedEntries,
    revenue,
    expenses,
    netProfit: roundMoney(revenue - expenses),
    assets,
    liabilities,
    equity,
    cashBalance,
    receivablesOpen,
    payablesOpen,
    overdueInvoicesCount,
  };
}

export function validateJournalEntryInput(
  accounts: Pick<AccountRecord, 'code'>[],
  debitAccountCode: string,
  creditAccountCode: string,
  amountUsd: number,
): { ok: true } | { ok: false; error: string } {
  const validCodes = new Set(accounts.map((a) => a.code));
  if (!validCodes.has(debitAccountCode)) {
    return { ok: false, error: `Unknown debit account code: ${debitAccountCode}` };
  }
  if (!validCodes.has(creditAccountCode)) {
    return { ok: false, error: `Unknown credit account code: ${creditAccountCode}` };
  }
  if (debitAccountCode === creditAccountCode) {
    return { ok: false, error: 'Debit and credit accounts must be different.' };
  }
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    return { ok: false, error: 'Journal entry amount must be greater than zero.' };
  }
  return { ok: true };
}

export function computePercentChange(current: number, previous: number | null): number | null {
  if (previous === null || !Number.isFinite(previous) || previous === 0) return null;
  return roundMoney(((current - previous) / Math.abs(previous)) * 100);
}

export function evaluateAutonomyGate(
  agent: Pick<AiAgentRecord, 'autonomyLevel'>,
  task: Pick<TaskRecord, 'category' | 'estimatedCostUsd' | 'requiresApproval'>,
  approvalThresholdUsd: number = 1000,
): { requiresApproval: boolean; reason: string } {
  if (task.requiresApproval) {
    return { requiresApproval: true, reason: 'Task explicitly requires human sign-off.' };
  }
  const sensitiveCategories = new Set([
    'budget_spend',
    'payment',
    'contract',
    'legal_compliance',
    'publishing',
    'pricing_change',
    'security',
  ]);
  if (sensitiveCategories.has(task.category)) {
    return {
      requiresApproval: true,
      reason: `Category "${task.category}" requires human approval by policy.`,
    };
  }
  if (task.estimatedCostUsd >= approvalThresholdUsd) {
    return {
      requiresApproval: true,
      reason: `Estimated amount ($${task.estimatedCostUsd.toFixed(2)}) meets/exceeds approval threshold ($${approvalThresholdUsd.toFixed(2)}).`,
    };
  }
  if (agent.autonomyLevel === 'approval_required') {
    return {
      requiresApproval: true,
      reason: 'Assigned AI employee is configured in Approval-Required mode.',
    };
  }
  return { requiresApproval: false, reason: 'Permitted under autonomous/supervised policy.' };
}

export function getIncompleteDependencies(
  task: Pick<TaskRecord, 'dependencies'>,
  allTasks: Pick<TaskRecord, 'id' | 'title' | 'status'>[],
): Pick<TaskRecord, 'id' | 'title' | 'status'>[] {
  if (!task.dependencies?.length) return [];
  const taskMap = new Map(allTasks.map((t) => [t.id, t]));
  const blockers: Pick<TaskRecord, 'id' | 'title' | 'status'>[] = [];
  for (const depId of task.dependencies) {
    const dep = taskMap.get(depId);
    if (!dep || dep.status !== 'completed') {
      blockers.push(dep ?? { id: depId, title: depId, status: 'missing' });
    }
  }
  return blockers;
}

export function hasTaskDependencyCycle(
  taskId: string,
  proposedDeps: string[],
  allTasks: Pick<TaskRecord, 'id' | 'dependencies'>[],
): boolean {
  const graph = new Map<string, string[]>();
  for (const t of allTasks) {
    graph.set(t.id, t.id === taskId ? proposedDeps : t.dependencies || []);
  }
  if (!graph.has(taskId)) {
    graph.set(taskId, proposedDeps);
  }

  const visited = new Set<string>();
  const visiting = new Set<string>();

  const dfs = (node: string): boolean => {
    if (visiting.has(node)) return true;
    if (visited.has(node)) return false;
    visiting.add(node);
    for (const next of graph.get(node) ?? []) {
      if (dfs(next)) return true;
    }
    visiting.delete(node);
    visited.add(node);
    return false;
  };

  return dfs(taskId);
}

export function computeWorkforceTelemetry(
  agents: Pick<AiAgentRecord, 'status'>[],
  executions: Pick<TaskExecutionRecord, 'status' | 'latencyMs' | 'estimatedCostUsd'>[],
) {
  const total = agents.length;
  const executing = agents.filter((a) => a.status === 'executing').length;
  const active = agents.filter((a) => a.status === 'active').length;
  const idle = agents.filter((a) => a.status === 'idle').length;
  const awaitingApproval = agents.filter((a) => a.status === 'awaiting_approval').length;
  const paused = agents.filter((a) => a.status === 'paused').length;
  const failed = agents.filter((a) => a.status === 'error').length;

  const execCount = executions.length;
  const completedExecs = executions.filter((e) => e.status === 'completed');
  const successRatePct =
    execCount > 0 ? roundMoney((completedExecs.length / execCount) * 100) : null;
  const avgLatencyMs =
    completedExecs.length > 0
      ? Math.round(
          completedExecs.reduce((sum, e) => sum + (e.latencyMs || 0), 0) / completedExecs.length,
        )
      : null;
  const totalRunCostUsd =
    Math.round(
      (executions.reduce((sum, e) => sum + (e.estimatedCostUsd || 0), 0) + Number.EPSILON) * 10000,
    ) / 10000;

  return {
    total,
    active,
    executing,
    idle,
    awaitingApproval,
    paused,
    failed,
    execCount,
    completedExecCount: completedExecs.length,
    successRatePct,
    avgLatencyMs,
    totalRunCostUsd,
  };
}

export function formatCurrency(amount: number, currency: string = 'USD'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: Math.abs(safe) >= 1000 ? 0 : 2,
  }).format(safe);
}

export function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(str) && !/^-?\d+(\.\d+)?$/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsv(headers: string[], rows: unknown[][]): string {
  return [
    headers.map(csvEscape).join(','),
    ...rows.map((r) => r.map(csvEscape).join(',')),
  ].join('\n');
}

export interface BudgetUtilizationItem {
  id: string;
  departmentId: string | null;
  period: string;
  allocatedUsd: number;
  spentUsd: number;
  remainingUsd: number;
  utilizationPct: number | null;
  status: 'healthy' | 'warning' | 'exceeded' | 'unallocated';
}

export function computeBudgetUtilization(
  budgets: Array<{
    id: string;
    departmentId: string | null;
    period: string;
    allocatedUsd: number;
    spentUsd: number;
  }>,
): BudgetUtilizationItem[] {
  return budgets.map((b) => {
    const allocated = roundMoney(Number.isFinite(b.allocatedUsd) ? b.allocatedUsd : 0);
    const spent = roundMoney(Number.isFinite(b.spentUsd) ? b.spentUsd : 0);
    const remainingUsd = roundMoney(allocated - spent);
    if (allocated <= 0) {
      return {
        id: b.id,
        departmentId: b.departmentId,
        period: b.period,
        allocatedUsd: allocated,
        spentUsd: spent,
        remainingUsd,
        utilizationPct: null,
        status: spent > 0 ? 'exceeded' : 'unallocated',
      };
    }
    const utilizationPct = roundMoney((spent / allocated) * 100);
    const status =
      utilizationPct > 100 ? 'exceeded' : utilizationPct >= 80 ? 'warning' : 'healthy';
    return {
      id: b.id,
      departmentId: b.departmentId,
      period: b.period,
      allocatedUsd: allocated,
      spentUsd: spent,
      remainingUsd,
      utilizationPct,
      status,
    };
  });
}

export function isInvoiceOverdue(
  invoice: Pick<InvoiceRecord, 'status' | 'dueDate'>,
  todayIso: string = new Date().toISOString().slice(0, 10),
): boolean {
  if (invoice.status === 'paid') return false;
  if (invoice.status === 'overdue') return true;
  return Boolean(invoice.dueDate && invoice.dueDate < todayIso);
}

export function buildReversingJournalEntry(
  original: Pick<
    JournalEntryRecord,
    'reference' | 'description' | 'debitAccountCode' | 'creditAccountCode' | 'amountUsd'
  >,
  entryDate: string = new Date().toISOString().slice(0, 10),
) {
  return {
    entryDate,
    reference: `REV-${original.reference}`.slice(0, 48),
    description: `Reversal of ${original.reference}: ${original.description}`,
    debitAccountCode: original.creditAccountCode,
    creditAccountCode: original.debitAccountCode,
    amountUsd: roundMoney(original.amountUsd),
  };
}

