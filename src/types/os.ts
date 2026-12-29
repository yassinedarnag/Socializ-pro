export type NavSection =
  | 'dashboard'
  | 'organization'
  | 'workforce'
  | 'departments'
  | 'tasks'
  | 'communication'
  | 'clients'
  | 'social'
  | 'content'
  | 'campaigns'
  | 'finance'
  | 'hr'
  | 'operations'
  | 'analytics'
  | 'automation'
  | 'settings';

export type SharedModelId =
  | 'gemini-helium'
  | 'gemini-3.5-flash-lite'
  | 'gemini-4-hydrogen';

export type AgentTier = 'executive' | 'director' | 'specialist';

export type AgentStatus = 'active' | 'working' | 'idle' | 'error';

export type TaskStatus =
  | 'queued'
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'rejected';

export type TaskPriority = 'low' | 'medium' | 'high' | 'critical';

export type AutonomyLevel = 'autonomous' | 'supervised' | 'approval_required';

export type SensitivityCategory =
  | 'routine'
  | 'client_delivery'
  | 'budget_spend'
  | 'contract'
  | 'payment_release'
  | 'external_publish';

export type AccentColor = 'orange' | 'purple' | 'green' | 'blue' | 'pink' | 'cyan';

export type ToolPermission =
  | 'read_crm'
  | 'draft_content'
  | 'publish_social'
  | 'manage_campaigns'
  | 'read_finance'
  | 'propose_payment'
  | 'assign_tasks'
  | 'access_knowledge'
  | 'manage_hr';

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  type: 'internal_agency' | 'saas_tenant';
  industry: string;
  plan: 'Enterprise OS' | 'Growth Agency' | 'Starter Workforce';
  monthlyFee: number;
  status: 'active' | 'onboarding' | 'paused';
  ownerName: string;
  ownerEmail: string;
  createdAt: string;
  totalClientCountBaseline: number;
  publishedPostsBaseline: number;
  revenueBaseline: number;
  expensesBaseline: number;
  totalAgentSeats: number;
}

export interface Department {
  id: string;
  workspaceId: string;
  name: string;
  shortName: string;
  directorAgentId: string;
  color: AccentColor;
  icon:
    | 'megaphone'
    | 'share'
    | 'file'
    | 'trending'
    | 'wallet'
    | 'cog'
    | 'users'
    | 'palette'
    | 'heart'
    | 'monitor';
  mission: string;
  responsibilities: string[];
  monthlyTargetLabel: string;
  monthlyBudget: number;
  baseEfficiency: number;
  seatCount: number;
  sparkline: number[];
}

export interface Agent {
  id: string;
  workspaceId: string;
  name: string;
  shortTitle: string;
  role: string;
  tier: AgentTier;
  departmentId: string;
  managerId: string | null;
  model: SharedModelId;
  thinkingLevel: 'minimal' | 'low' | 'medium' | 'high';
  autonomyLevel: AutonomyLevel;
  status: AgentStatus;
  instructions: string;
  objectives: string[];
  toolPermissions: ToolPermission[];
  knowledgeScopes: string[];
  memoryNotes: string[];
  avatarSeed: string;
  accentColor: AccentColor;
  reportingCadence: 'Realtime' | 'Hourly' | 'Daily' | 'Weekly';
  costPerRunUsd: number;
  historicalCompleted: number;
  historicalFailed: number;
  showInStrip?: boolean;
}

export interface ExecutionRecord {
  id: string;
  workspaceId: string;
  taskId: string;
  agentId: string;
  model: SharedModelId;
  status: 'completed' | 'failed' | 'blocked';
  outputSummary: string;
  fullOutput: string;
  errorMessage?: string;
  latencyMs: number;
  estimatedCostUsd: number;
  verificationHash: string;
  timestamp: string;
}

