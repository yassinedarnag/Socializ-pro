import { computeFinancialStatements, computeWorkforceTelemetry, roundMoney } from './bosMetrics.ts';
import type {
  AccountRecord,
  AiAgentRecord,
  AiProviderRecord,
  ApprovalRecord,
  AuditLogRecord,
  BudgetRecord,
  CampaignRecord,
  DepartmentRecord,
  InvoiceRecord,
  JournalEntryRecord,
  KnowledgeItemRecord,
  RagQueryLogRecord,
  TaskExecutionRecord,
  TaskRecord,
  TicketRecord,
  TrainingExampleRecord,
  WorkflowRecord,
} from '../types/bos.ts';

export type AnomalySeverity = 'critical' | 'high' | 'medium' | 'low';

export interface IntelligenceInsight {
  id: string;
  severity: AnomalySeverity;
  category: 'finance' | 'operations' | 'workforce' | 'knowledge' | 'security' | 'growth';
  title: string;
  evidence: string;
  recommendation: string;
  targetModule:
    | 'finance'
    | 'tasks'
    | 'workforce'
    | 'support'
    | 'marketing'
    | 'settings'
    | 'automation'
    | 'dashboard';
  openKnowledgeRag?: boolean;
  suggestedTaskTitle?: string;
}

export interface IntelligenceReport {
  generatedAt: string;
  /** A score is null while there are no records in that area. */
  overallHealthScore: number | null;
  financialHealthScore: number | null;
  operationalHealthScore: number | null;
  aiReadinessScore: number | null;
  grade: 'A' | 'B' | 'C' | 'D' | 'F' | null;
  summary: string;
  insights: IntelligenceInsight[];
  recommendedWorkflows: Array<{ triggerEvent: string; reason: string; matchedCount: number }>;
  metrics: {
    overdueInvoices: number;
    overdueAmountUsd: number;
    failedTasks: number;
    blockedTasks: number;
    pendingApprovals: number;
    highRiskApprovals: number;
    openUrgentTickets: number;
    unindexedDocs: number;
    lowFeedbackRagCount: number;
    approvedTrainingPairs: number;
  };
}

