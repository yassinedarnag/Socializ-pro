import type { CustomerRole } from '../config/customerRoles.ts';
export type NavModuleId =
  | 'dashboard'
  | 'organization'
  | 'workforce'
  | 'departments'
  | 'tasks'
  | 'communication'
  | 'crm'
  | 'social'
  | 'content'
  | 'marketing'
  | 'sales'
  | 'support'
  | 'finance'
  | 'hr'
  | 'operations'
  | 'analytics'
  | 'automation'
  | 'settings'
  | 'owner_home'
  | 'owner_messages'
  | 'saas_console';

export type AccentColor = 'orange' | 'purple' | 'blue' | 'green' | 'magenta' | 'amber' | 'cyan';

export interface WorkspaceRecord {
  id: string;
  /** Customers only: set for a client of an agency. */
  agencyId?: string | null;
  ownerUid: string;
  name: string;
  slug: string;
  type: 'internal_company' | 'customer_workspace';
  industry: string;
  plan: string;
  monthlyFee: number;
  currency: string;
  timezone: string;
  status: string;
  createdAt: string;
}

export interface DepartmentRecord {
  id: string;
  workspaceId: string;
  name: string;
  shortName: string;
  directorAgentId: string | null;
  color: AccentColor | string;
  icon: string;
  mission: string;
  responsibilities: string[];
  monthlyTarget: string;
  monthlyBudget: number;
  seatCount: number;
  status: string;
  sortOrder: number;
  createdAt: string;
}

export interface PositionRecord {
  id: string;
  workspaceId: string;
  departmentId: string;
  title: string;
  tier: string;
  description: string;
  assignedAgentId: string | null;
  createdAt: string;
}

export interface AiAgentRecord {
  id: string;
  workspaceId: string;
  employeeCode: string;
  name: string;
  shortTitle: string;
  role: string;
  tier: 'executive' | 'director' | 'manager' | 'specialist' | 'operational' | string;
  departmentId: string | null;
  managerId: string | null;
  model: string;
  thinkingLevel: string;
  autonomyLevel: 'autonomous' | 'supervised' | 'approval_required' | string;
  status: 'active' | 'executing' | 'idle' | 'awaiting_approval' | 'paused' | 'error' | string;
  jobDescription: string;
  responsibilities: string[];
  instructions: string;
  objectives: string[];
  toolPermissions: string[];
  knowledgeScopes: string[];
  memoryNotes: string[];
  avatarSeed: string;
  accentColor: string;
  costPerRunUsd: number;
  monthlyBudgetUsd?: number;
  autoRouteTier?: string;
  createdAt: string;
}

export interface ClientRecord {
  id: string;
  workspaceId: string;
  code: string;
  name: string;
  industry: string;
  contactName: string;
  email: string;
  phone: string;
  accountManagerId: string | null;
  status: string;
  tier: string;
  monthlyValueUsd: number;
  leadSource: string;
  leadScore: number;
  pipelineStage: string;
  nextAction: string;
  onboardingStep: number;
  notes: string;
  createdAt: string;
}

export interface OpportunityRecord {
  id: string;
  workspaceId: string;
  clientId: string | null;
  title: string;
  valueUsd: number;
  stage: string;
  probabilityPct: number;
  ownerAgentId: string | null;
  expectedCloseDate: string;
  createdAt: string;
}

export interface ProjectRecord {
  id: string;
  workspaceId: string;
  clientId: string | null;
  departmentId: string | null;
  name: string;
  managerId: string | null;
  budgetUsd: number;
  status: string;
  progressPct: number;
  startDate: string;
  endDate: string;
  createdAt: string;
}

export interface TaskRecord {
  id: string;
  workspaceId: string;
  taskCode: string;
  title: string;
  description: string;
  objective: string;
  departmentId: string | null;
  assigneeId: string | null;
  managerId: string | null;
  clientId: string | null;
  projectId: string | null;
  priority: 'low' | 'medium' | 'high' | 'critical' | string;
  category: string;
  status: 'backlog' | 'pending' | 'assigned' | 'in_progress' | 'awaiting_approval' | 'completed' | 'failed' | 'cancelled' | string;
  dueDate: string;
  dependencies: string[];
  estimatedCostUsd: number;
  requiresApproval: boolean;
  approvalId: string | null;
  output: string | null;
  error: string | null;
  verificationHash: string | null;
  lockedBy: string | null;
  idempotencyKey: string | null;
  retryCount: number;
  createdAt: string;
  completedAt: string | null;
}