export interface Task {
  id: string;
  workspaceId: string;
  title: string;
  description: string;
  assigneeId: string;
  creatorId: string;
  departmentId: string;
  clientId?: string;
  priority: TaskPriority;
  category: SensitivityCategory;
  estimatedCostUsd: number;
  status: TaskStatus;
  requiresApproval: boolean;
  approvalId?: string;
  output?: string;
  error?: string;
  verificationHash?: string;
  retryCount: number;
  createdAt: string;
  completedAt?: string;
}

export interface ApprovalRequest {
  id: string;
  workspaceId: string;
  title: string;
  subtitle: string;
  category: SensitivityCategory;
  amountUsd?: number;
  departmentId: string;
  requesterId: string;
  taskId?: string;
  riskLevel: 'low' | 'medium' | 'high';
  rationale: string;
  impactSummary: string;
  status: 'pending' | 'approved' | 'rejected' | 'revision_requested';
  decisionNote?: string;
  createdAt: string;
  decidedAt?: string;
}

export interface AgentMessage {
  id: string;
  workspaceId: string;
  channel: string;
  senderId: string;
  recipientId: string;
  subject: string;
  body: string;
  taskId?: string;
  timestamp: string;
  read: boolean;
}

export interface Client {
  id: string;
  workspaceId: string;
  code: string;
  name: string;
  industry: string;
  contactName: string;
  contactEmail: string;
  monthlyValue: number;
  growthPct: number;
  contractStatus: 'active' | 'renewal_pending' | 'onboarding' | 'paused';
  tier: 'Enterprise' | 'Growth' | 'Retainer';
  assignedDepartmentIds: string[];
  deliverablesCompleted: number;
  accentColor: AccentColor;
  notes: string;
}

export interface Invoice {
  id: string;
  workspaceId: string;
  number: string;
  clientId: string;
  clientName: string;
  amount: number;
  type: 'revenue' | 'expense';
  category: string;
  status: 'paid' | 'pending' | 'approved' | 'overdue';
  issuedAt: string;
}

export interface PostItem {
  id: string;
  workspaceId: string;
  clientId?: string;
  platform: 'Instagram' | 'LinkedIn' | 'X' | 'TikTok';
  handle: string;
  caption: string;
  status: 'published' | 'scheduled' | 'draft' | 'awaiting_approval';
  engagementRate?: number;
  authorAgentId: string;
  taskId?: string;
  scheduledFor: string;
}

export interface Campaign {
  id: string;
  workspaceId: string;
  name: string;
  clientId: string;
  ownerAgentId: string;
  budgetUsd: number;
  spentUsd: number;
  roas: number;
  status: 'active' | 'awaiting_approval' | 'paused' | 'completed';
  channel: string;
  targetObjective: string;
}

export interface AutomationRule {
  id: string;
  workspaceId: string;
  name: string;
  trigger: string;
  action: string;
  departmentId: string;
  enabled: boolean;
  approvalThresholdUsd: number;
  requireApprovalForExternalPublish: boolean;
  requireApprovalForContracts: boolean;
  executionsCount: number;
}

export interface KnowledgeItem {
  id: string;
  workspaceId: string;
  title: string;
  scope: string;
  departmentIds: string[];
  summary: string;
  updatedAt: string;
  authorId: string;
}

export interface ActivityItem {
  id: string;
  workspaceId: string;
  type: 'post' | 'campaign' | 'client' | 'invoice' | 'task' | 'approval' | 'error' | 'agent';
  title: string;
  subtitle: string;
  metaRight?: string;
  metaColor?: 'green' | 'orange' | 'red' | 'blue' | 'slate';
  timestamp: string;
}

export interface OSState {
  version: string;
  workspaces: Workspace[];
  activeWorkspaceId: string;
  departments: Department[];
  agents: Agent[];
  tasks: Task[];
  executions: ExecutionRecord[];
  approvals: ApprovalRequest[];
  messages: AgentMessage[];
  clients: Client[];
  invoices: Invoice[];
  posts: PostItem[];
  campaigns: Campaign[];
  automations: AutomationRule[];
  knowledge: KnowledgeItem[];
  activities: ActivityItem[];
}