export interface SecurityCheckItem {
  id: string;
  area: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface SecurityPostureReport {
  checkedAt: string;
  score: number;
  status: 'strong' | 'moderate' | 'attention';
  checks: SecurityCheckItem[];
}

export interface IntelligenceInput {
  accounts: AccountRecord[];
  journalEntries: JournalEntryRecord[];
  invoices: InvoiceRecord[];
  budgets?: BudgetRecord[];
  agents: AiAgentRecord[];
  tasks: TaskRecord[];
  taskExecutions: TaskExecutionRecord[];
  approvals: ApprovalRecord[];
  tickets?: TicketRecord[];
  campaigns?: CampaignRecord[];
  knowledgeItems?: KnowledgeItemRecord[];
  ragQueryLogs?: RagQueryLogRecord[];
  trainingExamples?: TrainingExampleRecord[];
  workflows?: WorkflowRecord[];
  todayIso?: string;
}

function clampScore(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

function gradeFromScore(score: number): 'A' | 'B' | 'C' | 'D' | 'F' {
  if (score >= 90) return 'A';
  if (score >= 78) return 'B';
  if (score >= 65) return 'C';
  if (score >= 50) return 'D';
  return 'F';
}

export function analyzeWorkspaceIntelligence(input: IntelligenceInput): IntelligenceReport {
  const todayIso = input.todayIso || new Date().toISOString().slice(0, 10);
  const insights: IntelligenceInsight[] = [];
  const recommendedWorkflows: IntelligenceReport['recommendedWorkflows'] = [];

  const fs = computeFinancialStatements(input.accounts, input.journalEntries, input.invoices, todayIso);
  const telemetry = computeWorkforceTelemetry(input.agents, input.taskExecutions);

  const overdueInvoices = input.invoices.filter(
    (inv) => inv.status !== 'paid' && (inv.status === 'overdue' || (inv.dueDate && inv.dueDate < todayIso)),
  );
  const overdueAmountUsd = roundMoney(overdueInvoices.reduce((s, i) => s + (Number(i.amountUsd) || 0), 0));
  const failedTasks = input.tasks.filter((t) => t.status === 'failed');
  const blockedTasks = input.tasks.filter((t) => {
    if (t.status === 'completed' || t.status === 'cancelled') return false;
    if (!t.dependencies || t.dependencies.length === 0) return false;
    return t.dependencies.some((depId) => {
      const dep = input.tasks.find((x) => x.id === depId);
      return !dep || dep.status !== 'completed';
    });
  });
  const pendingApprovals = input.approvals.filter((a) => a.status === 'pending');
  const highRiskApprovals = pendingApprovals.filter((a) => a.riskLevel === 'high' || a.riskLevel === 'critical');
  const openUrgentTickets = (input.tickets || []).filter(
    (t) => t.status !== 'resolved' && t.status !== 'closed' && (t.priority === 'high' || t.priority === 'critical' || t.priority === 'urgent'),
  );
  const overBudgetItems = (input.budgets || []).filter((b) => b.allocatedUsd > 0 && b.spentUsd > b.allocatedUsd);
  const kbItems = input.knowledgeItems || [];
  const unindexedDocs = kbItems.filter((d) => (d.chunkCount || 0) === 0 || d.embeddingStatus === 'failed');
  const ragLogs = input.ragQueryLogs || [];
  const lowFeedbackRagCount = ragLogs.filter(
    (l) => l.feedback === 'down' || l.feedback === 'negative' || (l.topScore !== null && l.topScore < 0.35),
  ).length;
  const approvedTrainingPairs = (input.trainingExamples || []).filter((e) => e.status === 'approved').length;

  // --- Financial Health ---
  let finScore = 100;
  if (!fs.isBalanced) {
    finScore -= 40;
    insights.push({
      id: 'fin-unbalanced',
      severity: 'critical',
      category: 'finance',
      title: 'Trial Balance Out of Balance',
      evidence: `${fs.unmatchedEntries} posted ${fs.unmatchedEntries === 1 ? 'entry names an account' : 'entries name accounts'} that no longer exist. Debits $${fs.totalDebits.toLocaleString()}, credits $${fs.totalCredits.toLocaleString()}.`,
      recommendation: 'Inspect recent journal entries and post a correcting balanced entry.',
      targetModule: 'finance',
      suggestedTaskTitle: 'Reconcile unbalanced General Ledger trial balance',
    });
  }
  if (overdueInvoices.length > 0) {
    const penalty = Math.min(35, overdueInvoices.length * 10);
    finScore -= penalty;
    insights.push({
      id: 'fin-overdue-invoices',
      severity: overdueInvoices.length >= 3 || overdueAmountUsd >= 5000 ? 'high' : 'medium',
      category: 'finance',
      title: `${overdueInvoices.length} Overdue Unpaid Invoice${overdueInvoices.length > 1 ? 's' : ''}`,
      evidence: `Total overdue exposure: $${overdueAmountUsd.toLocaleString()} across ${overdueInvoices.map((i) => i.number).slice(0, 3).join(', ')}.`,
      recommendation: 'Follow up with counterparties and schedule payment reminders via Automation.',
      targetModule: 'finance',
      suggestedTaskTitle: `Follow up on ${overdueInvoices.length} overdue invoices ($${overdueAmountUsd.toLocaleString()})`,
    });
    recommendedWorkflows.push({
      triggerEvent: 'invoice.overdue',
      reason: `${overdueInvoices.length} unpaid invoice(s) past due date`,
      matchedCount: overdueInvoices.length,
    });
  }
  if (fs.expenses > fs.revenue && fs.expenses > 0) {
    finScore -= 18;
    insights.push({
      id: 'fin-negative-margin',
      severity: 'high',
      category: 'finance',
      title: 'Operating Expenses Exceed Posted Revenue',
      evidence: `Revenue $${fs.revenue.toLocaleString()} vs Expenses $${fs.expenses.toLocaleString()} (Net $${fs.netProfit.toLocaleString()}).`,
      recommendation: 'Audit discretionary spend, review open receivables, and tighten campaign budgets.',
      targetModule: 'finance',
      suggestedTaskTitle: 'Prepare cost-reduction review for negative operating margin',
    });
  }
  if (overBudgetItems.length > 0) {
    finScore -= Math.min(20, overBudgetItems.length * 8);
    insights.push({
      id: 'fin-budget-overrun',
      severity: 'high',
      category: 'finance',
      title: `${overBudgetItems.length} Budget Line${overBudgetItems.length > 1 ? 's' : ''} Exceeded`,
      evidence: overBudgetItems.map((b) => `${b.period}: $${b.spentUsd}/$${b.allocatedUsd}`).slice(0, 3).join(' · '),
      recommendation: 'Freeze non-essential spend in exceeded periods or approve a formal reallocation.',
      targetModule: 'finance',
    });
    recommendedWorkflows.push({
      triggerEvent: 'budget.exceeded',
      reason: `${overBudgetItems.length} budget allocation(s) overrun`,
      matchedCount: overBudgetItems.length,
    });
  }

  // --- Operational Health ---
  let opsScore = 100;
  if (failedTasks.length > 0) {
    opsScore -= Math.min(40, failedTasks.length * 12);
    insights.push({
      id: 'ops-failed-tasks',
      severity: failedTasks.length >= 2 ? 'critical' : 'high',
      category: 'operations',
      title: `${failedTasks.length} Failed AI Task${failedTasks.length > 1 ? 's' : ''} Need Triage`,
      evidence: failedTasks.map((t) => `${t.taskCode || t.id}: ${t.title}`).slice(0, 3).join(' · '),
      recommendation: 'Review execution logs, verify AI provider health, and retry or reassign.',
      targetModule: 'tasks',
      suggestedTaskTitle: 'Investigate and recover failed AI execution tasks',
    });
    recommendedWorkflows.push({
      triggerEvent: 'task.failed',
      reason: `${failedTasks.length} failed task(s) detected`,
      matchedCount: failedTasks.length,
    });
  }
  if (highRiskApprovals.length > 0) {
    opsScore -= Math.min(25, highRiskApprovals.length * 8);
    insights.push({
      id: 'ops-high-risk-approvals',
      severity: 'high',
      category: 'security',
      title: `${highRiskApprovals.length} High-Risk Approval${highRiskApprovals.length > 1 ? 's' : ''} Waiting`,
      evidence: highRiskApprovals.map((a) => a.title).slice(0, 3).join(' · '),
      recommendation: 'Human sign-off is required before sensitive spend or contracts execute.',
      targetModule: 'dashboard',
    });
  }
  if (blockedTasks.length > 0) {
    opsScore -= Math.min(20, blockedTasks.length * 5);
    insights.push({
      id: 'ops-blocked-tasks',
      severity: 'medium',
      category: 'operations',
      title: `${blockedTasks.length} Task${blockedTasks.length > 1 ? 's' : ''} Blocked by Dependencies`,
      evidence: blockedTasks.map((t) => t.title).slice(0, 3).join(' · '),
      recommendation: 'Prioritize upstream prerequisite tasks to unblock downstream workflows.',
      targetModule: 'tasks',
    });
  }
  if (openUrgentTickets.length > 0) {
    opsScore -= Math.min(25, openUrgentTickets.length * 8);
    insights.push({
      id: 'ops-urgent-tickets',
      severity: 'high',
      category: 'growth',
      title: `${openUrgentTickets.length} Urgent Support Ticket${openUrgentTickets.length > 1 ? 's' : ''} Open`,
      evidence: openUrgentTickets.map((t) => `${t.code}: ${t.subject}`).slice(0, 3).join(' · '),
      recommendation: 'Run RAG-grounded AI triage on urgent tickets and assign an owner.',
      targetModule: 'support',
      suggestedTaskTitle: 'Triage and resolve open urgent client support tickets',
    });
  }
  if (telemetry.failed > 0) {
    opsScore -= Math.min(20, telemetry.failed * 7);
    insights.push({
      id: 'workforce-agent-errors',
      severity: 'medium',
      category: 'workforce',
      title: `${telemetry.failed} AI Agent${telemetry.failed > 1 ? 's' : ''} in Error State`,
      evidence: 'Agents experienced recent execution failures and require status review.',
      recommendation: 'Inspect recent execution logs in AI Workforce and confirm active model routing.',
      targetModule: 'workforce',
    });
  }

  // --- AI & Knowledge Readiness ---
  let aiScore = 100;
  if (telemetry.execCount > 0 && telemetry.successRatePct !== null && telemetry.successRatePct < 80) {
    aiScore -= 25;
    insights.push({
      id: 'ai-low-success-rate',
      severity: 'medium',
      category: 'workforce',
      title: `AI Execution Success Rate at ${telemetry.successRatePct}%`,
      evidence: `${telemetry.completedExecCount}/${telemetry.execCount} recorded runs succeeded.`,
      recommendation: 'Refine agent instructions and ground tasks with verified Knowledge Base documents.',
      targetModule: 'workforce',
    });
  }
  if (unindexedDocs.length > 0) {
    aiScore -= Math.min(30, unindexedDocs.length * 8);
    insights.push({
      id: 'kb-unindexed-docs',
      severity: 'medium',
      category: 'knowledge',
      title: `${unindexedDocs.length} Knowledge Base Doc${unindexedDocs.length > 1 ? 's' : ''} Unindexed`,
      evidence: 'Documents have 0 chunks or failed embeddings, reducing RAG recall.',
      recommendation: 'Run Reindex All inside KB & RAG Hub so agents can retrieve these documents.',
      targetModule: 'dashboard',
      openKnowledgeRag: true,
    });
    recommendedWorkflows.push({
      triggerEvent: 'kb.unindexed',
      reason: `${unindexedDocs.length} KB document(s) pending chunk/vector indexing`,
      matchedCount: unindexedDocs.length,
    });
  }
  if (lowFeedbackRagCount > 0) {
    aiScore -= Math.min(20, lowFeedbackRagCount * 5);
    insights.push({
      id: 'rag-low-confidence',
      severity: 'low',
      category: 'knowledge',
      title: `${lowFeedbackRagCount} Low-Confidence / Negative RAG Queries`,
      evidence: 'Users downvoted or retrieval confidence fell below 0.35.',
      recommendation: 'Add documents about these questions to the Knowledge Base.',
      targetModule: 'dashboard',
      openKnowledgeRag: true,
    });
  }
  if (kbItems.length === 0) {
    aiScore -= 20;
    insights.push({
      id: 'kb-empty',
      severity: 'medium',
      category: 'knowledge',
      title: 'Knowledge Base Empty',
      evidence: 'Agents cannot retrieve company SOPs or domain facts via RAG yet.',
      recommendation: 'Sync SOPs or upload core documentation in KB & RAG Hub.',
      targetModule: 'dashboard',
      openKnowledgeRag: true,
    });
  }

  const severityWeight: Record<AnomalySeverity, number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
  };
  insights.sort((a, b) => severityWeight[a.severity] - severityWeight[b.severity]);

  // No records means "not known", never "healthy".
  const financialHealthScore = input.journalEntries.length + input.invoices.length > 0 ? clampScore(finScore) : null;
  const operationalHealthScore =
    input.tasks.length + input.approvals.length + (input.tickets || []).length > 0 ? clampScore(opsScore) : null;
  const aiReadinessScore = telemetry.execCount + kbItems.length + ragLogs.length > 0 ? clampScore(aiScore) : null;
  const known = [
    { score: financialHealthScore, weight: 0.4 },
    { score: operationalHealthScore, weight: 0.38 },
    { score: aiReadinessScore, weight: 0.22 },
  ].filter((part): part is { score: number; weight: number } => part.score !== null);
  const totalWeight = known.reduce((sum, part) => sum + part.weight, 0);
  // The policies every new company starts with say nothing about how the business does.
  const hasBusinessRecords = financialHealthScore !== null || operationalHealthScore !== null;
  const overallHealthScore =
    hasBusinessRecords ? clampScore(known.reduce((sum, part) => sum + part.score * part.weight, 0) / totalWeight) : null;
  const grade = overallHealthScore === null ? null : gradeFromScore(overallHealthScore);

  const scoreText = overallHealthScore === null ? 'No score yet: there are no business records' : `Health ${overallHealthScore}/100 (Grade ${grade})`;
  const summary =
    insights.length === 0
      ? `${scoreText}. No problem found in the records.`
      : `${scoreText} with ${insights.length} finding${insights.length > 1 ? 's' : ''}: ${insights[0].title}.`;

  return {
    generatedAt: new Date().toISOString(),
    overallHealthScore,
    financialHealthScore,
    operationalHealthScore,
    aiReadinessScore,
    grade,
    summary,
    insights,
    recommendedWorkflows,
    metrics: {
      overdueInvoices: overdueInvoices.length,
      overdueAmountUsd,
      failedTasks: failedTasks.length,
      blockedTasks: blockedTasks.length,
      pendingApprovals: pendingApprovals.length,
      highRiskApprovals: highRiskApprovals.length,
      openUrgentTickets: openUrgentTickets.length,
      unindexedDocs: unindexedDocs.length,
      lowFeedbackRagCount,
      approvedTrainingPairs,
    },
  };
}

/** The events a rule can check. */
export const WORKFLOW_TRIGGERS: Record<string, string> = {
  'task.failed': 'AI tasks that failed',
  'invoice.overdue': 'Unpaid invoices past their due date',
  'budget.exceeded': 'Budgets that are overspent',
  'kb.unindexed': 'Documents the AI cannot search yet',
  'campaign.created': 'Campaigns that wait as a draft or for approval',
  'client.onboarded': 'Number of clients (report only, no alert)',
};

export function evaluateWorkflowTriggerCondition(
  triggerEvent: string,
  state: {
    tasks: TaskRecord[];
    invoices: InvoiceRecord[];
    campaigns: CampaignRecord[];
    clientsCount: number;
    budgets: BudgetRecord[];
    knowledgeItems: KnowledgeItemRecord[];
    todayIso?: string;
  },
): { matchedCount: number; status: 'succeeded' | 'warning' | 'failed'; summary: string; shouldAlert: boolean } {
  const todayIso = state.todayIso || new Date().toISOString().slice(0, 10);
  const ev = (triggerEvent || '').toLowerCase();

  if (ev === 'task.failed') {
    const failed = state.tasks.filter((t) => t.status === 'failed');
    return {
      matchedCount: failed.length,
      status: failed.length > 0 ? 'warning' : 'succeeded',
      summary: failed.length > 0
        ? `Matched ${failed.length} failed task(s): ${failed.slice(0, 3).map((t) => t.taskCode || t.title).join(', ')}.`
        : 'Checked task queue: 0 failed tasks detected.',
      shouldAlert: failed.length > 0,
    };
  }
  if (ev === 'invoice.overdue') {
    const overdue = state.invoices.filter(
      (i) => i.status !== 'paid' && (i.status === 'overdue' || (i.dueDate && i.dueDate < todayIso)),
    );
    const total = roundMoney(overdue.reduce((s, i) => s + (Number(i.amountUsd) || 0), 0));
    return {
      matchedCount: overdue.length,
      status: overdue.length > 0 ? 'warning' : 'succeeded',
      summary: overdue.length > 0
        ? `Matched ${overdue.length} overdue invoice(s) totaling $${total.toLocaleString()}.`
        : 'Checked AR/AP ledger: 0 overdue unpaid invoices.',
      shouldAlert: overdue.length > 0,
    };
  }
  if (ev === 'campaign.created') {
    const pending = state.campaigns.filter((c) => c.status === 'pending_approval' || c.status === 'draft');
    return {
      matchedCount: pending.length,
      status: 'succeeded',
      summary: `Audited campaigns: ${pending.length} draft/pending approval out of ${state.campaigns.length} total.`,
      shouldAlert: pending.length > 0,
    };
  }
  if (ev === 'budget.exceeded') {
    const exceeded = state.budgets.filter((b) => b.allocatedUsd > 0 && b.spentUsd > b.allocatedUsd);
    return {
      matchedCount: exceeded.length,
      status: exceeded.length > 0 ? 'warning' : 'succeeded',
      summary: exceeded.length > 0
        ? `Matched ${exceeded.length} exceeded budget(s): ${exceeded.map((b) => b.period).slice(0, 3).join(', ')}.`
        : 'Checked all budgets: 0 overruns detected.',
      shouldAlert: exceeded.length > 0,
    };
  }
  if (ev === 'kb.unindexed') {
    const unindexed = state.knowledgeItems.filter((k) => (k.chunkCount || 0) === 0 || k.embeddingStatus === 'failed');
    return {
      matchedCount: unindexed.length,
      status: unindexed.length > 0 ? 'warning' : 'succeeded',
      summary: unindexed.length > 0
        ? `Detected ${unindexed.length} unindexed KB document(s) needing reindexing.`
        : 'All Knowledge Base documents are indexed.',
      shouldAlert: unindexed.length > 0,
    };
  }
  if (ev === 'client.onboarded') {
    return {
      matchedCount: state.clientsCount,
      status: 'succeeded',
      summary: `Checked CRM roster: ${state.clientsCount} client record(s) tracked under active workspace.`,
      shouldAlert: false,
    };
  }

  return {
    matchedCount: 0,
    status: 'failed',
    summary: `There is no check for "${triggerEvent}", so this rule did nothing. Choose another trigger.`,
    shouldAlert: false,
  };
}

export function computeSecurityPosture(input: {
  geminiConfigured: boolean;
  aiProviders: Pick<AiProviderRecord, 'name' | 'providerType' | 'baseUrl' | 'apiKeyEnvVar' | 'status'>[];
  approvals: Pick<ApprovalRecord, 'status' | 'riskLevel'>[];
  tasks: Pick<TaskRecord, 'status' | 'verificationHash'>[];
  auditLogs: Pick<AuditLogRecord, 'id'>[];
  authEnforced: boolean;
  rateLimiterActive: boolean;
  securityHeadersActive: boolean;
}): SecurityPostureReport {
  const checks: SecurityCheckItem[] = [];
  let score = 100;

  checks.push({
    id: 'auth',
    area: 'Authentication Boundary',
    status: input.authEnforced ? 'pass' : 'fail',
    detail: input.authEnforced
      ? 'Checked now: a call to a private route without a sign-in was refused.'
      : 'Checked now: a call to a private route without a sign-in was not refused, or the server could not call itself.',
  });
  if (!input.authEnforced) score -= 40;

  checks.push({
    id: 'headers',
    area: 'HTTP Security Headers',
    status: input.securityHeadersActive ? 'pass' : 'warn',
    detail: input.securityHeadersActive
      ? 'Checked now: this answer carries nosniff, Referrer-Policy and Permissions-Policy.'
      : 'Checked now: one or more security headers are missing.',
  });
  if (!input.securityHeadersActive) score -= 10;

  checks.push({
    id: 'ratelimit',
    area: 'API Rate Limiting',
    status: input.rateLimiterActive ? 'pass' : 'warn',
    detail: input.rateLimiterActive
      ? 'Checked now: this request was counted by the request limit.'
      : 'Rate limiting is disabled.',
  });
  if (!input.rateLimiterActive) score -= 10;

  const badProviders = input.aiProviders.filter(
    (p) => p.apiKeyEnvVar && !/^[A-Z][A-Z0-9_]{1,64}$/.test(p.apiKeyEnvVar.trim()),
  );
  checks.push({
    id: 'secrets',
    area: 'Secret Environment Isolation',
    status: badProviders.length === 0 ? 'pass' : 'fail',
    detail:
      badProviders.length === 0
        ? `Provider credentials reference server environment variables only (Gemini key ${input.geminiConfigured ? 'configured' : 'unset'}).`
        : `${badProviders.length} provider record(s) have invalid env variable identifiers.`,
  });
  if (badProviders.length > 0) score -= 25;

  const completedTasks = input.tasks.filter((t) => t.status === 'completed');
  const verifiedCompleted = completedTasks.filter((t) => Boolean(t.verificationHash));
  checks.push({
    id: 'integrity',
    area: 'Execution Integrity Verification',
    status: completedTasks.length === 0 || verifiedCompleted.length === completedTasks.length ? 'pass' : 'warn',
    detail:
      completedTasks.length === 0
        ? 'No completed AI tasks yet, so there is nothing to check.'
        : `${verifiedCompleted.length}/${completedTasks.length} completed task(s) have a fingerprint (SHA-256) of the result.`,
  });
  if (completedTasks.length > 0 && verifiedCompleted.length < completedTasks.length) score -= 8;

  const highRiskPending = input.approvals.filter(
    (a) => a.status === 'pending' && (a.riskLevel === 'high' || a.riskLevel === 'critical'),
  ).length;
  checks.push({
    id: 'approvals',
    area: 'Human-in-the-Loop Risk Queue',
    status: highRiskPending === 0 ? 'pass' : 'warn',
    detail:
      highRiskPending === 0
        ? 'Zero high-risk pending approvals blocking execution.'
        : `${highRiskPending} high-risk action(s) are safely paused awaiting human approval.`,
  });
  if (highRiskPending > 0) score -= Math.min(10, highRiskPending * 3);

  checks.push({
    id: 'audit',
    area: 'Audit Trail Coverage',
    status: input.auditLogs.length > 0 ? 'pass' : 'warn',
    detail: `${input.auditLogs.length} audit log event(s) persisted in PostgreSQL with CSV export support.`,
  });
  if (input.auditLogs.length === 0) score -= 5;

  const clamped = clampScore(score);
  return {
    checkedAt: new Date().toISOString(),
    score: clamped,
    status: clamped >= 85 ? 'strong' : clamped >= 65 ? 'moderate' : 'attention',
    checks,
  };
}

export interface DepartmentScorecard {
  id: string;
  name: string;
  shortName: string;
  color: string;
  agentCount: number;
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
  completionRatePct: number | null;
  totalRunCostUsd: number;
  /** Runs whose cost is not known, and so not in the total. */
  unknownCostRuns: number;
  avgLatencyMs: number | null;
}

export function computeDepartmentScorecards(
  depts: Pick<DepartmentRecord, 'id' | 'name' | 'shortName' | 'color'>[],
  agents: Pick<AiAgentRecord, 'id' | 'departmentId'>[],
  tasks: Pick<TaskRecord, 'id' | 'departmentId' | 'status'>[],
  executions: Pick<TaskExecutionRecord, 'agentId' | 'taskId' | 'status' | 'latencyMs' | 'estimatedCostUsd'>[],
): DepartmentScorecard[] {
  const agentDeptMap = new Map<string, string | null>(agents.map((a) => [a.id, a.departmentId]));
  const taskDeptMap = new Map<string, string | null>(tasks.map((t) => [t.id, t.departmentId]));

  return depts.map((d) => {
    const deptAgents = agents.filter((a) => a.departmentId === d.id);
    const deptTasks = tasks.filter((t) => t.departmentId === d.id);
    const completed = deptTasks.filter((t) => t.status === 'completed').length;
    const failed = deptTasks.filter((t) => t.status === 'failed').length;
    const deptExecs = executions.filter(
      (e) => taskDeptMap.get(e.taskId) === d.id || (e.agentId ? agentDeptMap.get(e.agentId) === d.id : false),
    );
    const completedExecs = deptExecs.filter((e) => e.status === 'completed');
    const totalRunCostUsd =
      Math.round((deptExecs.reduce((s, e) => s + (e.estimatedCostUsd || 0), 0) + Number.EPSILON) * 10000) / 10000;
    const avgLatencyMs =
      completedExecs.length > 0
        ? Math.round(completedExecs.reduce((s, e) => s + (e.latencyMs || 0), 0) / completedExecs.length)
        : null;

    return {
      id: d.id,
      name: d.name,
      shortName: d.shortName,
      color: d.color,
      agentCount: deptAgents.length,
      totalTasks: deptTasks.length,
      completedTasks: completed,
      failedTasks: failed,
      completionRatePct: deptTasks.length > 0 ? roundMoney((completed / deptTasks.length) * 100) : null,
      totalRunCostUsd,
      unknownCostRuns: deptExecs.filter((e) => e.estimatedCostUsd === null).length,
      avgLatencyMs,
    };
  });
}

export interface ModelPerformanceStat {
  model: string;
  runs: number;
  succeeded: number;
  failed: number;
  successRatePct: number;
  avgLatencyMs: number;
  totalCostUsd: number;
  /** Runs whose cost is not known, and so not in the total. */
  unknownCostRuns: number;
}

export function computeModelPerformance(
  executions: Pick<TaskExecutionRecord, 'model' | 'status' | 'latencyMs' | 'estimatedCostUsd'>[],
): ModelPerformanceStat[] {
  const map = new Map<string, { runs: number; succeeded: number; failed: number; latencySum: number; costSum: number; unknown: number }>();
  for (const e of executions) {
    const key = e.model || 'unknown';
    const cur = map.get(key) || { runs: 0, succeeded: 0, failed: 0, latencySum: 0, costSum: 0, unknown: 0 };
    cur.runs += 1;
    if (e.status === 'completed') cur.succeeded += 1;
    if (e.status === 'failed') cur.failed += 1;
    cur.latencySum += e.latencyMs || 0;
    if (e.estimatedCostUsd === null) cur.unknown += 1;
    else cur.costSum += e.estimatedCostUsd;
    map.set(key, cur);
  }
  return Array.from(map.entries())
    .map(([model, v]) => ({
      model,
      runs: v.runs,
      succeeded: v.succeeded,
      failed: v.failed,
      successRatePct: v.runs > 0 ? roundMoney((v.succeeded / v.runs) * 100) : 0,
      avgLatencyMs: v.runs > 0 ? Math.round(v.latencySum / v.runs) : 0,
      totalCostUsd: Math.round((v.costSum + Number.EPSILON) * 10000) / 10000,
      unknownCostRuns: v.unknown,
    }))
    .sort((a, b) => b.runs - a.runs);
}

export interface RagAnalyticsSummary {
  totalQueries: number;
  avgLatencyMs: number | null;
  avgTopScore: number | null;
  positiveFeedback: number;
  negativeFeedback: number;
  modeBreakdown: Array<{ mode: string; count: number }>;
}

export function computeRagAnalytics(
  logs: Pick<RagQueryLogRecord, 'latencyMs' | 'topScore' | 'feedback' | 'retrievalMode'>[],
): RagAnalyticsSummary {
  const totalQueries = logs.length;
  const avgLatencyMs =
    totalQueries > 0 ? Math.round(logs.reduce((s, l) => s + (l.latencyMs || 0), 0) / totalQueries) : null;
  const scored = logs.filter((l) => l.topScore !== null && Number.isFinite(l.topScore));
  const avgTopScore =
    scored.length > 0
      ? roundMoney(scored.reduce((s, l) => s + Number(l.topScore || 0), 0) / scored.length)
      : null;
  const positiveFeedback = logs.filter((l) => l.feedback === 'up' || l.feedback === 'positive').length;
  const negativeFeedback = logs.filter((l) => l.feedback === 'down' || l.feedback === 'negative').length;
  const modes = new Map<string, number>();
  for (const l of logs) {
    const m = l.retrievalMode || 'hybrid';
    modes.set(m, (modes.get(m) || 0) + 1);
  }
  return {
    totalQueries,
    avgLatencyMs,
    avgTopScore,
    positiveFeedback,
    negativeFeedback,
    modeBreakdown: Array.from(modes.entries()).map(([mode, count]) => ({ mode, count })),
  };
}

export function buildExecutiveMarkdownReport(params: {
  workspaceName: string;
  revenue: number;
  expenses: number;
  netProfit: number;
  isBalanced: boolean;
  report: IntelligenceReport;
  deptScorecards: DepartmentScorecard[];
  modelStats: ModelPerformanceStat[];
  ragStats: RagAnalyticsSummary;
}): string {
  const { workspaceName, revenue, expenses, netProfit, isBalanced, report, deptScorecards, modelStats, ragStats } = params;
  const scoreLine = (score: number | null) => (score === null ? 'No records yet' : `${score}/100`);
  const lines = [
    `# ${workspaceName} — Executive Intelligence Report`,
    `Generated: ${report.generatedAt}`,
    '',
    '## Overall Health Pulse',
    `- **Overall Score:** ${scoreLine(report.overallHealthScore)}${report.grade ? ` (Grade ${report.grade})` : ''}`,
    `- **Finance Health:** ${scoreLine(report.financialHealthScore)}`,
    `- **Operational Health:** ${scoreLine(report.operationalHealthScore)}`,
    `- **AI & RAG Readiness:** ${scoreLine(report.aiReadinessScore)}`,
    `- **Summary:** ${report.summary}`,
    '',
    '## Financial Ledger Snapshot',
    `- Posted Revenue: $${revenue.toLocaleString()}`,
    `- Posted Expenses: $${expenses.toLocaleString()}`,
    `- Net Profit: $${netProfit.toLocaleString()}`,
    `- Trial Balance Balanced: ${isBalanced ? 'Yes' : 'No'}`,
    '',
    '## Active Findings & Risks',
    ...(report.insights.length === 0
      ? ['- No problem found in the records.']
      : report.insights.map((i) => `- **[${i.severity.toUpperCase()}] ${i.title}** — ${i.evidence} *(Action: ${i.recommendation})*`)),
    '',
    '## Department Velocity & Cost',
    ...(deptScorecards.length === 0
      ? ['- No departments configured.']
      : deptScorecards.slice(0, 18).map((d) => `- **${d.name}**: ${d.completedTasks}/${d.totalTasks} tasks done · ${d.agentCount} agent(s) · $${d.totalRunCostUsd.toFixed(4)} AI spend`)),
    '',
    '## AI Model Performance',
    ...(modelStats.length === 0
      ? ['- No recorded AI executions yet.']
      : modelStats.map((m) => `- **${m.model}**: ${m.runs} run(s) · ${m.successRatePct}% success · ${m.avgLatencyMs}ms avg · ${m.unknownCostRuns === m.runs ? 'cost unknown' : `$${m.totalCostUsd.toFixed(4)}${m.unknownCostRuns ? ` + ${m.unknownCostRuns} run(s) of unknown cost` : ''}`}`)),
    '',
    '## Knowledge & RAG Quality',
    `- Total RAG Queries: ${ragStats.totalQueries}`,
    `- Average Top Score: ${ragStats.avgTopScore ?? 'N/A'}`,
    `- Average Latency: ${ragStats.avgLatencyMs !== null ? `${ragStats.avgLatencyMs}ms` : 'N/A'}`,
    `- Feedback: ${ragStats.positiveFeedback} positive / ${ragStats.negativeFeedback} negative`,
  ];
  return lines.join('\n');
}

