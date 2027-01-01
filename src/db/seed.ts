import { eq } from 'drizzle-orm';
import crypto from 'node:crypto';
import { db } from './index.ts';
import {
  accounts,
  aiAgents,
  aiProviders,
  announcements,
  approvals,
  auditLogs,
  brands,
  budgets,
  campaigns,
  clients,
  contentAssets,
  contracts,
  decisions,
  departments,
  humanStaff,
  integrations,
  invoices,
  journalEntries,
  knowledgeChunks,
  knowledgeItems,
  meetings,
  messages,
  notifications,
  objectives,
  opportunities,
  positions,
  posts,
  procurements,
  projects,
  proposals,
  seoItems,
  socialAccounts,
  sops,
  tasks,
  tickets,
  trainingExamples,
  workflows,
  workspaces,
} from './schema.ts';
import { isPlatformStaffRole } from '../config/features.ts';
import { chunkDocumentText } from '../utils/ragEngine.ts';

export const seedId = id;
function id(prefix: string, wsId: string, key: string) {
  const short = crypto.createHash('sha1').update(`${wsId}:${key}`).digest('hex').slice(0, 10);
  return `${prefix}-${short}`;
}

export const CANONICAL_DEPARTMENTS = [
  { key: 'exec', name: 'Executive Management', shortName: 'Executive', color: 'orange', icon: 'shield', mission: 'Set company direction, oversee department OKRs, and escalate major decisions to the human owner.', target: '100% strategic objective alignment', budget: 4000, seats: 2 },
  { key: 'strategy', name: 'Business Strategy', shortName: 'Strategy', color: 'purple', icon: 'compass', mission: 'Model market opportunities, competitive positioning, and multi-quarter expansion roadmaps.', target: '4 quarterly opportunity briefs', budget: 2500, seats: 2 },
  { key: 'marketing', name: 'Marketing', shortName: 'Marketing', color: 'orange', icon: 'megaphone', mission: 'Plan integrated acquisition strategies, SEO initiatives, and demand-generation funnels.', target: '120 qualified leads / quarter', budget: 6000, seats: 3 },
  { key: 'social', name: 'Social Media', shortName: 'Social', color: 'magenta', icon: 'share', mission: 'Prepare social calendars, channel-native copy, and community response drafts across networks.', target: '30 prepared posts / month', budget: 3500, seats: 2 },
  { key: 'content', name: 'Content Production', shortName: 'Content', color: 'blue', icon: 'file-text', mission: 'Author structured articles, scripts, newsletters, and documentation under brand guidelines.', target: '20 approved content assets / month', budget: 3200, seats: 3 },
  { key: 'creative', name: 'Creative Studio', shortName: 'Creative', color: 'purple', icon: 'palette', mission: 'Manage visual direction, campaign briefs, brand systems, and creative QA checklists.', target: '100% brand-guideline compliance', budget: 3800, seats: 2 },
  { key: 'sales', name: 'Sales', shortName: 'Sales', color: 'green', icon: 'trending-up', mission: 'Qualify inbound leads, prepare client proposals, manage CRM pipeline, and draft renewals.', target: '$18,000 pipeline progression / mo', budget: 4500, seats: 2 },
  { key: 'support', name: 'Customer Success', shortName: 'CS & Support', color: 'cyan', icon: 'headphones', mission: 'Resolve client tickets swiftly, track account health, and maintain self-service knowledge bases.', target: '< 4h median first-response draft', budget: 3000, seats: 2 },
  { key: 'growth', name: 'Advertising and Growth', shortName: 'Ads & Growth', color: 'amber', icon: 'zap', mission: 'Structure paid experiments, optimize conversion funnels, and submit spend requests for approval.', target: '3 tested acquisition hypotheses / mo', budget: 5000, seats: 2 },
  { key: 'finance', name: 'Finance and Accounting', shortName: 'Finance', color: 'green', icon: 'wallet', mission: 'Maintain balanced double-entry journals, AR/AP invoices, budgets, and monthly close statements.', target: '100% reconciled trial balance', budget: 3000, seats: 2 },
  { key: 'hr', name: 'Human Resources', shortName: 'HR', color: 'blue', icon: 'users', mission: 'Coordinate human personnel records, onboarding policies, training programs, and role clarity.', target: '100% active admin onboarding', budget: 2000, seats: 1 },
  { key: 'legal', name: 'Legal and Compliance', shortName: 'Legal', color: 'amber', icon: 'scale', mission: 'Review contracts, privacy obligations, workspace isolation rules, and approval audit readiness.', target: 'Zero unapproved contract releases', budget: 2500, seats: 1 },
  { key: 'operations', name: 'Operations', shortName: 'Operations', color: 'cyan', icon: 'workflow', mission: 'Deliver client projects on schedule, enforce SOPs, manage vendor procurements, and control quality.', target: '95% on-time project milestones', budget: 4200, seats: 3 },
  { key: 'research', name: 'Research and Intelligence', shortName: 'Research', color: 'purple', icon: 'search', mission: 'Synthesize market intelligence, benchmark competitors, and validate assumptions with citations.', target: '8 verified intelligence briefs / mo', budget: 2200, seats: 2 },
  { key: 'tech', name: 'Technology and IT', shortName: 'Tech & IT', color: 'blue', icon: 'cpu', mission: 'Administer cloud infrastructure, database integrity, integration health, and system reliability.', target: '99.5% API availability', budget: 5500, seats: 2 },
  { key: 'data', name: 'Data and Business Intelligence', shortName: 'Data & BI', color: 'cyan', icon: 'bar-chart', mission: 'Build factual dashboards, validate KPI derivations, and expose anomalies directly from SQL.', target: 'Zero fabricated metrics', budget: 3000, seats: 2 },
  { key: 'qa', name: 'Quality Assurance', shortName: 'QA', color: 'green', icon: 'check-circle', mission: 'Audit AI outputs against task objectives, verify citations, and block policy violations.', target: '> 95% first-pass QA acceptance', budget: 2000, seats: 1 },
  { key: 'security', name: 'Security and Risk Management', shortName: 'Security', color: 'magenta', icon: 'lock', mission: 'Enforce role-based permissions, workspace boundaries, audit logging, and credential hygiene.', target: '100% authenticated API routes', budget: 2800, seats: 1 },
] as const;

