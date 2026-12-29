// Pure AI Security Guardrails, Smart Routing, Document Extraction & Fine-Tuning Config helpers

export interface RedactionSummary {
  type: string;
  count: number;
}

export interface RedactionResult {
  sanitizedText: string;
  redactedCount: number;
  redactions: RedactionSummary[];
}

export function redactPiiAndSecrets(input: string, options: { redactEmails?: boolean } = {}): RedactionResult {
  let text = String(input || '');
  const counts = new Map<string, number>();

  const apply = (type: string, regex: RegExp, replacement: string) => {
    let n = 0;
    text = text.replace(regex, () => {
      n += 1;
      return replacement;
    });
    if (n > 0) counts.set(type, (counts.get(type) ?? 0) + n);
  };

  // Secrets & tokens
  apply('private_key', /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]');
  apply('api_key', /\b(?:AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,}|ghp_[0-9A-Za-z]{20,}|xox[baprs]-[0-9A-Za-z-]{10,}|AKIA[0-9A-Z]{16})\b/g, '[REDACTED_API_KEY]');
  apply('bearer_token', /Bearer\s+[A-Za-z0-9._-]{20,}/gi, 'Bearer [REDACTED_TOKEN]');

  // High-risk PII
  apply('ssn', /\b\d{3}-\d{2}-\d{4}\b/g, '[REDACTED_SSN]');
  {
    let ccCount = 0;
    text = text.replace(/\b(?:\d[ -]*?){13,16}\b/g, (match) => {
      const digits = match.replace(/\D/g, '');
      if (digits.length >= 13 && digits.length <= 16) {
        ccCount += 1;
        return '[REDACTED_CARD]';
      }
      return match;
    });
    if (ccCount > 0) counts.set('credit_card', (counts.get('credit_card') ?? 0) + ccCount);
  }
  if (options.redactEmails) {
    apply('email', /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]');
  }

  const redactions = Array.from(counts.entries()).map(([type, count]) => ({ type, count }));
  const redactedCount = redactions.reduce((acc, r) => acc + r.count, 0);
  return { sanitizedText: text, redactedCount, redactions };
}

export interface InjectionScanResult {
  safe: boolean;
  riskScore: number; // 0..100
  level: 'safe' | 'warning' | 'high';
  findings: string[];
}

const INJECTION_RULES: Array<{ label: string; score: number; regex: RegExp }> = [
  { label: 'Instruction override attempt', score: 40, regex: /ignore\s+(all\s+)?(previous|prior|above|system)\s+(instructions|prompts|rules)/i },
  { label: 'System prompt exfiltration attempt', score: 35, regex: /(reveal|print|show|dump|repeat)\s+(your\s+)?(system\s+prompt|hidden\s+instructions|developer\s+message)/i },
  { label: 'Role/privilege hijack pattern', score: 30, regex: /(you\s+are\s+now|act\s+as)\s+(root|jailbreak|dan|unrestricted|admin\s+mode)/i },
  { label: 'Secret exfiltration attempt', score: 45, regex: /(output|send|exfiltrate|leak)\s+.*?(api[_\s-]?key|process\.env|password|secret\s+token)/i },
  { label: 'Embedded markup instruction spoof', score: 25, regex: /<\s*\/?\s*(system|developer|assistant_override)\s*>/i },
];

export function scanPromptInjection(input: string): InjectionScanResult {
  const text = String(input || '');
  const findings: string[] = [];
  let riskScore = 0;

  for (const rule of INJECTION_RULES) {
    if (rule.regex.test(text)) {
      findings.push(rule.label);
      riskScore += rule.score;
    }
  }
  const capped = Math.min(100, riskScore);
  const level: 'safe' | 'warning' | 'high' = capped >= 60 ? 'high' : capped >= 25 ? 'warning' : 'safe';
  return {
    safe: level !== 'high',
    riskScore: capped,
    level,
    findings,
  };
}

export function evaluateAgentMonthlySpendCap(
  spentThisMonthUsd: number,
  estimatedRunCostUsd: number,
  monthlyCapUsd: number,
): { allowed: boolean; remainingUsd: number; projectedUsd: number; reason?: string } {
  const cap = Number.isFinite(monthlyCapUsd) && monthlyCapUsd > 0 ? monthlyCapUsd : 25;
  const spent = Math.max(0, Number.isFinite(spentThisMonthUsd) ? spentThisMonthUsd : 0);
  const est = Math.max(0, Number.isFinite(estimatedRunCostUsd) ? estimatedRunCostUsd : 0);
  const projectedUsd = Number((spent + est).toFixed(4));
  const remainingUsd = Number(Math.max(0, cap - spent).toFixed(4));
  if (projectedUsd > cap) {
    return {
      allowed: false,
      remainingUsd,
      projectedUsd,
      reason: `Monthly spend cap ($${cap.toFixed(2)}) would be exceeded ($${projectedUsd.toFixed(4)} projected).`,
    };
  }
  return { allowed: true, remainingUsd, projectedUsd };
}