export interface TaskExecutionRecord {
  id: string;
  workspaceId: string;
  taskId: string;
  agentId: string | null;
  model: string;
  status: string;
  outputSummary: string;
  fullOutput: string;
  errorMessage: string | null;
  latencyMs: number;
  estimatedCostUsd: number | null;
  verificationHash: string;
  createdAt: string;
}

export interface ApprovalRecord {
  id: string;
  workspaceId: string;
  title: string;
  description: string;
  category: string;
  amountUsd: number | null;
  departmentId: string | null;
  requesterId: string | null;
  taskId: string | null;
  riskLevel: 'low' | 'medium' | 'high' | string;
  rationale: string;
  impactSummary: string;
  status: 'pending' | 'approved' | 'rejected' | 'changes_requested' | string;
  decisionNote: string | null;
  decidedByUid: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface MessageRecord {
  id: string;
  workspaceId: string;
  channel: string;
  channelType: string;
  senderId: string;
  senderName: string;
  recipientId: string | null;
  subject: string;
  body: string;
  taskId: string | null;
  read: boolean;
  createdAt: string;
}

export interface MeetingRecord {
  id: string;
  workspaceId: string;
  title: string;
  objective: string;
  participants: string[];
  agenda: string;
  discussionSummary: string;
  decisions: string[];
  actionItems: string[];
  status: string;
  createdAt: string;
}

export interface AnnouncementRecord {
  id: string;
  workspaceId: string;
  title: string;
  body: string;
  authorName: string;
  priority: string;
  createdAt: string;
}

export interface SocialAccountRecord {
  id: string;
  workspaceId: string;
  platform: string;
  accountName: string;
  handle: string;
  connectionStatus: 'not_connected' | 'connected' | 'error' | string;
  permissions: string;
  lastSyncAt: string | null;
  notes: string;
  createdAt: string;
}

export interface PostRecord {
  id: string;
  workspaceId: string;
  clientId: string | null;
  platform: string;
  handle: string;
  caption: string;
  hashtags: string;
  status: string;
  authorAgentId: string | null;
  scheduledFor: string;
  publishMode: string;
  createdAt: string;
}

export interface ContentAssetRecord {
  id: string;
  workspaceId: string;
  title: string;
  assetType: string;
  brandName: string;
  body: string;
  status: string;
  authorAgentId: string | null;
  version: number;
  createdAt: string;
}

export interface BrandRecord {
  id: string;
  workspaceId: string;
  name: string;
  primaryColor: string;
  secondaryColor: string;
  toneOfVoice: string;
  guidelines: string;
  createdAt: string;
}

export interface CampaignRecord {
  id: string;
  workspaceId: string;
  clientId: string | null;
  name: string;
  objective: string;
  audience: string;
  channels: string;
  budgetUsd: number;
  spentUsd: number;
  leadsGenerated: number;
  conversions: number;
  ownerAgentId: string | null;
  status: string;
  createdAt: string;
}

export interface SeoItemRecord {
  id: string;
  workspaceId: string;
  keyword: string;
  auditIssue: string;
  recommendation: string;
  priority: string;
  status: string;
  createdAt: string;
}

export interface ProposalRecord {
  id: string;
  workspaceId: string;
  clientId: string | null;
  title: string;
  amountUsd: number;
  status: string;
  validUntil: string;
  createdAt: string;
}

export interface ContractRecord {
  id: string;
  workspaceId: string;
  clientId: string | null;
  title: string;
  valueUsd: number;
  status: string;
  startDate: string;
  renewalDate: string;
  createdAt: string;
}

export interface TicketRecord {
  id: string;
  workspaceId: string;
  code: string;
  clientId: string | null;
  subject: string;
  description: string;
  priority: string;
  assignedAgentId: string | null;
  status: string;
  satisfactionRating: number | null;
  resolutionNote: string | null;
  createdAt: string;
}

export interface AccountRecord {
  id: string;
  workspaceId: string;
  code: string;
  name: string;
  accountType: 'asset' | 'liability' | 'equity' | 'revenue' | 'expense' | string;
  createdAt: string;
}

export interface JournalEntryRecord {
  id: string;
  workspaceId: string;
  entryDate: string;
  reference: string;
  description: string;
  debitAccountCode: string;
  creditAccountCode: string;
  amountUsd: number;
  status: string;
  createdByUid: string | null;
  createdAt: string;
}

export interface InvoiceRecord {
  id: string;
  workspaceId: string;
  number: string;
  clientId: string | null;
  counterparty: string;
  type: 'receivable' | 'payable' | string;
  category: string;
  amountUsd: number;
  currency: string;
  status: string;
  dueDate: string;
  issuedAt: string;
}

export interface BudgetRecord {
  id: string;
  workspaceId: string;
  departmentId: string | null;
  period: string;
  allocatedUsd: number;
  spentUsd: number;
  status: string;
  createdAt: string;
}

export interface HumanStaffRecord {
  id: string;
  workspaceId: string;
  fullName: string;
  jobTitle: string;
  departmentId: string | null;
  email: string;
  role: string;
  status: string;
  createdAt: string;
}

export interface ProcurementRecord {
  id: string;
  workspaceId: string;
  supplier: string;
  itemDescription: string;
  amountUsd: number;
  status: string;
  createdAt: string;
}

export interface SopRecord {
  id: string;
  workspaceId: string;
  title: string;
  departmentId: string | null;
  category: string;
  content: string;
  version: string;
  updatedAt: string;
}

export interface WorkflowRecord {
  id: string;
  workspaceId: string;
  name: string;
  triggerEvent: string;
  actionSummary: string;
  departmentId: string | null;
  enabled: boolean;
  approvalThresholdUsd: number;
  executionsCount: number;
  lastStatus: string;
  updatedAt: string;
}

export interface WorkflowRunRecord {
  id: string;
  workspaceId: string;
  workflowId: string;
  status: string;
  errorDetails: string | null;
  outputSummary: string;
  startedAt: string;
  finishedAt: string | null;
}

export interface IntegrationRecord {
  id: string;
  workspaceId: string;
  name: string;
  category: string;
  endpointUrl: string;
  status: 'not_connected' | 'configured' | 'error' | string;
  note: string;
  lastCheckedAt: string | null;
}

export interface KnowledgeItemRecord {
  id: string;
  workspaceId: string;
  title: string;
  scope: string;
  category?: string;
  departmentIds: string[];
  summary: string;
  content?: string;
  tags?: string[];
  sourceType?: string;
  sourceRef?: string;
  version?: number;
  status?: string;
  chunkCount?: number;
  embeddingStatus?: string;
  embeddingModel?: string;
  lastIndexedAt?: string | null;
  authorId: string | null;
  updatedAt: string;
}

export interface KnowledgeChunkRecord {
  id: string;
  workspaceId: string;
  documentId: string;
  chunkIndex: number;
  heading: string;
  content: string;
  scope: string;
  tokenCount: number;
  contentHash: string;
  hasEmbedding: boolean;
  embeddingModel: string;
  createdAt: string;
}

export interface AiProviderRecord {
  id: string;
  workspaceId: string;
  name: string;
  providerType: string;
  baseUrl: string;
  chatModel: string;
  embeddingModel: string;
  apiKeyEnvVar: string;
  contextWindow: number;
  isDefault: boolean;
  status: string;
  lastLatencyMs: number | null;
  discoveredModels: string[];
  notes: string;
  priorityOrder?: number;
  fallbackEnabled?: boolean;
  rerankEndpoint?: string;
  rerankModel?: string;
  supportsVision?: boolean;
  supportsTools?: boolean;
  lastCheckedAt: string | null;
  updatedAt: string;
  envConfigured?: boolean;
}

export interface RagQueryLogRecord {
  id: string;
  workspaceId: string;
  query: string;
  providerId: string | null;
  providerName: string;
  model: string;
  retrievalMode: string;
  chunksRetrieved: number;
  citedDocIds: string[];
  topScore: number | null;
  answer: string;
  latencyMs: number;
  status: string;
  errorMessage: string | null;
  feedback: string | null;
  createdAt: string;
}

export interface TrainingExampleRecord {
  id: string;
  workspaceId: string;
  departmentId: string | null;
  agentId: string | null;
  sourceDocId: string | null;
  question: string;
  idealAnswer: string;
  contextSnippet: string;
  category: string;
  difficulty: string;
  tags: string[];
  status: string;
  lastEvalScore: number | null;
  lastEvalModel: string | null;
  lastEvalOutput: string | null;
  lastEvalAt: string | null;
  createdAt: string;
}

export interface ObjectiveRecord {
  id: string;
  workspaceId: string;
  title: string;
  departmentId: string | null;
  directorId: string | null;
  targetDate: string;
  progressPct: number;
  outcome: string;
  createdAt: string;
}

export interface DecisionRecord {
  id: string;
  workspaceId: string;
  title: string;
  source: string;
  responsibleAgentId: string | null;
  approvalStatus: string;
  outcome: string;
  createdAt: string;
}

export interface NotificationRecord {
  id: string;
  workspaceId: string;
  title: string;
  body: string;
  category: string;
  read: boolean;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  workspaceId: string;
  actorUid: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

/** Tools that need a service of their own on the server. False = not set up, so it cannot work. */
export interface ServerTools {
  speech: boolean;
  transcribe: boolean;
  image: boolean;
  imageEdit: boolean;
  cutout: boolean;
  video: boolean;
  music: boolean;
  ollama: boolean;
}

export interface BosBootstrapPayload {
  user: {
    uid: string;
    email: string;
    displayName: string;
    role: string;
  };
  aiConfigured: boolean;
  serverTools: ServerTools;
  workspaces: WorkspaceRecord[];
  activeWorkspaceId: string;
  /** Customers only: what this person may do here, and the agency they work with. */
  activeRole?: CustomerRole;
  agencyBrand?: { name: string; logoId: string | null; color: string; linkBase: string | null } | null;
  departments: DepartmentRecord[];
  positions: PositionRecord[];
  agents: AiAgentRecord[];
  clients: ClientRecord[];
  opportunities: OpportunityRecord[];
  projects: ProjectRecord[];
  tasks: TaskRecord[];
  taskExecutions: TaskExecutionRecord[];
  approvals: ApprovalRecord[];
  messages: MessageRecord[];
  meetings: MeetingRecord[];
  announcements: AnnouncementRecord[];
  socialAccounts: SocialAccountRecord[];
  posts: PostRecord[];
  contentAssets: ContentAssetRecord[];
  brands: BrandRecord[];
  campaigns: CampaignRecord[];
  seoItems: SeoItemRecord[];
  proposals: ProposalRecord[];
  contracts: ContractRecord[];
  tickets: TicketRecord[];
  accounts: AccountRecord[];
  journalEntries: JournalEntryRecord[];
  invoices: InvoiceRecord[];
  budgets: BudgetRecord[];
  humanStaff: HumanStaffRecord[];
  procurements: ProcurementRecord[];
  sops: SopRecord[];
  workflows: WorkflowRecord[];
  workflowRuns: WorkflowRunRecord[];
  integrations: IntegrationRecord[];
  knowledgeItems: KnowledgeItemRecord[];
  knowledgeChunks?: KnowledgeChunkRecord[];
  aiProviders?: AiProviderRecord[];
  ragQueryLogs?: RagQueryLogRecord[];
  trainingExamples?: TrainingExampleRecord[];
  mcpServers?: McpServerRecord[];
  scheduledJobs?: ScheduledJobRecord[];
  jobRuns?: JobRunRecord[];
  webhookEndpoints?: WebhookEndpointRecord[];
  webhookDeliveries?: WebhookDeliveryRecord[];
  workspaceMembers?: WorkspaceMemberRecord[];
  trainingJobs?: TrainingJobRecord[];
  mediaAssets?: MediaAssetRecord[];
  guardrails?: WorkspaceGuardrailsRecord;
  pgVectorEnabled?: boolean;
  objectives: ObjectiveRecord[];
  decisions: DecisionRecord[];
  notifications: NotificationRecord[];
  auditLogs: AuditLogRecord[];
}

export interface McpServerRecord {
  id: string;
  workspaceId: string;
  name: string;
  endpointUrl: string;
  authEnvVar: string;
  transport: string;
  enabled: boolean;
  allowedTools: string[];
  discoveredTools: Array<{ name: string; description: string; inputSchema?: Record<string, unknown> }>;
  status: string;
  lastLatencyMs: number | null;
  lastCheckedAt: string | null;
  notes: string;
  createdAt: string;
}

export interface ScheduledJobRecord {
  id: string;
  workspaceId: string;
  name: string;
  jobType: string;
  intervalMinutes: number;
  enabled: boolean;
  maxRetries: number;
  retryCount: number;
  status: string;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastSummary: string;
  lastError: string | null;
  payloadJson: Record<string, unknown>;
  createdAt: string;
}

export interface JobRunRecord {
  id: string;
  workspaceId: string;
  jobId: string;
  status: string;
  attempt: number;
  latencyMs: number;
  outputSummary: string;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface WebhookEndpointRecord {
  id: string;
  workspaceId: string;
  name: string;
  direction: string;
  url: string;
  events: string[];
  signingKeyEnvVar: string;
  enabled: boolean;
  lastStatus: string;
  lastTriggeredAt: string | null;
  createdAt: string;
}

export interface WebhookDeliveryRecord {
  id: string;
  workspaceId: string;
  endpointId: string;
  eventType: string;
  direction: string;
  statusCode: number | null;
  ok: boolean;
  payloadSummary: string;
  responseBody: string;
  attempt: number;
  createdAt: string;
}

export interface WorkspaceMemberRecord {
  id: string;
  workspaceId: string;
  email: string;
  uid: string | null;
  displayName: string;
  role: string;
  departmentIds: string[];
  status: string;
  mfaRequired: boolean;
  invitedByUid: string | null;
  lastActiveAt: string | null;
  createdAt: string;
}

export interface TrainingJobRecord {
  id: string;
  workspaceId: string;
  name: string;
  baseModel: string;
  providerType: string;
  method: string;
  datasetCount: number;
  epochs: number;
  learningRate: number;
  loraRank: number;
  status: string;
  evalScorePct: number | null;
  baselineScorePct: number | null;
  adapterRef: string;
  configYaml: string;
  notes: string;
  promotedAt: string | null;
  createdAt: string;
}

export interface MediaAssetRecord {
  id: string;
  workspaceId: string;
  title: string;
  mediaType: string;
  provider: string;
  model: string;
  prompt: string;
  mimeType: string;
  contentUrl: string;
  fileBytes?: number | null;
  extractedText: string;
  structuredJson: Record<string, unknown> | null;
  linkedEntityType: string | null;
  linkedEntityId: string | null;
  createdAt: string;
}

export interface WorkspaceGuardrailsRecord {
  id: string;
  workspaceId: string;
  piiRedactionEnabled: boolean;
  promptFirewallEnabled: boolean;
  defaultMonthlyAgentCapUsd: number;
  logRetentionDays: number;
  allowExternalWebSearch: boolean;
  allowMcpTools: boolean;
  requireApprovalOnMutations: boolean;
  autoRoutingEnabled: boolean;
  rerankingEnabled: boolean;
  hydeEnabled: boolean;
  updatedAt: string;
}

export interface SearchHit {
  type:
    | 'agent'
    | 'department'
    | 'task'
    | 'client'
    | 'project'
    | 'invoice'
    | 'campaign'
    | 'post'
    | 'sop'
    | 'knowledge';
  id: string;
  title: string;
  subtitle: string;
  module: NavModuleId;
}