export async function seedWorkspaceIfNeeded(
  wsId: string,
  ownerUid: string,
  ownerEmail: string,
  ownerName: string,
  workspaceName: string = 'MULTIVERSE ADVANCE',
  type: 'internal_company' | 'customer_workspace' = 'internal_company',
  withExamples = process.env.SEED_EXAMPLE_DATA === 'true',
) {
  const existingDepts = await db
    .select({ id: departments.id })
    .from(departments)
    .where(eq(departments.workspaceId, wsId))
    .limit(1);

  if (existingDepts.length > 0) {
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  const deptIds = new Map<string, string>();
  const deptRows = CANONICAL_DEPARTMENTS.map((d, idx) => {
    const dId = id('dept', wsId, d.key);
    deptIds.set(d.key, dId);
    return {
      id: dId,
      workspaceId: wsId,
      name: d.name,
      shortName: d.shortName,
      color: d.color,
      icon: d.icon,
      mission: d.mission,
      responsibilities: [d.mission],
      monthlyTarget: withExamples ? d.target : '',
      monthlyBudget: !withExamples ? 0 : type === 'internal_company' ? d.budget : Math.round(d.budget * 0.4),
      seatCount: d.seats,
      status: 'active',
      sortOrder: idx + 1,
    };
  });
  await db.insert(departments).values(deptRows).onConflictDoNothing();

  // Hierarchical AI Workforce (shared Gemini models, separate identities/permissions)
  const agentDefs = [
    { key: 'ceo', code: 'AI-001', name: 'Atlas Vance', shortTitle: 'AI CEO', role: 'Chief Executive Officer', tier: 'executive', dept: 'exec', mgr: null, model: 'gemini-4-hydrogen', thinking: 'low', autonomy: 'supervised', avatar: 'ceo', color: 'orange', cost: 0.009, perms: ['read_records', 'draft_content', 'create_task', 'delegate_task', 'propose_approval'], scopes: ['Company Policies', 'Financial Guidelines', 'Operations', 'Client Profiles'] },
    { key: 'cmo', code: 'AI-002', name: 'Lyra Chen', shortTitle: 'AI CMO', role: 'Marketing Director', tier: 'director', dept: 'marketing', mgr: 'ceo', model: 'gemini-helium', thinking: 'low', autonomy: 'supervised', avatar: 'cmo', color: 'orange', cost: 0.004, perms: ['read_records', 'draft_content', 'create_task', 'propose_approval'], scopes: ['Brand Guidelines', 'Marketing Playbooks', 'Client Profiles'] },
    { key: 'cfo', code: 'AI-003', name: 'Marcus Sterling', shortTitle: 'AI CFO', role: 'Finance Director', tier: 'director', dept: 'finance', mgr: 'ceo', model: 'gemini-4-hydrogen', thinking: 'low', autonomy: 'approval_required', avatar: 'cfo', color: 'green', cost: 0.009, perms: ['read_records', 'financial_analysis', 'propose_approval'], scopes: ['Financial Guidelines', 'Company Policies'] },
    { key: 'cto', code: 'AI-004', name: 'Kael Mercer', shortTitle: 'AI CTO', role: 'Technology Director', tier: 'director', dept: 'tech', mgr: 'ceo', model: 'gemini-4-hydrogen', thinking: 'low', autonomy: 'supervised', avatar: 'cto', color: 'blue', cost: 0.009, perms: ['read_records', 'create_task', 'system_diagnostics'], scopes: ['Engineering SOPs', 'Security Policies'] },
    { key: 'social_dir', code: 'AI-005', name: 'Nadia Moreau', shortTitle: 'Social Dir.', role: 'Social Media Director', tier: 'director', dept: 'social', mgr: 'cmo', model: 'gemini-helium', thinking: 'low', autonomy: 'supervised', avatar: 'social', color: 'magenta', cost: 0.004, perms: ['read_records', 'draft_content', 'propose_approval'], scopes: ['Brand Guidelines', 'Social Playbooks'] },
    { key: 'content_dir', code: 'AI-006', name: 'Soren Blake', shortTitle: 'Content Dir.', role: 'Content Production Director', tier: 'director', dept: 'content', mgr: 'cmo', model: 'gemini-helium', thinking: 'low', autonomy: 'autonomous', avatar: 'content', color: 'blue', cost: 0.004, perms: ['read_records', 'draft_content', 'review_content'], scopes: ['Brand Guidelines', 'Editorial SOPs'] },
    { key: 'creative_dir', code: 'AI-007', name: 'Iris Vance', shortTitle: 'Creative Dir.', role: 'Creative Studio Director', tier: 'director', dept: 'creative', mgr: 'cmo', model: 'gemini-helium', thinking: 'low', autonomy: 'supervised', avatar: 'creative', color: 'purple', cost: 0.004, perms: ['read_records', 'draft_content'], scopes: ['Brand Guidelines'] },
    { key: 'sales_dir', code: 'AI-008', name: 'Devon Cruz', shortTitle: 'Sales Dir.', role: 'Sales Director', tier: 'director', dept: 'sales', mgr: 'ceo', model: 'gemini-helium', thinking: 'low', autonomy: 'supervised', avatar: 'sales', color: 'green', cost: 0.004, perms: ['read_records', 'draft_content', 'crm_update', 'propose_approval'], scopes: ['Client Profiles', 'Pricing Rules'] },
    { key: 'cs_dir', code: 'AI-009', name: 'Hana Al-Mansoor', shortTitle: 'CS Dir.', role: 'Customer Success Director', tier: 'director', dept: 'support', mgr: 'ceo', model: 'gemini-3.5-flash-lite', thinking: 'minimal', autonomy: 'supervised', avatar: 'support', color: 'cyan', cost: 0.002, perms: ['read_records', 'draft_content', 'ticket_triage'], scopes: ['Support Knowledge Base', 'Client Profiles'] },
    { key: 'ops_dir', code: 'AI-010', name: 'Julian Frost', shortTitle: 'Ops Dir.', role: 'Operations Director', tier: 'director', dept: 'operations', mgr: 'ceo', model: 'gemini-helium', thinking: 'low', autonomy: 'supervised', avatar: 'ops', color: 'cyan', cost: 0.004, perms: ['read_records', 'create_task', 'delegate_task', 'propose_approval'], scopes: ['Operations', 'SOPs'] },
    { key: 'strategy_dir', code: 'AI-011', name: 'Elena Rostova', shortTitle: 'Strategy Dir.', role: 'Business Strategy Director', tier: 'director', dept: 'strategy', mgr: 'ceo', model: 'gemini-4-hydrogen', thinking: 'low', autonomy: 'supervised', avatar: 'strategy', color: 'purple', cost: 0.009, perms: ['read_records', 'research_brief'], scopes: ['Market Research', 'Company Policies'] },
    { key: 'growth_dir', code: 'AI-012', name: 'Tarek Ziani', shortTitle: 'Growth Dir.', role: 'Ads & Growth Director', tier: 'director', dept: 'growth', mgr: 'cmo', model: 'gemini-helium', thinking: 'low', autonomy: 'approval_required', avatar: 'growth', color: 'amber', cost: 0.004, perms: ['read_records', 'propose_approval'], scopes: ['Marketing Playbooks'] },
    { key: 'legal_dir', code: 'AI-013', name: 'Claire Beaumont', shortTitle: 'Legal Lead', role: 'Legal & Compliance Officer', tier: 'director', dept: 'legal', mgr: 'ceo', model: 'gemini-4-hydrogen', thinking: 'low', autonomy: 'approval_required', avatar: 'legal', color: 'amber', cost: 0.009, perms: ['read_records', 'compliance_review', 'propose_approval'], scopes: ['Legal Policies', 'Contracts'] },
    { key: 'qa_spec', code: 'AI-014', name: 'Mina Park', shortTitle: 'QA Auditor', role: 'Quality Assurance Specialist', tier: 'specialist', dept: 'qa', mgr: 'ops_dir', model: 'gemini-3.5-flash-lite', thinking: 'minimal', autonomy: 'autonomous', avatar: 'qa', color: 'green', cost: 0.002, perms: ['read_records', 'review_content'], scopes: ['SOPs', 'Brand Guidelines'] },
    { key: 'sec_spec', code: 'AI-015', name: 'Victor Kaine', shortTitle: 'Security Lead', role: 'Security & Risk Analyst', tier: 'director', dept: 'security', mgr: 'cto', model: 'gemini-4-hydrogen', thinking: 'low', autonomy: 'approval_required', avatar: 'security', color: 'magenta', cost: 0.009, perms: ['read_records', 'security_audit'], scopes: ['Security Policies'] },
    { key: 'data_spec', code: 'AI-016', name: 'Priya Nair', shortTitle: 'BI Analyst', role: 'Data & BI Analyst', tier: 'specialist', dept: 'data', mgr: 'cfo', model: 'gemini-helium', thinking: 'low', autonomy: 'autonomous', avatar: 'data', color: 'cyan', cost: 0.004, perms: ['read_records', 'analytics_report'], scopes: ['Financial Guidelines', 'Operations'] },
    { key: 'research_spec', code: 'AI-017', name: 'Noah Lindqvist', shortTitle: 'Researcher', role: 'Market Intelligence Analyst', tier: 'specialist', dept: 'research', mgr: 'strategy_dir', model: 'gemini-helium', thinking: 'low', autonomy: 'autonomous', avatar: 'research', color: 'purple', cost: 0.004, perms: ['read_records', 'research_brief'], scopes: ['Market Research'] },
    { key: 'hr_coord', code: 'AI-018', name: 'Sofia Bennani', shortTitle: 'HR Coord.', role: 'HR Operations Coordinator', tier: 'specialist', dept: 'hr', mgr: 'ops_dir', model: 'gemini-3.5-flash-lite', thinking: 'minimal', autonomy: 'supervised', avatar: 'hr', color: 'blue', cost: 0.002, perms: ['read_records', 'draft_content'], scopes: ['Company Policies'] },
  ];

  const agentIds = new Map<string, string>();
  agentDefs.forEach((a) => agentIds.set(a.key, id('ag', wsId, a.key)));

  await db
    .insert(aiAgents)
    .values(
      agentDefs.map((a) => ({
        id: agentIds.get(a.key)!,
        workspaceId: wsId,
        employeeCode: a.code,
        name: a.name,
        shortTitle: a.shortTitle,
        role: a.role,
        tier: a.tier,
        departmentId: deptIds.get(a.dept) ?? null,
        managerId: a.mgr ? (agentIds.get(a.mgr) ?? null) : null,
        model: a.model,
        thinkingLevel: a.thinking,
        autonomyLevel: a.autonomy,
        status: 'active',
        jobDescription: `${a.role} for ${workspaceName}. Operates within assigned department scope and controlled autonomy rules.`,
        responsibilities: [
          `Execute verified ${a.dept} tasks using authorized workspace context`,
          'Escalate sensitive spend, legal, or publishing actions for human approval',
        ],
        instructions: `You are ${a.name}, ${a.role} at ${workspaceName}. Always base analysis strictly on provided workspace data. Never invent metrics, external connections, or completed actions. Keep outputs crisp, structured, and executive-ready.`,
        objectives: [`Deliver accurate, auditable ${a.dept} outputs`],
        toolPermissions: a.perms,
        knowledgeScopes: a.scopes,
        memoryNotes: [`Workspace initialized for ${workspaceName} on ${today}.`],
        avatarSeed: a.avatar,
        accentColor: a.color,
        costPerRunUsd: a.cost,
      })),
    )
    .onConflictDoNothing();

  // Assign directors to departments
  const deptDirectorMap: Record<string, string> = {
    exec: 'ceo', strategy: 'strategy_dir', marketing: 'cmo', social: 'social_dir',
    content: 'content_dir', creative: 'creative_dir', sales: 'sales_dir', support: 'cs_dir',
    growth: 'growth_dir', finance: 'cfo', hr: 'hr_coord', legal: 'legal_dir',
    operations: 'ops_dir', research: 'research_spec', tech: 'cto', data: 'data_spec',
    qa: 'qa_spec', security: 'sec_spec',
  };
  for (const [dKey, aKey] of Object.entries(deptDirectorMap)) {
    const dId = deptIds.get(dKey);
    const aId = agentIds.get(aKey);
    if (dId && aId) {
      await db.update(departments).set({ directorAgentId: aId }).where(eq(departments.id, dId));
    }
  }

  // Organization Positions
  await db
    .insert(positions)
    .values(
      agentDefs.map((a) => ({
        id: id('pos', wsId, a.key),
        workspaceId: wsId,
        departmentId: deptIds.get(a.dept)!,
        title: a.role,
        tier: a.tier,
        description: `Primary position for ${a.dept} operations.`,
        assignedAgentId: agentIds.get(a.key)!,
      })),
    )
    .onConflictDoNothing();

  // Human Personnel (strictly separate from AI Workforce)
  await db
    .insert(humanStaff)
    .values([
      {
        id: id('hs', wsId, 'owner'),
        workspaceId: wsId,
        fullName: ownerName || 'Workspace Owner',
        jobTitle: 'Founder & Human Approver',
        departmentId: deptIds.get('exec')!,
        email: ownerEmail || 'owner@multiverse.local',
        role: 'owner',
        status: 'active',
      },
    ])
    .onConflictDoNothing();

  // Double-entry Chart of Accounts
  const coa = [
    { code: '1000', name: 'Operating Cash', type: 'asset' },
    { code: '1200', name: 'Accounts Receivable', type: 'asset' },
    { code: '2000', name: 'Accounts Payable', type: 'liability' },
    { code: '3000', name: 'Owner Equity', type: 'equity' },
    { code: '4000', name: 'Agency Retainer Revenue', type: 'revenue' },
    { code: '4100', name: 'AI Workforce SaaS Revenue', type: 'revenue' },
    { code: '5000', name: 'Cloud & AI Model Expenses', type: 'expense' },
    { code: '5100', name: 'Marketing & Growth Spend', type: 'expense' },
    { code: '5200', name: 'Software & Subscriptions', type: 'expense' },
    { code: '5300', name: 'Operations & Contractors', type: 'expense' },
  ];
  await db
    .insert(accounts)
    .values(coa.map((c) => ({ id: id('acc', wsId, c.code), workspaceId: wsId, code: c.code, name: c.name, accountType: c.type })))
    .onConflictDoNothing();

  // Budgets per department
  await db
    .insert(budgets)
    .values(
      CANONICAL_DEPARTMENTS.slice(0, 8).map((d) => ({
        id: id('bdg', wsId, d.key),
        workspaceId: wsId,
        departmentId: deptIds.get(d.key)!,
        period: '2026-Q4',
        allocatedUsd: type === 'internal_company' ? d.budget : Math.round(d.budget * 0.4),
        spentUsd: 0,
        status: 'active',
      })),
    )
    .onConflictDoNothing();

  // Honest External Integrations (all external services start as not_connected)
  const extIntegrations = [
    { key: 'gemini', name: 'Gemini API (Server-Side)', category: 'ai_model', status: process.env.GEMINI_API_KEY ? 'configured' : 'not_connected', note: process.env.GEMINI_API_KEY ? 'Server environment secret detected for shared AI agents.' : 'GEMINI_API_KEY not set on server environment.' },
    { key: 'ollama', name: 'Ollama (Self-Hosted Local Models)', category: 'ai_model', status: 'not_connected', note: 'Optional self-hosted endpoint. Configure OLLAMA_BASE_URL to enable local models.' },
    { key: 'n8n', name: 'n8n Automation Engine', category: 'automation', status: 'not_connected', note: 'Optional external workflow runner. Not connected in this environment.' },
    { key: 'erpnext', name: 'ERPNext Accounting', category: 'accounting', status: 'not_connected', note: 'Recommended for regulated local tax/VAT filing. Built-in double-entry ledger is active.' },
    { key: 'postiz', name: 'Postiz Social Scheduler', category: 'social', status: 'not_connected', note: 'External social API bridge not configured. Posts save as manual drafts.' },
    { key: 'minio', name: 'MinIO / S3 Object Storage', category: 'storage', status: 'not_connected', note: 'External binary media bucket not connected.' },
    { key: 'redis', name: 'Redis Queue / Worker Cache', category: 'cache', status: 'not_connected', note: 'In-process PostgreSQL locking is active; external Redis queue not connected.' },
  ];
  await db
    .insert(integrations)
    .values(extIntegrations.map((i) => ({ id: id('int', wsId, i.key), workspaceId: wsId, name: i.name, category: i.category, status: i.status, note: i.note })))
    .onConflictDoNothing();

  // Honest Social Media Accounts (all not_connected until real OAuth credentials are configured)
  const socialDefs = [
    { key: 'ig', platform: 'Instagram', name: `${workspaceName} Official`, handle: '@multiverse_advance' },
    { key: 'li', platform: 'LinkedIn', name: `${workspaceName} Page`, handle: '/company/multiverse-advance' },
    { key: 'x', platform: 'X (Twitter)', name: `${workspaceName}`, handle: '@multiverse_os' },
    { key: 'yt', platform: 'YouTube', name: `${workspaceName} Studio`, handle: '@multiverseadvance' },
    { key: 'fb', platform: 'Facebook', name: `${workspaceName}`, handle: 'multiverseadvance' },
    { key: 'tt', platform: 'TikTok', name: `${workspaceName}`, handle: '@multiverseadvance' },
  ];
  await db
    .insert(socialAccounts)
    .values(
      socialDefs.map((s) => ({
        id: id('soc', wsId, s.key),
        workspaceId: wsId,
        platform: s.platform,
        accountName: s.name,
        handle: s.handle,
        connectionStatus: 'not_connected',
        permissions: 'Not authorized (API credentials required)',
        notes: `Official ${s.platform} API integration is not configured yet. Drafts can be created and exported safely.`,
      })),
    )
    .onConflictDoNothing();

  // Brand Kit
  await db
    .insert(brands)
    .values([
      {
        id: id('brd', wsId, 'main'),
        workspaceId: wsId,
        name: workspaceName,
        primaryColor: '#f97316',
        secondaryColor: '#0c1322',
        toneOfVoice: 'Executive, direct, analytical, and honest',
        guidelines: 'Avoid inflated claims. Cite real workspace data. Keep every deliverable structured and action-oriented.',
      },
    ])
    .onConflictDoNothing();

  // Starter Knowledge Base, Chunks, AI Providers (Gemini + Ollama) & Training Examples
  const starterDocs = [
    {
      key: 'autonomy',
      title: 'Controlled Autonomy & Approval Policy',
      scope: 'Company Policies',
      category: 'policy',
      tags: ['governance', 'approvals', 'autonomy', 'spend'],
      summary: 'Drafts, research and summaries that you start need no extra approval. Spend >= $1,000, contracts, legal releases, and external publishing always require explicit human approval.',
      content: `# Controlled Autonomy Matrix\n\nAll AI employees inside MULTIVERSE ADVANCE operate under a three-tier autonomy matrix to prevent unauthorized commitments while keeping routine operations fast.\n\n## Autonomous Actions\nInternal research, ticket triage drafts, meeting minute summaries, KPI analysis, content drafts, and knowledge base searches execute immediately without blocking.\n\n## Mandatory Human Approval Gates\nThe following actions are automatically queued into Pending Approvals and MUST receive explicit human owner sign-off before execution:\n- Financial expenditures or procurement requests >= $1,000 USD.\n- External contracts, proposals with custom legal clauses, and renewals.\n- Public social media publishing, paid ad budget releases, and press announcements.\n- Payroll or personnel status changes.\n\n## Auditability & Verification\nEvery executed task writes a SHA-256 verification hash, latency metric, model identifier, and timestamp into task_executions and audit_logs.`,
      authorId: agentIds.get('ceo')!,
    },
    {
      key: 'finance',
      title: 'Double-Entry Ledger & Invoice Standards',
      scope: 'Financial Guidelines',
      category: 'finance',
      tags: ['accounting', 'ledger', 'invoices', 'erpnext'],
      summary: 'Every posted journal entry requires balanced debit and credit account codes with positive USD amounts. For statutory tax filing, integrate with ERPNext or export to a licensed accountant.',
      content: `# Double-Entry Ledger Standards\n\nMULTIVERSE ADVANCE maintains an internal balanced double-entry accounting ledger in PostgreSQL.\n\n## Posting Rules\nEvery journal entry must reference two distinct, active Chart of Accounts codes (debitAccountCode and creditAccountCode) and carry a strictly positive monetary amount.\n\n## Invoice Collection & Overdue Tracking\nInvoices transition across draft -> sent -> paid or overdue. Overdue invoices trigger reminders via the AI Command Center and CFO alerts.\n\n## Statutory Compliance Notice\nThe built-in ledger handles operational P&L, cash flow, and client billing visibility. For statutory VAT, tax filings, and audited year-end books, connect ERPNext or export CSV/JSON statements to a licensed CPA.`,
      authorId: agentIds.get('cfo')!,
    },
    {
      key: 'rag_ollama',
      title: 'Hybrid RAG & Open-Source AI (Ollama) Runbook',
      scope: 'System Architecture',
      category: 'technical',
      tags: ['rag', 'ollama', 'embeddings', 'vllm', 'bm25'],
      summary: 'Operational guide for running Hybrid BM25 + Vector RAG with Gemini, self-hosted Ollama, vLLM, LM Studio, or any OpenAI-compatible open-source endpoint.',
      content: `# Hybrid RAG Architecture\n\nKnowledge documents are split into heading-aware overlapping chunks (~900 characters, 140 overlap). Queries combine Okapi BM25 lexical ranking with dense vector cosine similarity via Reciprocal Rank Fusion (RRF).\n\n## Using Self-Hosted Ollama\nTo connect local open-source models (Llama 3.2, Qwen 2.5, Mistral, DeepSeek-R1) and local embeddings (nomic-embed-text, bge-m3, mxbai-embed-large), set OLLAMA_BASE_URL in the server environment (for example http://127.0.0.1:11434) and select the Ollama provider inside Knowledge & RAG -> Open-Source AI.\n\n## Other Open-Source Providers\nAny public HTTPS OpenAI-compatible server (vLLM, LM Studio tunnel, LocalAI, Groq, Together, OpenRouter) can be registered by specifying its Base URL, chat model, embedding model, and the server environment variable name holding its API key.\n\n## Training & Modelfile Export\nCurated Q&A pairs can be evaluated against real RAG retrieval and exported as ChatML, Alpaca, or OpenAI JSONL datasets—or compiled into a ready-to-run Ollama Modelfile per AI employee.`,
      authorId: agentIds.get('cto')!,
    },
  ];

  for (const doc of starterDocs) {
    const docId = id('kn', wsId, doc.key);
    const chunks = chunkDocumentText(doc.title, doc.content);
    await db
      .insert(knowledgeItems)
      .values({
        id: docId,
        workspaceId: wsId,
        title: doc.title,
        scope: doc.scope,
        category: doc.category,
        departmentIds: Array.from(deptIds.values()),
        summary: doc.summary,
        content: doc.content,
        tags: doc.tags,
        sourceType: 'manual',
        version: 1,
        status: 'published',
        chunkCount: chunks.length,
        embeddingStatus: 'indexed_lexical',
        embeddingModel: 'bm25-lexical',
        lastIndexedAt: new Date(),
        authorId: doc.authorId,
      })
      .onConflictDoNothing();

    for (const c of chunks) {
      await db
        .insert(knowledgeChunks)
        .values({
          id: id('chk', wsId, `${doc.key}-${c.chunkIndex}`),
          workspaceId: wsId,
          documentId: docId,
          chunkIndex: c.chunkIndex,
          heading: c.heading,
          content: c.content,
          scope: doc.scope,
          tokenCount: c.tokenCount,
          contentHash: c.contentHash,
          embeddingJson: null,
          embeddingModel: 'bm25-lexical',
        })
        .onConflictDoNothing();
    }
  }

  // Starter Multi-Provider AI Registry
  await db
    .insert(aiProviders)
    .values([
      {
        id: id('aip', wsId, 'gemini'),
        workspaceId: wsId,
        name: 'Gemini (Server-Side Default)',
        providerType: 'gemini',
        baseUrl: 'server:GEMINI_API_KEY',
        chatModel: 'gemini-helium',
        embeddingModel: 'gemini-embedding-2',
        apiKeyEnvVar: 'GEMINI_API_KEY',
        contextWindow: 128000,
        isDefault: true,
        status: process.env.GEMINI_API_KEY ? 'configured' : 'not_connected',
        notes: 'Managed server-side Gemini Interactions API & gemini-embedding-2 vector indexing.',
      },
      {
        id: id('aip', wsId, 'ollama'),
        workspaceId: wsId,
        name: 'Ollama (Self-Hosted Open-Source)',
        providerType: 'ollama',
        baseUrl: 'env:OLLAMA_BASE_URL',
        chatModel: 'llama3.2',
        embeddingModel: 'nomic-embed-text',
        apiKeyEnvVar: '',
        contextWindow: 8192,
        isDefault: false,
        status: process.env.OLLAMA_BASE_URL ? 'configured' : 'not_connected',
        notes: 'Set OLLAMA_BASE_URL on the server environment to run Llama, Qwen, Mistral, DeepSeek, and nomic-embed-text locally.',
      },
    ])
    .onConflictDoNothing();

  // Starter Training & Evaluation Examples
  await db
    .insert(trainingExamples)
    .values([
      {
        id: id('trn', wsId, 't1'),
        workspaceId: wsId,
        sourceDocId: id('kn', wsId, 'autonomy'),
        question: 'Which actions require explicit human approval before execution?',
        idealAnswer: 'Financial spend or procurement >= $1,000 USD, external contracts and legal clauses, public social publishing, paid ad budget releases, and payroll or personnel changes require human owner sign-off [KB-1].',
        category: 'governance',
        difficulty: 'easy',
        tags: ['autonomy', 'approvals'],
        status: 'approved',
      },
      {
        id: id('trn', wsId, 't2'),
        workspaceId: wsId,
        sourceDocId: id('kn', wsId, 'finance'),
        question: 'What is required for every posted journal entry in the internal ledger?',
        idealAnswer: 'Every posted journal entry requires two distinct active Chart of Accounts codes (debit and credit) and a strictly positive monetary amount [KB-1].',
        category: 'finance',
        difficulty: 'easy',
        tags: ['accounting', 'ledger'],
        status: 'approved',
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(sops)
    .values([
      {
        id: id('sop', wsId, 'onboarding'),
        workspaceId: wsId,
        title: '8-Step Client Onboarding Checklist',
        departmentId: deptIds.get('operations')!,
        category: 'Client Delivery',
        content: '1. Create Client Profile -> 2. Assign AI Account Manager -> 3. Create Brand Kit -> 4. Map Authorized Accounts -> 5. Kickoff Project -> 6. Define First Sprint Tasks -> 7. Configure Approval Rules -> 8. Activate Monthly Reporting.',
        version: '1.0',
      },
      {
        id: id('sop', wsId, 'content-qa'),
        workspaceId: wsId,
        title: 'Content Studio Approval Gate',
        departmentId: deptIds.get('qa')!,
        category: 'Quality Control',
        content: 'Every outbound asset follows: Draft -> AI QA Review -> Human Approval -> Scheduled -> Published (or manual_draft export if social API is disconnected).',
        version: '1.0',
      },
    ])
    .onConflictDoNothing();

  // Starter Automation Workflows
  await db
    .insert(workflows)
    .values([
      {
        id: id('wf', wsId, 'spend-gate'),
        workspaceId: wsId,
        name: 'Budget Spend Approval Gate',
        triggerEvent: 'campaign.created',
        actionSummary: 'Automatically create a Human Approval request when campaign budget >= threshold.',
        departmentId: deptIds.get('finance')!,
        enabled: true,
        approvalThresholdUsd: 1000,
      },
      {
        id: id('wf', wsId, 'task-escalation'),
        workspaceId: wsId,
        name: 'Failed AI Task Escalation',
        triggerEvent: 'task.failed',
        actionSummary: 'Notify Operations Director and write an audit entry whenever an AI execution fails.',
        departmentId: deptIds.get('operations')!,
        enabled: true,
        approvalThresholdUsd: 0,
      },
      {
        id: id('wf', wsId, 'overdue-ar'),
        workspaceId: wsId,
        name: 'Overdue Receivable Follow-Up Draft',
        triggerEvent: 'invoice.overdue',
        actionSummary: 'Queue a polite payment reminder draft for human review.',
        departmentId: deptIds.get('finance')!,
        enabled: true,
        approvalThresholdUsd: 500,
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(auditLogs)
    .values([
      { id: id('aud', wsId, 'a1'), workspaceId: wsId, actorUid: ownerUid, actorName: ownerName || 'Owner', action: 'workspace.initialized', entityType: 'workspace', entityId: wsId, details: 'Created the departments, AI employees, chart of accounts and starter policies.' },
    ])
    .onConflictDoNothing();

  // Invented clients, invoices and bookings, only when asked for (SEED_EXAMPLE_DATA=true): a real company starts empty.
  // services/exampleData.ts lists them, so the owner can remove them.
  if (type === 'internal_company' && withExamples) {
    const c1 = id('cli', wsId, 'lhg');
    const c2 = id('cli', wsId, 'dm');
    const c3 = id('cli', wsId, 'atlas');
    await db
      .insert(clients)
      .values([
        { id: c1, workspaceId: wsId, code: 'CL-101', name: 'Luxury Hotels Group', industry: 'Hospitality', contactName: 'Karim Benali', email: 'karim@luxuryhotels.example', accountManagerId: agentIds.get('sales_dir')!, status: 'active', tier: 'Enterprise', monthlyValueUsd: 5840, leadSource: 'Referral', leadScore: 92, pipelineStage: 'won', nextAction: 'Quarterly strategy review', onboardingStep: 8, notes: 'Retainer covers brand strategy, editorial drafts, and BI reporting.' },
        { id: c2, workspaceId: wsId, code: 'CL-102', name: 'Digital Morocco Labs', industry: 'SaaS & Tech', contactName: 'Salma Idrissi', email: 'salma@digitalmorocco.example', accountManagerId: agentIds.get('cmo')!, status: 'active', tier: 'Growth', monthlyValueUsd: 4200, leadSource: 'Inbound', leadScore: 84, pipelineStage: 'won', nextAction: 'Launch Q1 SEO sprint', onboardingStep: 8, notes: 'Growth retainer with monthly SEO audits.' },
        { id: c3, workspaceId: wsId, code: 'CL-103', name: 'Atlas Property Ventures', industry: 'Real Estate', contactName: 'Omar Tazi', email: 'omar@atlasprop.example', accountManagerId: agentIds.get('sales_dir')!, status: 'onboarding', tier: 'Growth', monthlyValueUsd: 3500, leadSource: 'LinkedIn', leadScore: 76, pipelineStage: 'negotiation', nextAction: 'Finalize contract approval', onboardingStep: 4, notes: 'Onboarding paused at brand kit & contract review.' },
      ])
      .onConflictDoNothing();

    await db
      .insert(opportunities)
      .values([
        { id: id('opp', wsId, 'o1'), workspaceId: wsId, clientId: c3, title: 'Atlas Property Annual AI Operations Suite', valueUsd: 42000, stage: 'negotiation', probabilityPct: 75, ownerAgentId: agentIds.get('sales_dir')!, expectedCloseDate: '2027-01-20' },
        { id: id('opp', wsId, 'o2'), workspaceId: wsId, clientId: c2, title: 'Digital Morocco Expansion Module', valueUsd: 16800, stage: 'proposal', probabilityPct: 55, ownerAgentId: agentIds.get('sales_dir')!, expectedCloseDate: '2027-02-05' },
      ])
      .onConflictDoNothing();

    const p1 = id('prj', wsId, 'p1');
    await db
      .insert(projects)
      .values([
        { id: p1, workspaceId: wsId, clientId: c1, departmentId: deptIds.get('marketing')!, name: 'Q1 Executive Demand Program', managerId: agentIds.get('ops_dir')!, budgetUsd: 6000, status: 'active', progressPct: 42, startDate: '2026-12-01', endDate: '2027-02-28' },
      ])
      .onConflictDoNothing();

    // Balanced starter double-entry journal entries so financial dashboards reflect REAL ledger rows
    await db
      .insert(journalEntries)
      .values([
        { id: id('je', wsId, 'cap'), workspaceId: wsId, entryDate: '2026-12-01', reference: 'CAP-001', description: 'Opening working capital equity contribution', debitAccountCode: '1000', creditAccountCode: '3000', amountUsd: 25000, status: 'posted', createdByUid: ownerUid },
        { id: id('je', wsId, 'rev1'), workspaceId: wsId, entryDate: '2026-12-05', reference: 'INV-2026-001', description: 'Luxury Hotels Group — December retainer collected', debitAccountCode: '1000', creditAccountCode: '4000', amountUsd: 5840, status: 'posted', createdByUid: ownerUid },
        { id: id('je', wsId, 'rev2'), workspaceId: wsId, entryDate: '2026-12-12', reference: 'INV-2026-002', description: 'Digital Morocco Labs — December retainer collected', debitAccountCode: '1000', creditAccountCode: '4100', amountUsd: 4200, status: 'posted', createdByUid: ownerUid },
        { id: id('je', wsId, 'exp1'), workspaceId: wsId, entryDate: '2026-12-15', reference: 'BILL-2026-014', description: 'Cloud database & AI infrastructure', debitAccountCode: '5000', creditAccountCode: '1000', amountUsd: 1180, status: 'posted', createdByUid: ownerUid },
        { id: id('je', wsId, 'exp2'), workspaceId: wsId, entryDate: '2026-12-18', reference: 'BILL-2026-015', description: 'Design & analytics software stack', debitAccountCode: '5200', creditAccountCode: '1000', amountUsd: 640, status: 'posted', createdByUid: ownerUid },
      ])
      .onConflictDoNothing();

    await db
      .insert(invoices)
      .values([
        { id: id('inv', wsId, 'i1'), workspaceId: wsId, number: 'INV-2026-001', clientId: c1, counterparty: 'Luxury Hotels Group', type: 'receivable', category: 'Retainer', amountUsd: 5840, currency: 'USD', status: 'paid', dueDate: '2026-12-05' },
        { id: id('inv', wsId, 'i2'), workspaceId: wsId, number: 'INV-2026-002', clientId: c2, counterparty: 'Digital Morocco Labs', type: 'receivable', category: 'AI SaaS', amountUsd: 4200, currency: 'USD', status: 'paid', dueDate: '2026-12-12' },
        { id: id('inv', wsId, 'i3'), workspaceId: wsId, number: 'INV-2026-003', clientId: c3, counterparty: 'Atlas Property Ventures', type: 'receivable', category: 'Onboarding', amountUsd: 3500, currency: 'USD', status: 'sent', dueDate: '2026-12-20' },
        { id: id('inv', wsId, 'i4'), workspaceId: wsId, number: 'BILL-2026-016', clientId: null, counterparty: 'Cloud Vendor Inc.', type: 'payable', category: 'Infrastructure', amountUsd: 920, currency: 'USD', status: 'awaiting_approval', dueDate: '2027-01-05' },
      ])
      .onConflictDoNothing();

    await db
      .insert(tasks)
      .values([
        { id: id('tsk', wsId, 't1'), workspaceId: wsId, taskCode: 'MV-101', title: 'Draft Q1 Executive Briefing for Luxury Hotels Group', description: 'Summarize Q4 deliverables, open opportunities, and proposed Q1 content cadence.', objective: 'Produce concise client-ready executive briefing', departmentId: deptIds.get('exec')!, assigneeId: agentIds.get('ceo')!, managerId: null, clientId: c1, projectId: p1, priority: 'high', category: 'routine', status: 'pending', dueDate: '2027-01-04', dependencies: [], estimatedCostUsd: 0.01 },
        { id: id('tsk', wsId, 't2'), workspaceId: wsId, taskCode: 'MV-102', title: 'Audit Technical SEO Backlog for Digital Morocco', description: 'Review keyword priorities and prepare actionable engineering recommendations.', objective: 'Return prioritized 5-item SEO action matrix', departmentId: deptIds.get('marketing')!, assigneeId: agentIds.get('cmo')!, managerId: agentIds.get('ceo')!, clientId: c2, projectId: p1, priority: 'medium', category: 'routine', status: 'assigned', dueDate: '2027-01-06', dependencies: [], estimatedCostUsd: 0.01 },
        { id: id('tsk', wsId, 't3'), workspaceId: wsId, taskCode: 'MV-103', title: 'Approve Q1 Paid Acquisition Budget Request', description: 'Marketing requests approval before activating paid media tests.', objective: 'Obtain owner sign-off prior to spend commitment', departmentId: deptIds.get('growth')!, assigneeId: agentIds.get('growth_dir')!, managerId: agentIds.get('cmo')!, clientId: c1, projectId: p1, priority: 'critical', category: 'budget_spend', status: 'awaiting_approval', dueDate: '2027-01-03', dependencies: [], estimatedCostUsd: 2400, requiresApproval: true },
      ])
      .onConflictDoNothing();

    await db
      .insert(approvals)
      .values([
        { id: id('apr', wsId, 'a1'), workspaceId: wsId, title: 'Q1 Paid Acquisition Budget', description: 'Approve $2,400 controlled test budget for hospitality demand generation.', category: 'budget_spend', amountUsd: 2400, departmentId: deptIds.get('growth')!, requesterId: agentIds.get('growth_dir')!, taskId: id('tsk', wsId, 't3'), entityType: 'campaign', entityId: id('cmp', wsId, 'c1'), riskLevel: 'high', rationale: 'Exceeds the $1,000 autonomous spend threshold.', impactSummary: 'Commits marketing reserve once approved; posts expense draft on execution.', status: 'pending' },
        { id: id('apr', wsId, 'a2'), workspaceId: wsId, title: 'Atlas Property Services Agreement', description: 'Legal approval required before releasing annual contract worth $42,000.', category: 'contract', amountUsd: 42000, departmentId: deptIds.get('legal')!, requesterId: agentIds.get('legal_dir')!, entityType: 'contract', entityId: id('con', wsId, 'k1'), riskLevel: 'medium', rationale: 'Contract release requires explicit human owner sign-off.', impactSummary: 'Moves contract status from awaiting_approval to active.', status: 'pending' },
      ])
      .onConflictDoNothing();

    await db
      .insert(campaigns)
      .values([
        { id: id('cmp', wsId, 'c1'), workspaceId: wsId, clientId: c1, name: 'Hospitality Executive Outreach Q1', objective: 'Generate qualified boutique hotel leads', audience: 'Hospitality directors in EMEA', channels: 'LinkedIn, Email', budgetUsd: 2400, spentUsd: 0, leadsGenerated: 0, conversions: 0, ownerAgentId: agentIds.get('cmo')!, status: 'pending_approval' },
      ])
      .onConflictDoNothing();

    await db
      .insert(proposals)
      .values([
        { id: id('prp', wsId, 'p1'), workspaceId: wsId, clientId: c3, title: 'Atlas Property AI BOS Annual Retainer', amountUsd: 42000, status: 'sent', validUntil: '2027-01-31' },
      ])
      .onConflictDoNothing();

    await db
      .insert(contracts)
      .values([
        { id: id('con', wsId, 'k1'), workspaceId: wsId, clientId: c3, title: 'Atlas Property Master Services Agreement', valueUsd: 42000, status: 'awaiting_approval', startDate: '2027-01-01', renewalDate: '2028-01-01' },
        { id: id('con', wsId, 'k2'), workspaceId: wsId, clientId: c1, title: 'Luxury Hotels Group Retainer Agreement', valueUsd: 70080, status: 'active', startDate: '2026-06-01', renewalDate: '2027-06-01' },
      ])
      .onConflictDoNothing();

    await db
      .insert(seoItems)
      .values([
        { id: id('seo', wsId, 's1'), workspaceId: wsId, keyword: 'ai business operating system', auditIssue: 'Missing comparison landing page', recommendation: 'Draft structured architecture comparison guide under Content Studio.', priority: 'high', status: 'open' },
      ])
      .onConflictDoNothing();

    await db
      .insert(tickets)
      .values([
        { id: id('tkt', wsId, 'k1'), workspaceId: wsId, code: 'CS-201', clientId: c2, subject: 'Clarify monthly SEO audit cadence', description: 'Client requested confirmation of delivery day each month.', priority: 'medium', assignedAgentId: agentIds.get('cs_dir')!, status: 'open' },
      ])
      .onConflictDoNothing();

    await db
      .insert(posts)
      .values([
        { id: id('pst', wsId, 'p1'), workspaceId: wsId, clientId: c1, platform: 'LinkedIn', handle: '@multiverse_advance', caption: 'Introducing controlled autonomy for AI-operated enterprises: human sign-off on sensitive spend and contracts, verified execution everywhere else.', hashtags: '#AIBOS #EnterpriseAI #Operations', status: 'draft', authorAgentId: agentIds.get('social_dir')!, scheduledFor: '2027-01-04', publishMode: 'manual_draft' },
      ])
      .onConflictDoNothing();

    await db
      .insert(contentAssets)
      .values([
        { id: id('cnt', wsId, 'a1'), workspaceId: wsId, title: 'MULTIVERSE ADVANCE Operating Principles', assetType: 'article', brandName: workspaceName, body: 'Every department runs on shared intelligence, clear human approval thresholds, and verifiable SQL-backed metrics.', status: 'approved', authorAgentId: agentIds.get('content_dir')!, version: 1 },
      ])
      .onConflictDoNothing();

    await db
      .insert(messages)
      .values([
        { id: id('msg', wsId, 'm1'), workspaceId: wsId, channel: '#executive', channelType: 'management', senderId: agentIds.get('ceo')!, senderName: 'Atlas Vance (AI CEO)', subject: 'Workspace Initialization Complete', body: 'All 18 departments and hierarchical AI roles are configured in PostgreSQL. External social APIs and ERPNext remain honestly disconnected until credentials are provided.', read: false },
      ])
      .onConflictDoNothing();

    await db
      .insert(meetings)
      .values([
        { id: id('mtg', wsId, 'm1'), workspaceId: wsId, title: 'Executive Weekly Operating Review', objective: 'Align Q1 priorities, pending approvals, and overdue invoice follow-up.', participants: [agentIds.get('ceo')!, agentIds.get('cmo')!, agentIds.get('cfo')!, agentIds.get('ops_dir')!], agenda: '1. Financial Trial Balance\n2. Pending Spend Approvals\n3. Client Onboarding Status', discussionSummary: 'Pending agenda ready for AI executive review.', decisions: [], actionItems: ['Review INV-2026-003 receivable follow-up'], status: 'scheduled' },
      ])
      .onConflictDoNothing();

    await db
      .insert(announcements)
      .values([
        { id: id('ann', wsId, 'a1'), workspaceId: wsId, title: 'MULTIVERSE ADVANCE BOS Live on PostgreSQL', body: 'All business modules now persist directly to PostgreSQL with verified Google Sign-In and workspace isolation.', authorName: 'Atlas Vance (AI CEO)', priority: 'high' },
      ])
      .onConflictDoNothing();

    await db
      .insert(objectives)
      .values([
        { id: id('obj', wsId, 'o1'), workspaceId: wsId, title: 'Close Atlas Property Annual Retainer', departmentId: deptIds.get('sales')!, directorId: agentIds.get('sales_dir')!, targetDate: '2027-01-31', progressPct: 65, outcome: 'Awaiting legal contract approval' },
        { id: id('obj', wsId, 'o2'), workspaceId: wsId, title: 'Maintain 100% Balanced General Ledger', departmentId: deptIds.get('finance')!, directorId: agentIds.get('cfo')!, targetDate: '2027-03-31', progressPct: 100, outcome: 'Trial balance reconciled' },
      ])
      .onConflictDoNothing();

    await db
      .insert(decisions)
      .values([
        { id: id('dec', wsId, 'd1'), workspaceId: wsId, title: 'Adopt Controlled Autonomy Policy ($1,000 Spend Gate)', source: 'Owner Mandate', responsibleAgentId: agentIds.get('ceo')!, approvalStatus: 'approved', outcome: 'Active across all 18 departments' },
      ])
      .onConflictDoNothing();

    await db
      .insert(procurements)
      .values([
        { id: id('prc', wsId, 'p1'), workspaceId: wsId, supplier: 'Cloud Vendor Inc.', itemDescription: 'Annual SSL & backup storage expansion', amountUsd: 920, status: 'pending_approval' },
      ])
      .onConflictDoNothing();

    await db
      .insert(notifications)
      .values([
        { id: id('ntf', wsId, 'n1'), workspaceId: wsId, title: '2 Pending Approvals Require Sign-Off', body: 'Q1 Paid Acquisition Budget ($2,400) and Atlas Property Contract ($42,000) await review.', category: 'approval', read: false },
      ])
      .onConflictDoNothing();
  }
}

export async function ensureUserWorkspace(ownerUid: string, ownerEmail: string, ownerName: string, role: string = 'customer') {
  const isStaff = isPlatformStaffRole(role);
  const existing = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.ownerUid, ownerUid));

  if (existing.length > 0) {
    return existing;
  }

  const type = isStaff ? 'internal_company' : 'customer_workspace';
  const name = isStaff ? 'MULTIVERSE ADVANCE' : `${ownerName || 'My'} Brand`;
  const wsId = `ws-${crypto.createHash('sha1').update(ownerUid).digest('hex').slice(0, 12)}`;
  await db
    .insert(workspaces)
    .values({
      id: wsId,
      ownerUid,
      name,
      slug: isStaff ? 'multiverse-advance' : name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'brand',
      type,
      industry: isStaff ? 'AI Business Operating System' : 'Digital Marketing',
      plan: isStaff ? 'Enterprise BOS' : 'starter',
      monthlyFee: 0,
      currency: 'USD',
      timezone: isStaff ? 'Africa/Casablanca' : 'UTC',
      status: 'active',
    })
    .onConflictDoNothing();

  await seedWorkspaceIfNeeded(wsId, ownerUid, ownerEmail, ownerName, name, type);

  return db.select().from(workspaces).where(eq(workspaces.ownerUid, ownerUid));
}
