import type { BrandProposal, IntakeAnswers, Persona, VoiceProfile } from '../utils/brandVoice.ts';
import type { EmailContent } from '../utils/emailContent.ts';
import type { PictureDesign } from '../utils/pictures.ts';
import type { Intent } from '../utils/inbox.ts';
import type { PostQuality } from '../utils/postQuality.ts';
import type { Version as PostContent } from '../utils/postVersions.ts';
import type { ContentPack, IdeaSource } from '../utils/autopilot.ts';
import type { PageChanges, PageText } from '../utils/competitors.ts';
import type { SiteCheck } from '../utils/seo.ts';
import type { OrderItem } from '../utils/orderFile.ts';
import type { ReviewLink } from '../utils/reviews.ts';
import type { Reward } from '../utils/loyalty.ts';
import type { PageContent } from '../utils/landingPage.ts';
import type { TestResult, Version } from '../utils/experiments.ts';
import type { ForecastMetric, Method } from '../utils/forecasting.ts';
import type { LegalKind } from '../utils/legalText.ts';
import type { Base, Changes, Measured, Typed, WhatIfResult } from '../utils/whatIf.ts';
import type { ReelPlan } from '../utils/reels.ts';
import { sql } from 'drizzle-orm';
import {
  bigint, boolean,
  type AnyPgColumn,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

const pgVector = customType<{ data: number[] | null; driverData: string | null }>({
  dataType() {
    return 'vector';
  },
  toDriver(val: number[] | null): string | null {
    if (!val || !Array.isArray(val) || val.length === 0) return null;
    return `[${val.map((n) => (Number.isFinite(n) ? Number(n.toFixed(6)) : 0)).join(',')}]`;
  },
  fromDriver(val: string | null): number[] | null {
    if (!val || typeof val !== 'string') return null;
    try {
      const cleaned = val.trim().replace(/^\[/, '').replace(/\]$/, '');
      if (!cleaned) return null;
      return cleaned.split(',').map((s) => Number(s));
    } catch {
      return null;
    }
  },
});

// 1. Human Users (linked to Firebase Auth UID)
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default('Administrator'),
  role: text('role').notNull().default('owner'), // owner | admin | manager | viewer
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 2. Multi-Tenant Workspaces (Internal Company + Customer SaaS Workspaces)
export const workspaces = pgTable('workspaces', {
  id: text('id').primaryKey(),
  ownerUid: text('owner_uid')
    .references(() => users.uid)
    .notNull(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  type: text('type').notNull().default('internal_company'), // internal_company | customer_workspace
  industry: text('industry').notNull().default('AI Business Operations'),
  plan: text('plan').notNull().default('Enterprise BOS'),
  monthlyFee: doublePrecision('monthly_fee').notNull().default(0),
  currency: text('currency').notNull().default('USD'),
  timezone: text('timezone').notNull().default('Africa/Casablanca'),
  status: text('status').notNull().default('active'),
  approvalBoardToken: text('approval_board_token'), // unguessable key for the public approval link
  /** Set for a client of an agency: the workspace whose plan, limits and payment it shares. */
  billingWorkspaceId: text('billing_workspace_id').references((): AnyPgColumn => workspaces.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [index('workspaces_billing').on(t.billingWorkspaceId)]);

// 3. Departments (18 canonical departments per workspace)
export const departments = pgTable('departments', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  shortName: text('short_name').notNull(),
  directorAgentId: text('director_agent_id'),
  color: text('color').notNull().default('orange'),
  icon: text('icon').notNull().default('building'),
  mission: text('mission').notNull().default(''),
  responsibilities: jsonb('responsibilities').$type<string[]>().notNull().default([]),
  monthlyTarget: text('monthly_target').notNull().default(''),
  monthlyBudget: doublePrecision('monthly_budget').notNull().default(0),
  seatCount: integer('seat_count').notNull().default(1),
  status: text('status').notNull().default('active'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 4. Organization Positions
export const positions = pgTable('positions', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  departmentId: text('department_id')
    .references(() => departments.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  tier: text('tier').notNull().default('specialist'), // executive | director | manager | specialist | operational
  description: text('description').notNull().default(''),
  assignedAgentId: text('assigned_agent_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 5. AI Workforce Employees
export const aiAgents = pgTable('ai_agents', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  employeeCode: text('employee_code').notNull(),
  name: text('name').notNull(),
  shortTitle: text('short_title').notNull(),
  role: text('role').notNull(),
  tier: text('tier').notNull().default('specialist'), // executive | director | manager | specialist | operational
  departmentId: text('department_id')
    .references(() => departments.id, { onDelete: 'set null' }),
  managerId: text('manager_id'),
  model: text('model').notNull().default('gemini-helium'),
  thinkingLevel: text('thinking_level').notNull().default('low'),
  autonomyLevel: text('autonomy_level').notNull().default('supervised'), // autonomous | supervised | approval_required
  status: text('status').notNull().default('active'), // active | executing | idle | awaiting_approval | paused | error
  jobDescription: text('job_description').notNull().default(''),
  responsibilities: jsonb('responsibilities').$type<string[]>().notNull().default([]),
  instructions: text('instructions').notNull().default(''),
  objectives: jsonb('objectives').$type<string[]>().notNull().default([]),
  toolPermissions: jsonb('tool_permissions').$type<string[]>().notNull().default([]),
  knowledgeScopes: jsonb('knowledge_scopes').$type<string[]>().notNull().default([]),
  memoryNotes: jsonb('memory_notes').$type<string[]>().notNull().default([]),
  avatarSeed: text('avatar_seed').notNull().default('ceo'),
  accentColor: text('accent_color').notNull().default('orange'),
  costPerRunUsd: doublePrecision('cost_per_run_usd').notNull().default(0.004),
  monthlyBudgetUsd: doublePrecision('monthly_budget_usd').notNull().default(25),
  autoRouteTier: text('auto_route_tier').notNull().default('balanced'), // fast | balanced | deep | local
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 6. Clients & CRM
export const clients = pgTable('clients', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  industry: text('industry').notNull().default(''),
  contactName: text('contact_name').notNull().default(''),
  email: text('email').notNull().default(''),
  phone: text('phone').notNull().default(''),
  accountManagerId: text('account_manager_id'),
  status: text('status').notNull().default('active'), // prospect | onboarding | active | at_risk | overdue | paused
  tier: text('tier').notNull().default('Growth'),
  monthlyValueUsd: doublePrecision('monthly_value_usd').notNull().default(0),
  leadSource: text('lead_source').notNull().default('Direct'),
  leadScore: integer('lead_score').notNull().default(70),
  pipelineStage: text('pipeline_stage').notNull().default('won'), // new_lead | contacted | qualified | proposal | negotiation | won | lost
  nextAction: text('next_action').notNull().default(''),
  onboardingStep: integer('onboarding_step').notNull().default(8),
  notes: text('notes').notNull().default(''),
  fromShop: boolean('from_shop').notNull().default(false), // added by an order import: a customer, but never a lead
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 7. Sales Opportunities
export const opportunities = pgTable('opportunities', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  clientId: text('client_id').references(() => clients.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  valueUsd: doublePrecision('value_usd').notNull().default(0),
  stage: text('stage').notNull().default('new_lead'),
  probabilityPct: integer('probability_pct').notNull().default(25),
  ownerAgentId: text('owner_agent_id'),
  expectedCloseDate: text('expected_close_date').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 8. Projects (Operations)
export const projects = pgTable('projects', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  clientId: text('client_id').references(() => clients.id, { onDelete: 'set null' }),
  departmentId: text('department_id').references(() => departments.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  managerId: text('manager_id'),
  budgetUsd: doublePrecision('budget_usd').notNull().default(0),
  status: text('status').notNull().default('active'), // active | on_hold | completed
  progressPct: integer('progress_pct').notNull().default(0),
  startDate: text('start_date').notNull().default(''),
  endDate: text('end_date').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 9. Tasks (with idempotency key & locking)
export const tasks = pgTable('tasks', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  taskCode: text('task_code').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  objective: text('objective').notNull().default(''),
  departmentId: text('department_id').references(() => departments.id, { onDelete: 'set null' }),
  assigneeId: text('assignee_id').references(() => aiAgents.id, { onDelete: 'set null' }),
  managerId: text('manager_id'),
  clientId: text('client_id').references(() => clients.id, { onDelete: 'set null' }),
  projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
  priority: text('priority').notNull().default('medium'), // low | medium | high | critical
  category: text('category').notNull().default('routine'),
  status: text('status').notNull().default('pending'), // backlog | pending | assigned | in_progress | awaiting_approval | completed | failed | cancelled
  dueDate: text('due_date').notNull().default(''),
  dependencies: jsonb('dependencies').$type<string[]>().notNull().default([]),
  estimatedCostUsd: doublePrecision('estimated_cost_usd').notNull().default(0),
  requiresApproval: boolean('requires_approval').notNull().default(false),
  approvalId: text('approval_id'),
  output: text('output'),
  error: text('error'),
  verificationHash: text('verification_hash'),
  lockedBy: text('locked_by'),
  idempotencyKey: text('idempotency_key').unique(),
  retryCount: integer('retry_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  completedAt: timestamp('completed_at'),
});

// 10. Task Execution History (verifiable outputs & real metrics)
export const taskExecutions = pgTable('task_executions', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  taskId: text('task_id')
    .references(() => tasks.id, { onDelete: 'cascade' })
    .notNull(),
  agentId: text('agent_id')
    .references(() => aiAgents.id, { onDelete: 'set null' }),
  model: text('model').notNull(),
  status: text('status').notNull(), // completed | failed | blocked
  outputSummary: text('output_summary').notNull().default(''),
  fullOutput: text('full_output').notNull().default(''),
  errorMessage: text('error_message'),
  latencyMs: integer('latency_ms').notNull().default(0),
  /** Tokens times list price. Null when the price of the model or the use of tokens is not known. */
  estimatedCostUsd: doublePrecision('estimated_cost_usd'),
  verificationHash: text('verification_hash').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 11. Human-in-the-Loop Approvals
export const approvals = pgTable('approvals', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  category: text('category').notNull().default('budget_spend'),
  amountUsd: doublePrecision('amount_usd'),
  departmentId: text('department_id').references(() => departments.id, { onDelete: 'set null' }),
  requesterId: text('requester_id'),
  taskId: text('task_id'),
  entityType: text('entity_type'), // campaign | contract: the one record this decision releases
  entityId: text('entity_id'),
  riskLevel: text('risk_level').notNull().default('medium'), // low | medium | high
  rationale: text('rationale').notNull().default(''),
  impactSummary: text('impact_summary').notNull().default(''),
  status: text('status').notNull().default('pending'), // pending | approved | rejected | changes_requested
  decisionNote: text('decision_note'),
  decidedByUid: text('decided_by_uid'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  decidedAt: timestamp('decided_at'),
});

// 12. Internal Messaging & Escalation Channels
export const messages = pgTable('messages', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  channel: text('channel').notNull().default('#executive'),
  channelType: text('channel_type').notNull().default('department'), // direct | department | management | project | escalation
  senderId: text('sender_id').notNull(),
  senderName: text('sender_name').notNull(),
  recipientId: text('recipient_id'),
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  taskId: text('task_id'),
  read: boolean('read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 13. AI Meetings & Announcements
export const meetings = pgTable('meetings', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  objective: text('objective').notNull(),
  participants: jsonb('participants').$type<string[]>().notNull().default([]),
  agenda: text('agenda').notNull().default(''),
  discussionSummary: text('discussion_summary').notNull().default(''),
  decisions: jsonb('decisions').$type<string[]>().notNull().default([]),
  actionItems: jsonb('action_items').$type<string[]>().notNull().default([]),
  status: text('status').notNull().default('scheduled'), // scheduled | completed
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const announcements = pgTable('announcements', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  authorName: text('author_name').notNull(),
  priority: text('priority').notNull().default('normal'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 14. Social Media Accounts & Posts
export const socialAccounts = pgTable('social_accounts', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  platform: text('platform').notNull(),
  accountName: text('account_name').notNull(),
  handle: text('handle').notNull(),
  connectionStatus: text('connection_status').notNull().default('not_connected'), // not_connected | connected | error
  permissions: text('permissions').notNull().default('Not authorized'),
  lastSyncAt: timestamp('last_sync_at'),
  notes: text('notes').notNull().default('External API credentials not configured.'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const posts = pgTable('posts', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  clientId: text('client_id').references(() => clients.id, { onDelete: 'set null' }),
  platform: text('platform').notNull(),
  handle: text('handle').notNull(),
  caption: text('caption').notNull(),
  hashtags: text('hashtags').notNull().default(''),
  status: text('status').notNull().default('draft'), // draft | pending_review | scheduled | publishing | published | failed
  authorAgentId: text('author_agent_id'),
  scheduledFor: text('scheduled_for').notNull().default(''),
  publishMode: text('publish_mode').notNull().default('manual_draft'), // manual_draft | api_published
  approvedAt: timestamp('approved_at'), // set by an explicit approval; required for auto-publishing
  publishStartedAt: timestamp('publish_started_at'),
  publishedAt: timestamp('published_at'),
  externalPostId: text('external_post_id'),
  publishedUrl: text('published_url'),
  publishError: text('publish_error'),
  imageId: text('image_id').references((): AnyPgColumn => brandAssets.id), // the approval covers this exact picture
  videoId: text('video_id').references((): AnyPgColumn => mediaAssets.id), // instead of a picture; the approval covers it too
  quality: jsonb('quality').$type<PostQuality>(), // the last check of the text; `key` tells which text it was
  recycledFrom: text('recycled_from').references((): AnyPgColumn => posts.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [index('posts_recycled_from').on(t.recycledFrom)]);

// 15. Content Studio Assets & Brands
export const contentAssets = pgTable('content_assets', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  assetType: text('asset_type').notNull().default('article'), // caption | article | blog | script | ad_copy | email | image_prompt | video_script
  brandName: text('brand_name').notNull().default(''),
  body: text('body').notNull(),
  status: text('status').notNull().default('draft'), // draft | ai_review | approved | published
  authorAgentId: text('author_agent_id'),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const brands = pgTable('brands', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  primaryColor: text('primary_color').notNull().default('#f97316'),
  secondaryColor: text('secondary_color').notNull().default('#0c1322'),
  toneOfVoice: text('tone_of_voice').notNull().default('Professional and clear'),
  guidelines: text('guidelines').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 16. Marketing Campaigns & SEO
export const campaigns = pgTable('campaigns', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  clientId: text('client_id').references(() => clients.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  objective: text('objective').notNull().default(''),
  audience: text('audience').notNull().default(''),
  channels: text('channels').notNull().default(''),
  budgetUsd: doublePrecision('budget_usd').notNull().default(0),
  spentUsd: doublePrecision('spent_usd').notNull().default(0),
  leadsGenerated: integer('leads_generated').notNull().default(0),
  conversions: integer('conversions').notNull().default(0),
  ownerAgentId: text('owner_agent_id'),
  status: text('status').notNull().default('pending_approval'), // pending_approval | approved | active | paused | completed
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const seoItems = pgTable('seo_items', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  keyword: text('keyword').notNull(),
  auditIssue: text('audit_issue').notNull().default(''),
  recommendation: text('recommendation').notNull().default(''),
  priority: text('priority').notNull().default('medium'),
  status: text('status').notNull().default('open'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 17. Sales Proposals & Contracts
export const proposals = pgTable('proposals', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  clientId: text('client_id').references(() => clients.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  amountUsd: doublePrecision('amount_usd').notNull().default(0),
  status: text('status').notNull().default('draft'), // draft | sent | accepted | declined
  validUntil: text('valid_until').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const contracts = pgTable('contracts', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  clientId: text('client_id').references(() => clients.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  valueUsd: doublePrecision('value_usd').notNull().default(0),
  status: text('status').notNull().default('awaiting_approval'), // draft | awaiting_approval | active | renewal_due | expired
  startDate: text('start_date').notNull().default(''),
  renewalDate: text('renewal_date').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 18. Customer Success Tickets
export const tickets = pgTable('tickets', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  code: text('code').notNull(),
  clientId: text('client_id').references(() => clients.id, { onDelete: 'set null' }),
  subject: text('subject').notNull(),
  description: text('description').notNull().default(''),
  priority: text('priority').notNull().default('medium'),
  assignedAgentId: text('assigned_agent_id'),
  status: text('status').notNull().default('open'), // open | in_progress | escalated | resolved
  satisfactionRating: integer('satisfaction_rating'),
  resolutionNote: text('resolution_note'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 19. Finance & Double-Entry Accounting
export const accounts = pgTable('accounts', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  accountType: text('account_type').notNull(), // asset | liability | equity | revenue | expense
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const journalEntries = pgTable('journal_entries', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  entryDate: text('entry_date').notNull(),
  reference: text('reference').notNull(),
  description: text('description').notNull(),
  debitAccountCode: text('debit_account_code').notNull(),
  creditAccountCode: text('credit_account_code').notNull(),
  amountUsd: doublePrecision('amount_usd').notNull(),
  status: text('status').notNull().default('posted'),
  createdByUid: text('created_by_uid'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const invoices = pgTable('invoices', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  number: text('number').notNull(),
  clientId: text('client_id').references(() => clients.id, { onDelete: 'set null' }),
  counterparty: text('counterparty').notNull(),
  type: text('type').notNull().default('receivable'), // receivable | payable
  category: text('category').notNull().default('Services'),
  amountUsd: doublePrecision('amount_usd').notNull(),
  currency: text('currency').notNull().default('USD'),
  status: text('status').notNull().default('sent'), // draft | sent | awaiting_approval | paid | overdue
  dueDate: text('due_date').notNull().default(''),
  issuedAt: timestamp('issued_at').defaultNow().notNull(),
});

export const budgets = pgTable('budgets', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  departmentId: text('department_id').references(() => departments.id, { onDelete: 'cascade' }),
  period: text('period').notNull().default('2026-Q4'),
  allocatedUsd: doublePrecision('allocated_usd').notNull().default(0),
  spentUsd: doublePrecision('spent_usd').notNull().default(0),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 20. HR — Human Administrators & Personnel (separate from AI Agents!)
export const humanStaff = pgTable('human_staff', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  fullName: text('full_name').notNull(),
  jobTitle: text('job_title').notNull(),
  departmentId: text('department_id').references(() => departments.id, { onDelete: 'set null' }),
  email: text('email').notNull(),
  role: text('role').notNull().default('admin'), // owner | admin | manager | viewer
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 21. Operations — Procurement & SOPs
export const procurements = pgTable('procurements', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  supplier: text('supplier').notNull(),
  itemDescription: text('item_description').notNull(),
  amountUsd: doublePrecision('amount_usd').notNull().default(0),
  status: text('status').notNull().default('pending_approval'), // requested | pending_approval | ordered | delivered
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const sops = pgTable('sops', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  departmentId: text('department_id').references(() => departments.id, { onDelete: 'set null' }),
  category: text('category').notNull().default('Procedure'),
  content: text('content').notNull(),
  version: text('version').notNull().default('1.0'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 22. Automation Workflows & Execution Runs
export const workflows = pgTable('workflows', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  triggerEvent: text('trigger_event').notNull(),
  actionSummary: text('action_summary').notNull(),
  departmentId: text('department_id').references(() => departments.id, { onDelete: 'set null' }),
  enabled: boolean('enabled').notNull().default(true),
  approvalThresholdUsd: doublePrecision('approval_threshold_usd').notNull().default(1000),
  executionsCount: integer('executions_count').notNull().default(0),
  lastStatus: text('last_status').notNull().default('idle'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const workflowRuns = pgTable('workflow_runs', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  workflowId: text('workflow_id')
    .references(() => workflows.id, { onDelete: 'cascade' })
    .notNull(),
  status: text('status').notNull(), // succeeded | failed | pending
  errorDetails: text('error_details'),
  outputSummary: text('output_summary').notNull().default(''),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  finishedAt: timestamp('finished_at'),
});

// 23. Integrations (honest status tracking)
export const integrations = pgTable('integrations', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  category: text('category').notNull(), // ai_model | automation | accounting | social | storage | cache
  endpointUrl: text('endpoint_url').notNull().default(''),
  status: text('status').notNull().default('not_connected'), // not_connected | configured | error
  note: text('note').notNull().default(''),
  lastCheckedAt: timestamp('last_checked_at'),
});

// 24. Shared Knowledge, Objectives, Decisions, Notifications, Audit Logs
export const knowledgeItems = pgTable('knowledge_items', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  scope: text('scope').notNull().default('Company Policies'),
  category: text('category').notNull().default('policy'), // policy | sop | client_guide | technical | sales | finance | faq | brand | research
  departmentIds: jsonb('department_ids').$type<string[]>().notNull().default([]),
  summary: text('summary').notNull(),
  content: text('content').notNull().default(''),
  tags: jsonb('tags').$type<string[]>().notNull().default([]),
  sourceType: text('source_type').notNull().default('manual'), // manual | upload | import | synced_sop | web_note
  sourceRef: text('source_ref').notNull().default(''),
  version: integer('version').notNull().default(1),
  status: text('status').notNull().default('published'), // draft | published | archived
  chunkCount: integer('chunk_count').notNull().default(0),
  embeddingStatus: text('embedding_status').notNull().default('pending'), // pending | indexed_hybrid | indexed_lexical | error
  embeddingModel: text('embedding_model').notNull().default(''),
  lastIndexedAt: timestamp('last_indexed_at'),
  authorId: text('author_id'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 25. Knowledge Chunks & Portable Vector Index (BM25 + Dense Cosine RRF)
export const knowledgeChunks = pgTable('knowledge_chunks', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  documentId: text('document_id')
    .references(() => knowledgeItems.id, { onDelete: 'cascade' })
    .notNull(),
  chunkIndex: integer('chunk_index').notNull(),
  heading: text('heading').notNull().default(''),
  content: text('content').notNull(),
  scope: text('scope').notNull().default('Company Policies'),
  tokenCount: integer('token_count').notNull().default(0),
  contentHash: text('content_hash').notNull(),
  embeddingJson: jsonb('embedding_json').$type<number[] | null>(),
  embeddingModel: text('embedding_model').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 26. Multi-Provider Open-Source AI Registry (Gemini, Ollama, vLLM, LM Studio, LocalAI, OpenRouter, Groq, Together)
export const aiProviders = pgTable('ai_providers', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  providerType: text('provider_type').notNull().default('ollama'), // gemini | ollama | openai_compatible | vllm | lm_studio | localai | groq | together | openrouter
  baseUrl: text('base_url').notNull().default('env:OLLAMA_BASE_URL'),
  chatModel: text('chat_model').notNull().default('llama3.2'),
  embeddingModel: text('embedding_model').notNull().default('nomic-embed-text'),
  apiKeyEnvVar: text('api_key_env_var').notNull().default(''), // server env var name ONLY, never raw secret
  contextWindow: integer('context_window').notNull().default(8192),
  isDefault: boolean('is_default').notNull().default(false),
  status: text('status').notNull().default('not_connected'), // active | configured | not_connected | error
  lastLatencyMs: integer('last_latency_ms'),
  discoveredModels: jsonb('discovered_models').$type<string[]>().notNull().default([]),
  notes: text('notes').notNull().default(''),
  priorityOrder: integer('priority_order').notNull().default(100),
  fallbackEnabled: boolean('fallback_enabled').notNull().default(true),
  rerankEndpoint: text('rerank_endpoint').notNull().default(''),
  rerankModel: text('rerank_model').notNull().default(''),
  supportsVision: boolean('supports_vision').notNull().default(false),
  supportsTools: boolean('supports_tools').notNull().default(true),
  lastCheckedAt: timestamp('last_checked_at'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 27. RAG Query & Grounding Logs
export const ragQueryLogs = pgTable('rag_query_logs', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  query: text('query').notNull(),
  providerId: text('provider_id'),
  providerName: text('provider_name').notNull().default('Gemini'),
  model: text('model').notNull().default(''),
  retrievalMode: text('retrieval_mode').notNull().default('hybrid'), // hybrid | vector | bm25
  chunksRetrieved: integer('chunks_retrieved').notNull().default(0),
  citedDocIds: jsonb('cited_doc_ids').$type<string[]>().notNull().default([]),
  topScore: doublePrecision('top_score'),
  answer: text('answer').notNull().default(''),
  latencyMs: integer('latency_ms').notNull().default(0),
  status: text('status').notNull().default('succeeded'), // succeeded | failed
  errorMessage: text('error_message'),
  feedback: text('feedback'), // helpful | needs_work | null
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 28. Training, Evaluation & Fine-Tuning Dataset Pairs
export const trainingExamples = pgTable('training_examples', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  departmentId: text('department_id').references(() => departments.id, { onDelete: 'set null' }),
  agentId: text('agent_id').references(() => aiAgents.id, { onDelete: 'set null' }),
  sourceDocId: text('source_doc_id').references(() => knowledgeItems.id, { onDelete: 'set null' }),
  question: text('question').notNull(),
  idealAnswer: text('ideal_answer').notNull(),
  contextSnippet: text('context_snippet').notNull().default(''),
  category: text('category').notNull().default('general'),
  difficulty: text('difficulty').notNull().default('medium'), // easy | medium | hard
  tags: jsonb('tags').$type<string[]>().notNull().default([]),
  status: text('status').notNull().default('approved'), // approved | pending_review | rejected
  lastEvalScore: doublePrecision('last_eval_score'),
  lastEvalModel: text('last_eval_model'),
  lastEvalOutput: text('last_eval_output'),
  lastEvalAt: timestamp('last_eval_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const objectives = pgTable('objectives', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  departmentId: text('department_id').references(() => departments.id, { onDelete: 'set null' }),
  directorId: text('director_id'),
  targetDate: text('target_date').notNull().default(''),
  progressPct: integer('progress_pct').notNull().default(0),
  outcome: text('outcome').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const decisions = pgTable('decisions', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  source: text('source').notNull().default('Executive Review'),
  responsibleAgentId: text('responsible_agent_id'),
  approvalStatus: text('approval_status').notNull().default('approved'),
  outcome: text('outcome').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  body: text('body').notNull().default(''),
  category: text('category').notNull().default('info'),
  read: boolean('read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  actorUid: text('actor_uid').notNull(),
  actorName: text('actor_name').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  details: text('details').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 29. Native pgvector Embeddings Table (multi-dimension safe cosine search)
export const knowledgeVectors = pgTable('knowledge_vectors', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  documentId: text('document_id')
    .references(() => knowledgeItems.id, { onDelete: 'cascade' })
    .notNull(),
  chunkId: text('chunk_id')
    .references(() => knowledgeChunks.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  scope: text('scope').notNull().default('Company Policies'),
  dimensions: integer('dimensions').notNull(),
  embeddingModel: text('embedding_model').notNull().default(''),
  embedding: pgVector('embedding'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 30. Model Context Protocol (MCP) Server Registry
export const mcpServers = pgTable('mcp_servers', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  endpointUrl: text('endpoint_url').notNull(),
  authEnvVar: text('auth_env_var').notNull().default(''),
  transport: text('transport').notNull().default('http_jsonrpc'), // http_jsonrpc | streamable_http
  enabled: boolean('enabled').notNull().default(true),
  allowedTools: jsonb('allowed_tools').$type<string[]>().notNull().default([]),
  discoveredTools: jsonb('discovered_tools').$type<Array<{ name: string; description: string; inputSchema?: Record<string, unknown> }>>().notNull().default([]),
  status: text('status').notNull().default('not_connected'),
  lastLatencyMs: integer('last_latency_ms'),
  lastCheckedAt: timestamp('last_checked_at'),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 31. Durable Background Scheduler & Job Queue
export const scheduledJobs = pgTable('scheduled_jobs', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  jobType: text('job_type').notNull().default('workflow_rule_sweep'), // executive_briefing | overdue_invoice_scan | knowledge_sync_sops | workflow_rule_sweep | rag_eval_health | webhook_dispatch
  intervalMinutes: integer('interval_minutes').notNull().default(60),
  enabled: boolean('enabled').notNull().default(true),
  maxRetries: integer('max_retries').notNull().default(3),
  retryCount: integer('retry_count').notNull().default(0),
  status: text('status').notNull().default('idle'), // idle | running | succeeded | failed | dead_letter
  lastRunAt: timestamp('last_run_at'),
  nextRunAt: timestamp('next_run_at'),
  lastSummary: text('last_summary').notNull().default(''),
  lastError: text('last_error'),
  payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const jobRuns = pgTable('job_runs', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  jobId: text('job_id')
    .references(() => scheduledJobs.id, { onDelete: 'cascade' })
    .notNull(),
  status: text('status').notNull(), // succeeded | failed
  attempt: integer('attempt').notNull().default(1),
  latencyMs: integer('latency_ms').notNull().default(0),
  outputSummary: text('output_summary').notNull().default(''),
  errorMessage: text('error_message'),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  finishedAt: timestamp('finished_at'),
});

// 32. Two-Way Outbound & Inbound Webhooks
export const webhookEndpoints = pgTable('webhook_endpoints', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  direction: text('direction').notNull().default('outbound'), // outbound | inbound
  url: text('url').notNull().default(''),
  events: jsonb('events').$type<string[]>().notNull().default([]),
  signingKeyEnvVar: text('signing_key_env_var').notNull().default('WEBHOOK_SIGNING_SECRET'),
  enabled: boolean('enabled').notNull().default(true),
  lastStatus: text('last_status').notNull().default('idle'),
  lastTriggeredAt: timestamp('last_triggered_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const webhookDeliveries = pgTable('webhook_deliveries', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  endpointId: text('endpoint_id')
    .references(() => webhookEndpoints.id, { onDelete: 'cascade' })
    .notNull(),
  eventType: text('event_type').notNull(),
  direction: text('direction').notNull().default('outbound'),
  statusCode: integer('status_code'),
  ok: boolean('ok').notNull().default(false),
  payloadSummary: text('payload_summary').notNull().default(''),
  responseBody: text('response_body').notNull().default(''),
  attempt: integer('attempt').notNull().default(1),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 33. Team RBAC & Enterprise IAM
export const workspaceMembers = pgTable(
  'workspace_members',
  {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  email: text('email').notNull(),
  uid: text('uid'),
  displayName: text('display_name').notNull().default(''),
  role: text('role').notNull().default('viewer'), // owner | admin | cfo | manager | editor | viewer
  departmentIds: jsonb('department_ids').$type<string[]>().notNull().default([]),
  status: text('status').notNull().default('invited'), // invited | active | suspended
  mfaRequired: boolean('mfa_required').notNull().default(false),
  invitedByUid: text('invited_by_uid'),
  inviteTokenHash: text('invite_token_hash'), // SHA-256 of the key in the invitation link, until accepted
  inviteExpiresAt: timestamp('invite_expires_at'),
  lastActiveAt: timestamp('last_active_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('workspace_members_invite').on(t.inviteTokenHash)],
);

// 34. Fine-Tuning, LoRA Adapter & Model Promotion Registry
export const trainingJobs = pgTable('training_jobs', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  baseModel: text('base_model').notNull().default('llama3.2'),
  providerType: text('provider_type').notNull().default('ollama'),
  method: text('method').notNull().default('ollama_modelfile'), // ollama_modelfile | lora | qlora | dpo | prompt_tuning
  datasetCount: integer('dataset_count').notNull().default(0),
  epochs: integer('epochs').notNull().default(3),
  learningRate: doublePrecision('learning_rate').notNull().default(0.0002),
  loraRank: integer('lora_rank').notNull().default(16),
  status: text('status').notNull().default('draft'), // draft | queued | evaluating | promoted | failed | rolled_back
  evalScorePct: doublePrecision('eval_score_pct'),
  baselineScorePct: doublePrecision('baseline_score_pct'),
  adapterRef: text('adapter_ref').notNull().default(''),
  configYaml: text('config_yaml').notNull().default(''),
  notes: text('notes').notNull().default(''),
  promotedAt: timestamp('promoted_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 35. Multimodal Studio Assets (Images, TTS Audio, Transcripts, Vision OCR Extracts)
export const mediaAssets = pgTable('media_assets', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  mediaType: text('media_type').notNull().default('ocr_extract'), // image | audio_tts | music | video | model_3d | transcript | ocr_extract | video_plan
  provider: text('provider').notNull().default('gemini'),
  model: text('model').notNull().default(''),
  prompt: text('prompt').notNull().default(''),
  mimeType: text('mime_type').notNull().default(''),
  contentUrl: text('content_url').notNull().default(''),
  extractedText: text('extracted_text').notNull().default(''),
  structuredJson: jsonb('structured_json').$type<Record<string, unknown> | null>(),
  linkedEntityType: text('linked_entity_type'),
  linkedEntityId: text('linked_entity_id'),
  fileBytes: integer('file_bytes'), // size of the file kept in media_files; empty = no file here
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// The file of a media asset that was made or received here. In its own table, so lists stay light.
export const mediaFiles = pgTable('media_files', {
  assetId: text('asset_id')
    .primaryKey()
    .references(() => mediaAssets.id, { onDelete: 'cascade' }),
  data: bytea('data').notNull(),
});

// 36. Workspace Security Guardrails & AI Policy
export const workspaceGuardrails = pgTable('workspace_guardrails', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  piiRedactionEnabled: boolean('pii_redaction_enabled').notNull().default(true),
  promptFirewallEnabled: boolean('prompt_firewall_enabled').notNull().default(true),
  defaultMonthlyAgentCapUsd: doublePrecision('default_monthly_agent_cap_usd').notNull().default(25),
  logRetentionDays: integer('log_retention_days').notNull().default(90),
  allowExternalWebSearch: boolean('allow_external_web_search').notNull().default(true),
  allowMcpTools: boolean('allow_mcp_tools').notNull().default(true),
  requireApprovalOnMutations: boolean('require_approval_on_mutations').notNull().default(true),
  autoRoutingEnabled: boolean('auto_routing_enabled').notNull().default(true),
  rerankingEnabled: boolean('reranking_enabled').notNull().default(true),
  hydeEnabled: boolean('hyde_enabled').notNull().default(false),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 37. Local Username/Email + Password Accounts (optional alongside Google Sign-In)
export const localAuthAccounts = pgTable('local_auth_accounts', {
  id: text('id').primaryKey(),
  uid: text('uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  email: text('email').notNull().unique(),
  username: text('username').notNull().unique(),
  displayName: text('display_name').notNull().default('Platform Owner'),
  role: text('role').notNull().default('owner'), // owner | admin | manager | viewer
  passwordHash: text('password_hash').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 38. Server-Side Local Auth Sessions (stores SHA-256 hash of opaque Bearer token)
export const localAuthSessions = pgTable('local_auth_sessions', {
  tokenHash: text('token_hash').primaryKey(),
  uid: text('uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

/** Left after someone deletes their account: a fingerprint, no name or address. One row per deleted business. */
export const accountDeletions = pgTable('account_deletions', {
  id: serial('id').primaryKey(),
  uidHash: text('uid_hash').notNull(),
  workspaceId: text('workspace_id'), // the business is gone, so this refers to nothing
  deletedAt: timestamp('deleted_at').defaultNow().notNull(),
}, (t) => [index('account_deletions_uid_idx').on(t.uidHash), index('account_deletions_workspace_idx').on(t.workspaceId)]);

/** Between a customer and the owner of the platform. One conversation per person; it goes with their account. */
export const supportMessages = pgTable('support_messages', {
  id: serial('id').primaryKey(),
  uid: text('uid').references(() => users.uid, { onDelete: 'cascade' }).notNull(),
  workspaceId: text('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }), // what it was about
  fromOwner: boolean('from_owner').notNull().default(false),
  body: text('body').notNull(),
  doneAt: timestamp('done_at'), // from the owner: seen. From the customer: answered, or no answer needed
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [index('support_messages_uid_idx').on(t.uid, t.id), index('support_messages_workspace_idx').on(t.workspaceId)]);

/** The owner's terms and privacy policy. Each change is a new row; the newest one counts, and empty means offline. */
export const legalTexts = pgTable('legal_texts', {
  id: serial('id').primaryKey(),
  kind: text('kind').$type<LegalKind>().notNull(),
  text: text('text').notNull(),
  publishedBy: text('published_by').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [index('legal_texts_kind_idx').on(t.kind, t.id)]);

/** Links from "Forgot password" emails. Only a fingerprint of the key is kept. */
export const passwordResets = pgTable('password_resets', {
  tokenHash: text('token_hash').primaryKey(),
  uid: text('uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [index('password_resets_uid_idx').on(t.uid)]);

// 39. Persistent Agent Episodic & Semantic Memory (Mem0 / Letta pattern)
export const agentMemories = pgTable('agent_memories', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  agentId: text('agent_id')
    .references(() => aiAgents.id, { onDelete: 'cascade' }),
  memoryType: text('memory_type').notNull().default('semantic'), // episodic | semantic | procedural | preference
  topic: text('topic').notNull().default('general'),
  content: text('content').notNull(),
  salienceScore: doublePrecision('salience_score').notNull().default(0.8),
  sourceRunId: text('source_run_id'),
  recallCount: integer('recall_count').notNull().default(0),
  lastRecalledAt: timestamp('last_recalled_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 40. Multi-Agent A2A Swarm & Reflection Trace Runs
export const swarmRuns = pgTable('swarm_runs', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  objective: text('objective').notNull(),
  leadAgentName: text('lead_agent_name').notNull().default('CEO'),
  specialistSteps: jsonb('specialist_steps')
    .$type<Array<{ agentId: string; agentName: string; role: string; subTask: string; output: string; error?: string | null; latencyMs: number }>>()
    .notNull()
    .default([]),
  critiqueNotes: text('critique_notes').notNull().default(''),
  finalSynthesis: text('final_synthesis').notNull().default(''),
  modelUsed: text('model_used').notNull().default(''),
  totalLatencyMs: integer('total_latency_ms').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 41. SaaS Subscription Plans (managed by platform owner)
export const saasPlans = pgTable('saas_plans', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  audienceLabel: text('audience_label').notNull().default('For growing brands'),
  monthlyPriceUsd: doublePrecision('monthly_price_usd').notNull().default(29),
  annualPriceUsd: doublePrecision('annual_price_usd').notNull().default(290),
  maxPostsPerMonth: integer('max_posts_per_month').notNull().default(30),
  maxAiCreditsPerMonth: integer('max_ai_credits_per_month').notNull().default(250),
  maxSocialAccounts: integer('max_social_accounts').notNull().default(3),
  maxTeamSeats: integer('max_team_seats').notNull().default(2),
  maxEmailsPerMonth: integer('max_emails_per_month').notNull().default(1000),
  maxClients: integer('max_clients').notNull().default(0), // client workspaces that share this plan
  features: jsonb('features').$type<string[]>().notNull().default([]),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 42. Workspace SaaS Subscriptions
export const workspaceSubscriptions = pgTable('workspace_subscriptions', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  planId: text('plan_id')
    .references(() => saasPlans.id)
    .notNull(),
  status: text('status').notNull().default('trialing'), // trialing | active | past_due | cancelled
  billingCycle: text('billing_cycle').notNull().default('monthly'), // monthly | annual
  customMonthlyFeeUsd: doublePrecision('custom_monthly_fee_usd'),
  aiCostBudgetUsd: doublePrecision('ai_cost_budget_usd').notNull().default(15),
  currentPeriodStart: timestamp('current_period_start').defaultNow().notNull(),
  currentPeriodEnd: timestamp('current_period_end').notNull(),
  stripeCustomerId: text('stripe_customer_id'),
  stripeSubscriptionId: text('stripe_subscription_id'),
  stripeMonthlyUsd: doublePrecision('stripe_monthly_usd'), // what Stripe charges, per month; null until it reports
  stripeLive: boolean('stripe_live'), // false: Stripe test mode, no real money
  cancelsOn: timestamp('cancels_on'), // set when the customer cancelled but the paid time is not over
  notes: text('notes').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 43. Workspace Monthly Usage & AI Cost Ledger (tracks margin per customer)
export const workspaceUsageMonthly = pgTable(
  'workspace_usage_monthly',
  {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  periodYm: text('period_ym').notNull(), // YYYY-MM
  postsCreated: integer('posts_created').notNull().default(0),
  postsScheduled: integer('posts_scheduled').notNull().default(0),
  aiCreditsUsed: integer('ai_credits_used').notNull().default(0),
  aiCostUsd: doublePrecision('ai_cost_usd').notNull().default(0),
  imagesGenerated: integer('images_generated').notNull().default(0),
  videosGenerated: integer('videos_generated').notNull().default(0),
  leadsCaptured: integer('leads_captured').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('workspace_usage_monthly_unique').on(t.workspaceId, t.periodYm)],
);

// 44. Customer Brand Kit & 3-Minute Guided Onboarding Profile
export const customerBrandKits = pgTable('customer_brand_kits', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  businessName: text('business_name').notNull().default(''),
  websiteUrl: text('website_url').notNull().default(''),
  industry: text('industry').notNull().default(''),
  targetAudience: text('target_audience').notNull().default(''),
  brandVoice: text('brand_voice').notNull().default('Clear, helpful, and conversion-focused'),
  primaryOffer: text('primary_offer').notNull().default(''),
  voiceProfile: jsonb('voice_profile').$type<Partial<VoiceProfile>>().notNull().default({}), // how AI writes for this brand, see utils/brandVoice.ts
  personas: jsonb('personas').$type<Persona[]>().notNull().default([]),
  contentLanguage: text('content_language').notNull().default('en'), // the language AI writes in, see utils/languages.ts
  contentPillars: jsonb('content_pillars').$type<string[]>().notNull().default([]),
  preferredPlatforms: jsonb('preferred_platforms').$type<string[]>().notNull().default(['Instagram', 'LinkedIn', 'TikTok']),
  primaryColor: text('primary_color').notNull().default('#f97316'),
  secondaryColor: text('secondary_color').notNull().default('#0f172a'),
  logoId: text('logo_id').references((): AnyPgColumn => brandAssets.id),
  websiteFacts: jsonb('website_facts').$type<string[]>().notNull().default([]), // prices and offers as the own website shows them today
  weeklyPostGoal: integer('weekly_post_goal').notNull().default(5),
  onboardingCompleted: boolean('onboarding_completed').notNull().default(false),
  guideClosedAt: timestamp('guide_closed_at'), // the guided start was finished or skipped
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 45. Customer Social Marketing Campaign Spend & ROI Tracking
export const customerCampaignMetrics = pgTable('customer_campaign_metrics', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  platform: text('platform').notNull().default('Instagram'),
  campaignName: text('campaign_name').notNull(),
  periodYm: text('period_ym').notNull(),
  adSpendUsd: doublePrecision('ad_spend_usd').notNull().default(0),
  impressions: integer('impressions').notNull().default(0),
  clicks: integer('clicks').notNull().default(0),
  leads: integer('leads').notNull().default(0),
  conversions: integer('conversions').notNull().default(0),
  revenueUsd: doublePrecision('revenue_usd').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 46. Connected social accounts. Kept apart from social_accounts because it holds
// (encrypted) access tokens and must never be included in workspace snapshots.
export const socialConnections = pgTable('social_connections', {
  id: text('id').primaryKey(), // `${workspaceId}:${platform}`, one connection per platform
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  platform: text('platform').notNull(), // linkedin | facebook | instagram | meta_pending (signed in, Page not chosen yet)
  externalId: text('external_id').notNull(), // member, Page or Instagram account
  displayName: text('display_name').notNull().default(''),
  accessTokenEnc: text('access_token_enc').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  pageId: text('page_id'), // Facebook Page behind a facebook or instagram connection
  userRef: text('user_ref'), // the person at Facebook who connected it, as this app knows them
  readsMessages: boolean('reads_messages').notNull().default(false), // comments and messages arrive in the inbox
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [index('social_connections_account').on(t.platform, t.externalId)]);

// ---------------------------------------------------------------------------
// Business intelligence layer: shared by every customer growth module.
// ---------------------------------------------------------------------------

// 47. A measurable monthly objective. `metric` is a key of GOAL_METRICS.
export const businessGoals = pgTable(
  'business_goals',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    metric: text('metric').notNull(), // revenue | new_customers | new_leads | posts_published
    periodYm: text('period_ym').notNull(),
    targetValue: doublePrecision('target_value').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('business_goals_unique').on(t.workspaceId, t.metric, t.periodYm)],
);

// 48. Money actually received or refunded. The only source of "actual revenue".
export const businessTransactions = pgTable(
  'business_transactions',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    clientId: text('client_id').references(() => clients.id, { onDelete: 'set null' }),
    kind: text('kind').notNull().default('sale'), // sale | refund
    amountUsd: doublePrecision('amount_usd').notNull(), // always positive
    occurredOn: text('occurred_on').notNull(), // YYYY-MM-DD
    description: text('description').notNull().default(''),
    source: text('source').notNull().default('manual'), // manual | won_lead | shop
    sourceRef: text('source_ref'), // id in the source, so one event is never counted twice
    voidedAt: timestamp('voided_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('business_transactions_period').on(t.workspaceId, t.occurredOn),
    uniqueIndex('business_transactions_source').on(t.workspaceId, t.source, t.sourceRef).where(sql`voided_at IS NULL`),
  ],
);

// 49. Append-only business events with the time they happened.
export const activityEvents = pgTable(
  'activity_events',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(), // lead.created | lead.stage_changed | post.published | email.subscribed | ...
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    properties: jsonb('properties').$type<Record<string, string | number>>().notNull().default({}),
    occurredAt: timestamp('occurred_at').defaultNow().notNull(),
  },
  (t) => [index('activity_events_lookup').on(t.workspaceId, t.type, t.occurredAt)],
);

// 50. A decision a customer took from a module, tied to the goal metric it should move.
export const businessActions = pgTable(
  'business_actions',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    sourceModule: text('source_module').notNull(),
    findingKey: text('finding_key').notNull(),
    goalMetric: text('goal_metric').notNull(),
    clientId: text('client_id').references(() => clients.id, { onDelete: 'set null' }), // whose later results to show
    periodYm: text('period_ym').notNull(),
    title: text('title').notNull(),
    detail: text('detail').notNull().default(''),
    status: text('status').notNull().default('open'), // open | done | dismissed
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('business_actions_unique').on(t.workspaceId, t.periodYm, t.findingKey)],
);

// 51. Saved monthly business review: the facts as they stood when it was written.
export const businessReviews = pgTable(
  'business_reviews',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    periodYm: text('period_ym').notNull(),
    isFinal: boolean('is_final').notNull().default(false), // false while the month is still running
    snapshot: jsonb('snapshot').notNull(),
    summary: text('summary').notNull(),
    summarySource: text('summary_source').notNull(), // ai | rules
    generatedAt: timestamp('generated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('business_reviews_unique').on(t.workspaceId, t.periodYm)],
);

// 52. One saved health check per workspace and day, so changes can be shown over time.
export const healthSnapshots = pgTable(
  'health_snapshots',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    day: text('day').notNull(), // YYYY-MM-DD, UTC
    checks: jsonb('checks').$type<Array<{ key: string; status: 'good' | 'watch' | 'problem' | 'unknown' }>>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('health_snapshots_unique').on(t.workspaceId, t.day)],
);

// 53. Limits a customer chose for the health checks. No row means the defaults.
export const healthLimits = pgTable('health_limits', {
  workspaceId: text('workspace_id')
    .primaryKey()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  leadWaitDays: integer('lead_wait_days').notNull(),
  postGapDays: integer('post_gap_days').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 54. Team discussion on a post.
export const postComments = pgTable(
  'post_comments',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    postId: text('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    authorUid: text('author_uid').notNull(),
    authorName: text('author_name').notNull(),
    body: text('body').notNull(),
    clientVisible: boolean('client_visible').notNull().default(false), // otherwise only the team sees it
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('post_comments_post').on(t.postId, t.createdAt)],
);

// 55. Landing pages. `draft` is being edited; `live` is what visitors see, or null when offline.
export const landingPages = pgTable(
  'landing_pages',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    slug: text('slug').notNull(), // public address: /p/<slug>
    name: text('name').notNull(),
    draft: jsonb('draft').$type<PageContent>().notNull(),
    live: jsonb('live').$type<PageContent>(),
    version: integer('version').notNull().default(1), // goes up with every save
    liveVersion: integer('live_version'),
    publishedAt: timestamp('published_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('landing_pages_slug').on(t.slug), index('landing_pages_workspace').on(t.workspaceId)],
);

// 56. One row per page view. Holds no IP address, cookie or device id. It is tied to a person only
// when they send the form themselves.
export const webVisits = pgTable(
  'web_visits',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    kind: text('kind').notNull(), // page (landing page view) | form (sent the general lead form; its views are not counted)
    pageId: text('page_id').references(() => landingPages.id, { onDelete: 'set null' }),
    postId: text('post_id').references(() => posts.id, { onDelete: 'set null' }),
    clientId: text('client_id').references(() => clients.id, { onDelete: 'set null' }),
    channel: text('channel').notNull(),
    medium: text('medium').notNull().default(''),
    campaign: text('campaign').notNull().default(''),
    submittedAt: timestamp('submitted_at'),
    /** Set while a test was running: which version of the page was shown (a | b). */
    experimentId: text('experiment_id').references((): AnyPgColumn => pageExperiments.id, { onDelete: 'set null' }),
    pageVersion: text('page_version').$type<Version>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('web_visits_experiment').on(t.experimentId, t.pageVersion, t.createdAt), index('web_visits_period').on(t.workspaceId, t.createdAt), index('web_visits_client').on(t.clientId)],
);

// 57. Who agreed to marketing emails, per address. The row stays after someone opts out, so they
// are never emailed again by accident.
export const contactConsents = pgTable(
  'contact_consents',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    email: text('email').notNull(), // lower case
    status: text('status').notNull(), // pending | subscribed | unsubscribed | bounced | complained
    source: text('source').notNull(), // form | entered
    evidence: text('evidence').notNull(), // the exact text they agreed to, or how the customer got the consent
    confirmToken: text('confirm_token'), // in the confirmation link
    consentedAt: timestamp('consented_at'),
    endedAt: timestamp('ended_at'), // last opt-out; from then on only they themselves can opt in again
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('contact_consents_unique').on(t.workspaceId, t.email), uniqueIndex('contact_consents_token').on(t.confirmToken)],
);

// 58. What every marketing email must show about its sender.
export const emailSettings = pgTable('email_settings', {
  workspaceId: text('workspace_id')
    .primaryKey()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  senderName: text('sender_name').notNull(),
  replyTo: text('reply_to').notNull(),
  postalAddress: text('postal_address').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 59. Email campaigns. Only drafts can be edited, so what was approved is what is sent.
export const emailCampaigns = pgTable(
  'email_campaigns',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    linkKey: text('link_key').notNull(), // utm_campaign in its links
    audience: text('audience').notNull(), // all | open | customers | quiet
    content: jsonb('content').$type<EmailContent>().notNull(),
    version: integer('version').notNull().default(1),
    status: text('status').notNull().default('draft'), // draft | scheduled | sending | sent | stopped
    testMode: boolean('test_mode').notNull().default(false), // handled by the stand-in: nothing was sent
    stopReason: text('stop_reason'),
    sendAt: timestamp('send_at'),
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('email_campaigns_link').on(t.workspaceId, t.linkKey), index('email_campaigns_due').on(t.status, t.sendAt)],
);

// 60. One row per email to one person: the send queue and the delivery record.
export const emailMessages = pgTable(
  'email_messages',
  {
    id: text('id').primaryKey(), // unguessable: it is the key in the unsubscribe link
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    kind: text('kind').notNull(), // campaign | confirm | alert | alert_confirm
    eventIds: jsonb('event_ids').$type<string[]>(), // alerts only: the activity events it tells about
    campaignId: text('campaign_id').references(() => emailCampaigns.id, { onDelete: 'cascade' }),
    clientId: text('client_id').references(() => clients.id, { onDelete: 'set null' }),
    email: text('email').notNull(),
    name: text('name').notNull().default(''),
    status: text('status').notNull().default('queued'), // queued | sending | sent | delivered | bounced | complained | failed | skipped | test
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at').defaultNow().notNull(), // while sending: when it was picked up
    providerId: text('provider_id'),
    error: text('error'),
    sentAt: timestamp('sent_at'),
    unsubscribedAt: timestamp('unsubscribed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('email_messages_once').on(t.campaignId, t.email),
    uniqueIndex('email_messages_provider').on(t.providerId),
    index('email_messages_queue').on(t.status, t.nextAttemptAt),
    index('email_messages_workspace').on(t.workspaceId, t.createdAt),
    index('email_messages_address').on(t.email, t.kind),
  ],
);

// 61. A customer's points program. Rewards are copied into the ledger when given, so later changes never alter the past.
export const loyaltyPrograms = pgTable('loyalty_programs', {
  workspaceId: text('workspace_id')
    .primaryKey()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(true),
  pointsPerUsd: doublePrecision('points_per_usd').notNull(),
  startedOn: text('started_on').notNull(), // YYYY-MM-DD; earlier sales earn nothing
  rewards: jsonb('rewards').$type<Reward[]>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 62. Append-only points ledger. A balance is the sum of its lines.
export const loyaltyEntries = pgTable(
  'loyalty_entries',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    clientId: text('client_id')
      .references(() => clients.id, { onDelete: 'cascade' })
      .notNull(),
    kind: text('kind').notNull(), // earn | refund | void | redeem | adjust
    points: bigint('points', { mode: 'number' }).notNull(), // signed
    transactionId: text('transaction_id').references(() => businessTransactions.id, { onDelete: 'cascade' }),
    label: text('label').notNull().default(''), // name of the reward, or the reason for a correction
    costUsd: doublePrecision('cost_usd'), // of a reward, as the customer estimated it
    requestId: text('request_id'), // one per click, so a double click counts once
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('loyalty_entries_client').on(t.workspaceId, t.clientId),
    uniqueIndex('loyalty_entries_transaction').on(t.transactionId, t.kind),
    uniqueIndex('loyalty_entries_request').on(t.workspaceId, t.requestId),
  ],
);

// 63. Private link where someone sees their own points.
export const loyaltyCards = pgTable('loyalty_cards', {
  clientId: text('client_id')
    .primaryKey()
    .references(() => clients.id, { onDelete: 'cascade' }),
  workspaceId: text('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 64. Where people can also leave a public review, for example Google.
export const reviewSettings = pgTable('review_settings', {
  workspaceId: text('workspace_id')
    .primaryKey()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  links: jsonb('links').$type<ReviewLink[]>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 65. One private review link per customer. askedAt stays empty until the link was copied or really emailed.
export const reviewRequests = pgTable(
  'review_requests',
  {
    clientId: text('client_id')
      .primaryKey()
      .references(() => clients.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    token: text('token').notNull().unique(),
    askedAt: timestamp('asked_at'),
    askedVia: text('asked_via'), // link | email
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('review_requests_workspace').on(t.workspaceId)],
);

// 66. Reviews: sent through the private link (form), or entered by hand from another site.
export const customerReviews = pgTable(
  'customer_reviews',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    // Only set for the form. Unique, so one person counts once.
    clientId: text('client_id')
      .unique()
      .references(() => clients.id, { onDelete: 'cascade' }),
    source: text('source').notNull(), // form | google | facebook | other
    rating: integer('rating').notNull(),
    body: text('body').notNull().default(''),
    authorName: text('author_name').notNull().default(''),
    reviewedOn: text('reviewed_on').notNull(), // YYYY-MM-DD
    mayPublish: boolean('may_publish').notNull().default(false),
    showOnPages: boolean('show_on_pages').notNull().default(false),
    reply: text('reply').notNull().default(''),
    answeredAt: timestamp('answered_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('customer_reviews_workspace').on(t.workspaceId, t.reviewedOn)],
);

// 67. Order files a customer imported. People this import added or moved to Won are kept, so it can be undone.
export const shopImports = pgTable(
  'shop_imports',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    shop: text('shop').notNull(),
    fileName: text('file_name').notNull().default(''),
    ordersAdded: integer('orders_added').notNull().default(0),
    ordersKnown: integer('orders_known').notNull().default(0),
    salesLinked: integer('sales_linked').notNull().default(0),
    refundsAdded: integer('refunds_added').notNull().default(0),
    people: jsonb('people').$type<Array<{ id: string; from: string | null }>>().notNull().default([]), // from = null: added by this import
    createdAt: timestamp('created_at').defaultNow().notNull(),
    undoneAt: timestamp('undone_at'),
  },
  (t) => [index('shop_imports_workspace').on(t.workspaceId, t.createdAt)],
);

// 68. Orders of an online shop. The money is in business_transactions; this adds the number and the products.
export const shopOrders = pgTable(
  'shop_orders',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    importId: text('import_id')
      .references(() => shopImports.id, { onDelete: 'cascade' })
      .notNull(),
    shop: text('shop').notNull(),
    number: text('number').notNull(),
    orderedOn: text('ordered_on').notNull(), // YYYY-MM-DD
    totalUsd: doublePrecision('total_usd').notNull(),
    refundedUsd: doublePrecision('refunded_usd').notNull().default(0),
    items: jsonb('items').$type<OrderItem[]>().notNull(),
    clientId: text('client_id').references(() => clients.id, { onDelete: 'set null' }),
    transactionId: text('transaction_id')
      .references(() => businessTransactions.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('shop_orders_number').on(t.workspaceId, t.shop, t.number),
    index('shop_orders_day').on(t.workspaceId, t.orderedOn),
    index('shop_orders_import').on(t.importId),
    index('shop_orders_client').on(t.clientId),
    index('shop_orders_transaction').on(t.transactionId),
  ],
);

// 69. What was found on a customer's own website. Only the newest checks are kept.
export const siteChecks = pgTable(
  'site_checks',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    url: text('url').notNull(), // as typed in, for the next check
    result: jsonb('result').$type<SiteCheck>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('site_checks_workspace').on(t.workspaceId, t.createdAt)],
);

// 70. Businesses a customer wants to keep an eye on.
export const competitors = pgTable(
  'competitors',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    comparison: jsonb('comparison').$type<{ text: string; source: 'ai' | 'rules'; on: string }>(), // the last comparison with the own offer
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('competitors_workspace').on(t.workspaceId)],
);

// 71. Their public pages. nextCheckAt drives the weekly visit.
export const competitorPages = pgTable(
  'competitor_pages',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    competitorId: text('competitor_id')
      .references(() => competitors.id, { onDelete: 'cascade' })
      .notNull(),
    url: text('url').notNull(),
    ideas: jsonb('ideas').$type<string[]>().notNull().default([]), // other pages of the website that may show prices
    checkedAt: timestamp('checked_at').notNull(), // last time we could read it
    nextCheckAt: timestamp('next_check_at').notNull(),
    lastError: text('last_error').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('competitor_pages_url').on(t.competitorId, t.url), index('competitor_pages_due').on(t.nextCheckAt), index('competitor_pages_workspace').on(t.workspaceId)],
);

// 72. The text of a page: the first time, and then only when it changed.
export const competitorSnapshots = pgTable(
  'competitor_snapshots',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    pageId: text('page_id')
      .references(() => competitorPages.id, { onDelete: 'cascade' })
      .notNull(),
    text: jsonb('text').$type<PageText>().notNull(),
    changes: jsonb('changes').$type<PageChanges>(), // empty for the first one
    sinceAt: timestamp('since_at'), // the visit before: the change happened between then and createdAt
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('competitor_snapshots_page').on(t.pageId, t.createdAt), index('competitor_snapshots_workspace').on(t.workspaceId, t.createdAt)],
);

// 73. Pictures of a brand: uploaded, or made in the studio. A file never changes; a new version is a new row.
// After deleting, an empty row stays, so the record of published posts remains correct.
export const brandAssets = pgTable(
  'brand_assets',
  {
    id: text('id').primaryKey(), // long and random, because it is also the public address
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    alt: text('alt').notNull().default(''), // what it shows, for people who cannot see it
    type: text('type').notNull(), // image/jpeg | image/png
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    bytes: integer('bytes').notNull(),
    hash: text('hash').notNull(), // sha-256, so the same file is kept once
    data: bytea('data'),
    smallType: text('small_type').notNull(),
    small: bytea('small'), // for lists
    design: jsonb('design').$type<PictureDesign>(), // set when made in the studio, to open it again
    aiModel: text('ai_model'), // set when a picture model made it; empty text = the server did not say which
    deletedAt: timestamp('deleted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('brand_assets_workspace').on(t.workspaceId, t.createdAt)],
);

// 74. Tests of a landing page: version A (as online) and version B, shown to visitors at the same time.
export const pageExperiments = pgTable(
  'page_experiments',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    pageId: text('page_id')
      .references(() => landingPages.id, { onDelete: 'cascade' })
      .notNull(),
    idea: text('idea').notNull().default(''), // why version B could work better, in the customer's words
    status: text('status').$type<'draft' | 'running' | 'finished' | 'stopped'>().notNull().default('draft'),
    version: integer('version').notNull().default(1), // goes up with every save
    baseVersion: integer('base_version').notNull(), // published version of the page that is version A
    control: jsonb('control').$type<PageContent>().notNull(),
    variant: jsonb('variant').$type<PageContent>().notNull(),
    lift: integer('lift').notNull().default(50), // smallest improvement to find, in percent
    baseRate: doublePrecision('base_rate'), // fixed at the start, like visits_needed
    visitsNeeded: integer('visits_needed'), // per version
    startedAt: timestamp('started_at'),
    endedAt: timestamp('ended_at'),
    result: jsonb('result').$type<TestResult>(),
    appliedAt: timestamp('applied_at'), // version B became the page
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('page_experiments_workspace').on(t.workspaceId, t.createdAt), uniqueIndex('page_experiments_one_open').on(t.pageId).where(sql`status in ('draft', 'running')`)],
);

// 75. Forecasts as they were made, one set per month. Never changed, so they can be judged later.
export const forecastSnapshots = pgTable(
  'forecast_snapshots',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    madeIn: text('made_in').notNull(), // YYYY-MM
    metric: text('metric').$type<ForecastMetric>().notNull(),
    targetYm: text('target_ym').notNull(), // always after made_in
    low: doublePrecision('low').notNull(),
    likely: doublePrecision('likely').notNull(),
    high: doublePrecision('high').notNull(),
    method: text('method').$type<Method>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('forecast_snapshots_unique').on(t.workspaceId, t.madeIn, t.metric, t.targetYm)],
);

// 76. Saved what-if calculations. Everything they were based on is kept with them, so they stay readable.
export const whatIfPlans = pgTable(
  'what_if_plans',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    changes: jsonb('changes').$type<Changes>().notNull(),
    typed: jsonb('typed').$type<Typed>().notNull(), // numbers the customer assumed
    base: jsonb('base').$type<Base>().notNull(), // numbers from the records
    result: jsonb('result').$type<WhatIfResult>().notNull(),
    startedIn: text('started_in'), // YYYY-MM
    measuredBefore: jsonb('measured_before').$type<Measured>(), // real monthly averages when it started
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('what_if_plans_workspace').on(t.workspaceId, t.createdAt)],
);

// 77. Who gets an email when someone fills in a form. The address has to be confirmed, because accounts do not prove it.
export const leadAlerts = pgTable(
  'lead_alerts',
  {
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    uid: text('uid')
      .references(() => users.uid, { onDelete: 'cascade' })
      .notNull(),
    email: text('email').notNull(),
    token: text('token').notNull(), // the key in the confirm and stop links; a new address gets a new one
    enabled: boolean('enabled').notNull().default(true),
    confirmedAt: timestamp('confirmed_at'),
    stopReason: text('stop_reason'), // self | link | bounced | complained | access
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.uid] }), uniqueIndex('lead_alerts_token').on(t.token)],
);

// 90. Pictures and videos that customers ask AI to make. Any server may do the next step of a job.
export const mediaJobs = pgTable(
  'media_jobs',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    kind: text('kind').notNull(), // picture | edit | cutout | video | reel | upload
    prompt: text('prompt').notNull(), // as the customer wrote it
    style: text('style').notNull(),
    shape: text('shape').notNull(), // square | portrait | landscape
    seconds: integer('seconds'), // videos only
    startPictureId: text('start_picture_id'), // the picture of the library that is changed, or that a video starts from
    plan: jsonb('plan').$type<ReelPlan>(), // reels only: the scenes
    poster: text('poster'), // a small still of a video, as a data: address
    status: text('status').notNull().default('queued'), // queued | running | done | failed
    credits: integer('credits').notNull(), // charged only when it is done
    attempts: integer('attempts').notNull().default(0),
    nextAt: timestamp('next_at', { withTimezone: true }).defaultNow().notNull(), // when a server may take the next step
    remoteId: text('remote_id'), // the number of a video at the model server
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    resultId: text('result_id'), // brand_assets or media_assets
    error: text('error'), // for the customer
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('media_jobs_workspace').on(t.workspaceId, t.createdAt), index('media_jobs_next').on(t.status, t.nextAt)],
);

// 91. For several servers on one database: who is doing something that only one may do at a time.
export const sharedLeases = pgTable('shared_leases', {
  name: text('name').primaryKey(),
  holder: text('holder').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

// 92. Requests per minute, counted for all servers together. Keys are fingerprints, rows live for minutes.
export const rateCounters = pgTable(
  'rate_counters',
  {
    key: text('key').notNull(),
    period: bigint('period', { mode: 'number' }).notNull(),
    hits: integer('hits').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.key, t.period] }), index('rate_counters_expires').on(t.expiresAt)],
);

// Agencies: the brand their clients see instead of ours, and their own web address.
export const agencyBrands = pgTable(
  'agency_brands',
  {
    workspaceId: text('workspace_id')
      .primaryKey()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull().default(''),
    logoId: text('logo_id'),
    color: text('color').notNull().default('#1c4b80'),
    domain: text('domain'),
    domainToken: text('domain_token'), // what the DNS record has to say
    domainVerifiedAt: timestamp('domain_verified_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('agency_brands_domain').on(t.domain).where(sql`${t.domainVerifiedAt} is not null`)],
);

// Personal links with which someone outside reviews posts without an account.
export const reviewLinks = pgTable(
  'review_links',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    tokenHash: text('token_hash').notNull(), // SHA-256: the link itself is shown once
    canApprove: boolean('can_approve').notNull().default(true),
    aiChanges: boolean('ai_changes').notNull().default(false), // may let AI change posts, on the credits of the business
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastOpenedAt: timestamp('last_opened_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('review_links_token').on(t.tokenHash), index('review_links_workspace').on(t.workspaceId)],
);

// New clients of an agency, before their workspace exists: waiting (for the client's form), received, ready (read, to be checked).
export const clientIntakes = pgTable(
  'client_intakes',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    websiteUrl: text('website_url').notNull().default(''),
    status: text('status').notNull().default('received'),
    tokenHash: text('token_hash'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    answers: jsonb('answers').$type<IntakeAnswers>(),
    proposal: jsonb('proposal').$type<BrandProposal>(),
    note: text('note').notNull().default(''),
    autoStart: text('auto_start').notNull().default(''), // empty: a person checks first | team | client: who sees the month of posts that is made at once
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('client_intakes_token').on(t.tokenHash), index('client_intakes_workspace').on(t.workspaceId)],
);

// What AI does by itself for a business. Everything is off until someone turns it on.
export const autopilotSettings = pgTable(
  'autopilot_settings',
  {
    workspaceId: text('workspace_id')
      .primaryKey()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    timeZone: text('time_zone').notNull().default('UTC'),
    keywords: jsonb('keywords').$type<string[]>().notNull().default([]),
    feeds: jsonb('feeds').$type<string[]>().notNull().default([]),
    platforms: jsonb('platforms').$type<string[]>().notNull().default([]),
    dailyIdeas: integer('daily_ideas').notNull().default(0), // 0: no daily run
    toCalendar: boolean('to_calendar').notNull().default(false),
    nextRunAt: timestamp('next_run_at', { withTimezone: true }),
    lastRunAt: timestamp('last_run_at', { withTimezone: true }),
    lastNote: text('last_note').notNull().default(''),
    autoCheck: boolean('auto_check').notNull().default(false),
    passMark: integer('pass_mark').notNull().default(70),
    rules: jsonb('rules').$type<string[]>().notNull().default([]),
    requiredText: text('required_text').notNull().default(''),
    autoRecycle: boolean('auto_recycle').notNull().default(false),
    nextRecycleAt: timestamp('next_recycle_at', { withTimezone: true }),
    autoLearn: boolean('auto_learn').notNull().default(false),
    nextLearnAt: timestamp('next_learn_at', { withTimezone: true }),
    learnNote: text('learn_note').notNull().default(''),
    autoReply: boolean('auto_reply').notNull().default(false),
    autoReplyNote: text('auto_reply_note').notNull().default(''),
    inboxTokenHash: text('inbox_token_hash'), // SHA-256: the address itself is shown once
    replyUrl: text('reply_url').notNull().default(''),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('autopilot_settings_inbox').on(t.inboxTokenHash), index('autopilot_settings_next').on(t.nextRunAt)],
);

// Pages of the business itself, read every day, so that AI knows today's prices. Each business only its own.
export const brandPages = pgTable(
  'brand_pages',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    url: text('url').notNull(),
    text: jsonb('text').$type<PageText>().notNull(),
    ideas: jsonb('ideas').$type<string[]>().notNull().default([]),
    lastError: text('last_error').notNull().default(''),
    checkedAt: timestamp('checked_at', { withTimezone: true }).defaultNow().notNull(),
    nextCheckAt: timestamp('next_check_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('brand_pages_url').on(t.workspaceId, t.url), index('brand_pages_due').on(t.nextCheckAt)],
);
export const brandUpdates = pgTable(
  'brand_updates',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    url: text('url').notNull(),
    changes: jsonb('changes').$type<PageChanges>().notNull(),
    offerBefore: text('offer_before'), // set when a price in the main offer was changed too
    offerAfter: text('offer_after'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('brand_updates_workspace').on(t.workspaceId, t.createdAt)],
);

// What AI changed in a post that already existed, to be able to take it back.
export const postVersions = pgTable(
  'post_versions',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    postId: text('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    reason: text('reason').notNull(), // learning | client
    byUid: text('by_uid').notNull().default(''),
    note: text('note').notNull().default(''),
    before: jsonb('before').$type<PostContent>().notNull(),
    after: jsonb('after').$type<PostContent>().notNull(),
    undoneAt: timestamp('undone_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('post_versions_post').on(t.postId, t.createdAt), index('post_versions_workspace').on(t.workspaceId, t.createdAt)],
);

// From a form or a web address to a month of posts. Kept to show how long it took.
export const calendarStarts = pgTable(
  'calendar_starts',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(), // who started it
    clientId: text('client_id').references(() => workspaces.id, { onDelete: 'cascade' }), // whose calendar it is
    intakeId: text('intake_id'),
    name: text('name').notNull(),
    tokenHash: text('token_hash'), // the link of the form becomes the link to the review page
    toClient: boolean('to_client').notNull().default(false),
    status: text('status').notNull().default('working'), // working | ready | failed
    note: text('note').notNull().default(''),
    saved: integer('saved').notNull().default(0),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [index('calendar_starts_workspace').on(t.workspaceId, t.startedAt), index('calendar_starts_token').on(t.tokenHash)],
);

// News and changes at competitors, found for the daily ideas.
export const trendItems = pgTable(
  'trend_items',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    source: text('source').notNull(), // news | feed | competitor
    title: text('title').notNull(),
    url: text('url').notNull(),
    publisher: text('publisher').notNull().default(''),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('trend_items_once').on(t.workspaceId, t.url, t.title)],
);

export const postIdeas = pgTable(
  'post_ideas',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    why: text('why').notNull().default(''),
    platform: text('platform').notNull(),
    caption: text('caption').notNull().default(''),
    hashtags: text('hashtags').notNull().default(''),
    quality: jsonb('quality').$type<PostQuality>(),
    sources: jsonb('sources').$type<IdeaSource[]>().notNull().default([]), // empty: from the customer's own topics
    status: text('status').notNull().default('new'), // new | used | dismissed
    postId: text('post_id').references(() => posts.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('post_ideas_workspace').on(t.workspaceId, t.status, t.createdAt)],
);

// Everything made from one idea or one link: texts per network, slides, a video plan and a picture description.
export const contentPacks = pgTable(
  'content_packs',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    prompt: text('prompt').notNull().default(''),
    sourceUrl: text('source_url').notNull().default(''),
    sourceTitle: text('source_title').notNull().default(''),
    language: text('language').notNull(),
    platforms: jsonb('platforms').$type<string[]>().notNull(),
    status: text('status').notNull().default('working'), // working | ready | failed
    error: text('error').notNull().default(''),
    result: jsonb('result').$type<ContentPack>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('content_packs_workspace').on(t.workspaceId, t.createdAt)],
);

// Messages from people: website forms, pasted comments, and tools connected through a secret address.
export const inboxMessages = pgTable(
  'inbox_messages',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    clientId: text('client_id').references(() => clients.id, { onDelete: 'cascade' }), // goes when the person's data is deleted
    source: text('source').notNull(), // form | pasted | tool | network
    channel: text('channel').notNull(),
    externalId: text('external_id'),
    author: text('author').notNull().default(''),
    contact: text('contact').notNull().default(''),
    link: text('link').notNull().default(''),
    networkKind: text('network_kind').$type<'comment' | 'message'>(), // only for source network
    personRef: text('person_ref').notNull().default(''), // who wrote it, as Meta knows them for this Page
    postRef: text('post_ref').notNull().default(''), // the post under which the comment stands
    body: text('body').notNull(),
    intent: text('intent').$type<Intent>(), // empty: not sorted yet
    urgent: boolean('urgent').notNull().default(false),
    reason: text('reason').notNull().default(''),
    sortedBy: text('sorted_by'), // ai | rules | person
    reply: text('reply').notNull().default(''),
    replyBy: text('reply_by'), // ai | template | person
    status: text('status').notNull().default('open'), // open | sending | answered | closed
    sentVia: text('sent_via'), // email | tool | network | person
    emailId: text('email_id'), // the row in email_messages
    error: text('error').notNull().default(''),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    autoReplied: boolean('auto_replied').notNull().default(false),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('inbox_messages_once').on(t.workspaceId, t.externalId), index('inbox_messages_workspace').on(t.workspaceId, t.status, t.createdAt), index('inbox_messages_email').on(t.emailId)],
);
