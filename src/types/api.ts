import type { CohortRow } from '../utils/frontierAiEngines.ts';
import type { ModalityCapabilityStatus } from '../config/env.ts';

export interface ApiErrorBody {
  error: string;
  code?: string;
  requestId?: string;
  details?: Record<string, unknown>;
}

export interface ApiSuccessEnvelope<T> {
  ok: true;
  data: T;
  requestId?: string;
  timestamp: string;
}

export interface PaginationParams {
  limit: number;
  offset: number;
  page: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  page: number;
  hasMore: boolean;
}

export type WorkspaceRole = 'owner' | 'admin' | 'cfo' | 'manager' | 'editor' | 'viewer';

export type WorkspacePermission =
  | 'workspace:read'
  | 'workspace:write'
  | 'workspace:delete'
  | 'finance:read'
  | 'finance:write'
  | 'finance:approve'
  | 'agents:read'
  | 'agents:manage'
  | 'agents:execute'
  | 'knowledge:read'
  | 'knowledge:write'
  | 'members:read'
  | 'members:manage'
  | 'guardrails:manage'
  | 'training:manage'
  | 'compliance:export'
  | 'compliance:purge'
  | 'webhooks:manage'
  | 'jobs:manage'
  | 'analytics:read';

export type CircuitState = 'closed' | 'open' | 'half_open';

export interface ProviderCircuitSnapshot {
  providerId: string;
  providerName: string;
  state: CircuitState;
  failureCount: number;
  successCount: number;
  totalRequests: number;
  errorRatePct: number;
  avgLatencyMs: number;
  lastFailureAt: string | null;
  lastFailureReason: string | null;
  lastSuccessAt: string | null;
  nextAttemptAt: string | null;
}

export interface TokenCostEstimate {
  model: string;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  inputRatePerMillionUsd: number | null;
  outputRatePerMillionUsd: number | null;
  /** Null when the price of the model is not known. */
  estimatedTotalCostUsd: number | null;
  isOpenSourceLocal: boolean;
}

export interface DatabaseHealthReport {
  ok: boolean;
  latencyMs: number;
  postgresVersion: string | null;
  pgVectorEnabled: boolean;
  pgVectorVersion: string | null;
  pool: {
    totalCount: number;
    idleCount: number;
    waitingCount: number;
  };
  error: string | null;
}

export interface EndpointProbeResult {
  key: string;
  label: string;
  envVar: string;
  configured: boolean;
  reachable: boolean;
  statusCode: number | null;
  latencyMs: number | null;
  message: string;
}

export interface CohortRetentionResponse {
  workspaceId: string;
  totalClientsAnalyzed: number;
  maxPeriods: number;
  cohorts: CohortRow[];
  summary: {
    overallM1RetentionPct: number | null;
    activeClientsCount: number;
    atRiskClientsCount: number;
  };
}

export interface ExecutiveDigestResponse {
  workspaceId: string;
  generatedAt: string;
  financials: {
    revenueUsd: number;
    expensesUsd: number;
    netProfitUsd: number;
    cashBalanceUsd: number;
    overdueInvoicesCount: number;
    overdueAmountUsd: number;
  };
  operations: {
    totalTasks: number;
    openTasks: number;
    completedTasks: number;
    failedTasks: number;
    pendingApprovals: number;
  };
  crmAndSupport: {
    totalClients: number;
    activeMrrUsd: number;
    weightedPipelineUsd: number;
    openTickets: number;
    highPriorityTickets: number;
  };
  aiWorkforce: {
    totalAgents: number;
    activeAgents: number;
    totalExecutions: number;
    totalMemories: number;
  };
  risks: string[];
}

export interface SystemConfigStatusResponse {
  nodeEnv: string;
  databaseConfigured: boolean;
  appUrlConfigured: boolean;
  logLevel: string;
  modalities: ModalityCapabilityStatus[];
  summary: {
    totalCapabilities: number;
    configuredCount: number;
    openSourceConfiguredCount: number;
  };
}
