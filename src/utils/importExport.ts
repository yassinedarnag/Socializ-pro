export type ImportEntityType =
  | 'clients'
  | 'tasks'
  | 'agents'
  | 'invoices'
  | 'journal_entries'
  | 'posts'
  | 'sops'
  | 'knowledge_items'
  | 'human_staff'
  | 'opportunities'
  | 'seo_items'
  | 'campaigns';

export interface ImportEntitySpec {
  type: ImportEntityType;
  label: string;
  requiredFields: string[];
  optionalFields: string[];
  sampleCsv: string;
}

export const IMPORT_ENTITY_SPECS: ImportEntitySpec[] = [
  {
    type: 'clients',
    label: 'Clients & Leads (CRM)',
    requiredFields: ['name'],
    optionalFields: ['industry', 'contactName', 'email', 'phone', 'tier', 'monthlyValueUsd', 'leadSource', 'pipelineStage', 'status', 'notes'],
    sampleCsv: 'name,industry,contactName,email,tier,monthlyValueUsd,pipelineStage,status\nHorizon Media,Media,Laila Karim,laila@horizon.example,Growth,3800,qualified,onboarding\nNova Retail,E-commerce,Youssef Ali,youssef@nova.example,Enterprise,6200,won,active',
  },
  {
    type: 'tasks',
    label: 'Tasks',
    requiredFields: ['title'],
    optionalFields: ['description', 'objective', 'priority', 'category', 'status', 'dueDate', 'estimatedCostUsd'],
    sampleCsv: 'title,description,priority,category,dueDate,estimatedCostUsd\nPrepare Q1 Brand Deck,Summarize brand voice and visual direction,high,routine,2027-01-15,0\nReview Vendor SLA,Check renewal terms before signing,critical,contract,2027-01-20,1200',
  },
  {
    type: 'agents',
    label: 'AI Employees',
    requiredFields: ['name', 'role'],
    optionalFields: ['tier', 'model', 'autonomyLevel', 'jobDescription', 'instructions', 'accentColor'],
    sampleCsv: 'name,role,tier,model,autonomyLevel,instructions\nZara Lin,SEO Specialist,specialist,gemini-helium,supervised,Audit keywords and draft optimization plans based on real workspace data.',
  },
  {
    type: 'invoices',
    label: 'Invoices (AR / AP)',
    requiredFields: ['number', 'counterparty', 'amountUsd'],
    optionalFields: ['type', 'category', 'status', 'dueDate', 'currency'],
    sampleCsv: 'number,counterparty,type,category,amountUsd,status,dueDate\nINV-2027-010,Horizon Media,receivable,Retainer,3800,sent,2027-01-31\nBILL-2027-004,Analytics SaaS,payable,Software,290,awaiting_approval,2027-01-18',
  },
  {
    type: 'journal_entries',
    label: 'Double-Entry Journal Entries',
    requiredFields: ['entryDate', 'reference', 'description', 'debitAccountCode', 'creditAccountCode', 'amountUsd'],
    optionalFields: [],
    sampleCsv: 'entryDate,reference,description,debitAccountCode,creditAccountCode,amountUsd\n2026-12-28,JE-101,Retainer payment received,1000,4000,2500\n2026-12-28,JE-102,Software subscription payment,5200,1000,320',
  },
  {
    type: 'posts',
    label: 'Social Media Drafts',
    requiredFields: ['platform', 'caption'],
    optionalFields: ['handle', 'hashtags', 'scheduledFor', 'status'],
    sampleCsv: 'platform,handle,caption,hashtags,scheduledFor\nLinkedIn,@multiverse_advance,Launching controlled AI workflows across 18 departments.,#AIBOS #Operations,2027-01-10',
  },
  {
    type: 'sops',
    label: 'SOP Documents',
    requiredFields: ['title', 'content'],
    optionalFields: ['category', 'version'],
    sampleCsv: 'title,category,version,content\nMonthly Ledger Close,Finance,1.0,1. Reconcile bank cash -> 2. Review open AR/AP -> 3. Verify Trial Balance DR=CR.',
  },
  {
    type: 'knowledge_items',
    label: 'Knowledge Base Items',
    requiredFields: ['title', 'summary'],
    optionalFields: ['scope'],
    sampleCsv: 'title,scope,summary\nClient Response SLA,Support Knowledge Base,Draft first response within 4 business hours and escalate billing disputes to Finance.',
  },
  {
    type: 'human_staff',
    label: 'Human Personnel (HR)',
    requiredFields: ['fullName', 'jobTitle', 'email'],
    optionalFields: ['role', 'status'],
    sampleCsv: 'fullName,jobTitle,email,role,status\nAmine El Idrissi,Operations Manager,amine@company.example,manager,active',
  },
  {
    type: 'opportunities',
    label: 'Sales Opportunities',
    requiredFields: ['title', 'valueUsd'],
    optionalFields: ['stage', 'probabilityPct', 'expectedCloseDate'],
    sampleCsv: 'title,valueUsd,stage,probabilityPct,expectedCloseDate\nEnterprise AI Suite Rollout,28000,proposal,60,2027-02-15',
  },
  {
    type: 'seo_items',
    label: 'SEO Keyword Audits',
    requiredFields: ['keyword'],
    optionalFields: ['auditIssue', 'recommendation', 'priority', 'status'],
    sampleCsv: 'keyword,auditIssue,recommendation,priority,status\nenterprise ai operating system,Thin landing copy,Publish structured BOS architecture guide,high,open',
  },
  {
    type: 'campaigns',
    label: 'Marketing Campaigns',
    requiredFields: ['name'],
    optionalFields: ['objective', 'audience', 'channels', 'budgetUsd'],
    sampleCsv: 'name,objective,audience,channels,budgetUsd\nQ1 SaaS Founder Outreach,Generate qualified demos,B2B founders in EMEA,LinkedIn Email,850',
  },
];