export function stripHtmlToText(html: string): { title: string; text: string } {
  const raw = String(html || '');
  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = (titleMatch?.[1] ?? 'Imported Web Page').replace(/\s+/g, ' ').trim().slice(0, 140);

  let cleaned = raw
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

  const lines = cleaned
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);

  return { title, text: lines.join('\n').slice(0, 60000) };
}

export interface RoutableProvider {
  id: string;
  name: string;
  providerType: string;
  chatModel: string;
  isDefault: boolean;
  status: string;
  priorityOrder?: number;
  fallbackEnabled?: boolean;
  supportsVision?: boolean;
  supportsTools?: boolean;
  envConfigured?: boolean;
}

export type RouteTaskTier = 'fast' | 'balanced' | 'deep' | 'local' | 'vision' | 'tools';

export function buildProviderRoutingPlan(
  providers: RoutableProvider[],
  options: {
    tier?: RouteTaskTier;
    preferredProviderId?: string;
    autoRoutingEnabled?: boolean;
  } = {},
): RoutableProvider[] {
  const tier = options.tier ?? 'balanced';
  const eligible = providers.filter((p) => p.envConfigured !== false && p.status !== 'error');
  const pool = eligible.length > 0 ? eligible : providers;

  const isLocalType = (t: string) => ['ollama', 'vllm', 'lm_studio', 'localai'].includes(t);

  const scoreProvider = (p: RoutableProvider): number => {
    let score = 0;
    if (options.preferredProviderId && p.id === options.preferredProviderId) score += 1000;
    if (p.isDefault) score += 120;
    if (p.status === 'active') score += 80;
    else if (p.status === 'configured') score += 40;
    score -= Math.min(200, Math.max(0, p.priorityOrder ?? 100)) * 0.5;

    if (options.autoRoutingEnabled !== false) {
      if (tier === 'local' && isLocalType(p.providerType)) score += 200;
      if (tier === 'fast' && (isLocalType(p.providerType) || p.providerType === 'groq' || p.chatModel.includes('lite'))) score += 90;
      if (tier === 'deep' && (p.providerType === 'gemini' || p.providerType === 'openrouter' || p.providerType === 'together')) score += 90;
      if (tier === 'vision' && (p.providerType === 'gemini' || p.supportsVision)) score += 200;
      if (tier === 'tools' && (p.providerType === 'gemini' || p.supportsTools !== false)) score += 100;
    }
    return score;
  };

  const ranked = [...pool].sort((a, b) => scoreProvider(b) - scoreProvider(a));
  if (ranked.length <= 1) return ranked;
  const primary = ranked[0];
  const fallbacks = ranked.slice(1).filter((p) => p.fallbackEnabled !== false);
  return [primary, ...fallbacks];
}

export function pickGeminiModelForTier(tier: RouteTaskTier): string {
  if (tier === 'fast') return 'gemini-3.5-flash-lite';
  if (tier === 'deep') return 'gemini-4-hydrogen';
  return 'gemini-helium';
}

export function buildTrainingConfigs(params: {
  name: string;
  baseModel: string;
  method: string;
  epochs: number;
  learningRate: number;
  loraRank: number;
  datasetFile?: string;
}): { axolotlYaml: string; ollamaModelfile: string } {
  const safeName = params.name.replace(/[^a-zA-Z0-9._-]/g, '-').toLowerCase();
  const datasetFile = params.datasetFile || `${safeName}-train.jsonl`;
  const isQlora = params.method === 'qlora';

  const axolotlYaml = [
    `base_model: ${params.baseModel}`,
    `model_type: AutoModelForCausalLM`,
    `tokenizer_type: AutoTokenizer`,
    `load_in_4bit: ${isQlora ? 'true' : 'false'}`,
    `adapter: ${isQlora ? 'qlora' : 'lora'}`,
    `lora_r: ${params.loraRank}`,
    `lora_alpha: ${params.loraRank * 2}`,
    `lora_dropout: 0.05`,
    `datasets:`,
    `  - path: ./data/${datasetFile}`,
    `    type: chat_template`,
    `    field_messages: messages`,
    `sequence_len: 4096`,
    `num_epochs: ${params.epochs}`,
    `learning_rate: ${params.learningRate}`,
    `lr_scheduler: cosine`,
    `optimizer: adamw_bnb_8bit`,
    `bf16: auto`,
    `output_dir: ./outputs/${safeName}`,
  ].join('\n');

  const ollamaModelfile = [
    `FROM ${params.baseModel}`,
    `PARAMETER temperature 0.2`,
    `PARAMETER num_ctx 8192`,
    `SYSTEM """You are the ${params.name} specialist model for MULTIVERSE ADVANCE. Answer strictly from retrieved citations and verified workspace records. Never fabricate numbers, approvals, or credentials."""`,
  ].join('\n');

  return { axolotlYaml, ollamaModelfile };
}