/**
 * RFC-4180 compliant CSV parser handling quoted fields, escaped quotes (""),
 * embedded commas, and CRLF/LF newlines inside quoted values.
 */
export function parseCsv(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const input = text.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let current: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      current.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      current.push(field.trim());
      if (current.some((c) => c.length > 0)) records.push(current);
      current = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      current.push(field.trim());
      if (current.some((c) => c.length > 0)) records.push(current);
      current = [];
      field = '';
    } else {
      field += ch;
    }
  }

  current.push(field.trim());
  if (current.some((c) => c.length > 0)) records.push(current);

  if (records.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = records[0].map((h) => h.trim());
  const rows = records.slice(1).map((vals) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = vals[idx] ?? '';
    });
    return obj;
  });

  return { headers, rows };
}

export interface NormalizedImportResult {
  validRows: Record<string, unknown>[];
  errors: Array<{ row: number; message: string }>;
}

const NUMERIC_FIELDS = new Set(['monthlyValueUsd', 'estimatedCostUsd', 'amountUsd', 'valueUsd', 'probabilityPct', 'budgetUsd', 'leadScore', 'costPerRunUsd']);

export function normalizeImportRows(
  entityType: ImportEntityType,
  rawRows: Record<string, unknown>[],
  validAccountCodes?: Set<string>,
): NormalizedImportResult {
  const spec = IMPORT_ENTITY_SPECS.find((s) => s.type === entityType);
  if (!spec) {
    return { validRows: [], errors: [{ row: 0, message: `Unsupported import type: ${entityType}` }] };
  }

  const validRows: Record<string, unknown>[] = [];
  const errors: Array<{ row: number; message: string }> = [];

  rawRows.forEach((raw, idx) => {
    const rowNum = idx + 1;
    const cleaned: Record<string, unknown> = {};

    for (const [key, val] of Object.entries(raw)) {
      if (val === undefined || val === null || val === '') continue;
      if (NUMERIC_FIELDS.has(key)) {
        const num = Number(String(val).replace(/[$,\s]/g, ''));
        if (!Number.isFinite(num)) {
          errors.push({ row: rowNum, message: `Invalid number for "${key}": ${String(val)}` });
          return;
        }
        cleaned[key] = num;
      } else {
        cleaned[key] = typeof val === 'string' ? val.trim() : val;
      }
    }

    for (const req of spec.requiredFields) {
      const v = cleaned[req];
      if (v === undefined || v === null || String(v).trim() === '') {
        errors.push({ row: rowNum, message: `Missing required field "${req}".` });
        return;
      }
    }

    if (entityType === 'journal_entries') {
      const amt = Number(cleaned.amountUsd);
      const dr = String(cleaned.debitAccountCode);
      const cr = String(cleaned.creditAccountCode);
      if (amt <= 0) {
        errors.push({ row: rowNum, message: 'Journal entry amountUsd must be greater than zero.' });
        return;
      }
      if (dr === cr) {
        errors.push({ row: rowNum, message: 'Debit and credit accounts must differ.' });
        return;
      }
      if (validAccountCodes && (!validAccountCodes.has(dr) || !validAccountCodes.has(cr))) {
        errors.push({ row: rowNum, message: `Unknown account code (DR: ${dr}, CR: ${cr}).` });
        return;
      }
    }

    if (entityType === 'invoices' && Number(cleaned.amountUsd) <= 0) {
      errors.push({ row: rowNum, message: 'Invoice amountUsd must be greater than zero.' });
      return;
    }

    validRows.push(cleaned);
  });

  return { validRows, errors };
}

export function validateWorkspaceBackupPayload(input: unknown): {
  ok: true;
  sections: Record<string, Record<string, unknown>[]>;
} | { ok: false; error: string } {
  if (!input || typeof input !== 'object') {
    return { ok: false, error: 'Backup file must be a JSON object.' };
  }
  const obj = input as Record<string, unknown>;
  const allowedKeys = [
    'departments',
    'agents',
    'clients',
    'tasks',
    'invoices',
    'journalEntries',
    'posts',
    'contentAssets',
    'sops',
    'knowledgeItems',
    'opportunities',
    'campaigns',
    'seoItems',
    'humanStaff',
  ];
  const sections: Record<string, Record<string, unknown>[]> = {};
  let totalRows = 0;

  for (const key of allowedKeys) {
    const val = obj[key];
    if (Array.isArray(val)) {
      const objects = val.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
      sections[key] = objects;
      totalRows += objects.length;
    }
  }

  if (totalRows === 0) {
    return { ok: false, error: 'Backup JSON contains no recognizable importable arrays.' };
  }
  return { ok: true, sections };
}

/**
 * Serializes tabular data to RFC-4180 CSV with safe quoting and spreadsheet
 * formula neutralization for untrusted string cells.
 */
export function buildCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const escapeCell = (value: unknown): string => {
    if (value === null || value === undefined) return '';
    let str = String(value);
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(str) && !/^-?\d+(\.\d+)?$/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [headers.map(escapeCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCell).join(','));
  }
  return lines.join('\r\n');
}

