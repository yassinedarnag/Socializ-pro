export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type ModalityCapabilityKey =
  | 'gemini'
  | 'ollama'
  | 'openai_compat'
  | 'whisper'
  | 'tts'
  | 'image_gen'
  | 'image_edit'
  | 'cutout'
  | 'video_gen'
  | 'music_gen'
  | 'three_d_gen'
  | 'nllb_translate'
  | 'webhook_signing';

export interface ModalityCapabilityStatus {
  key: ModalityCapabilityKey;
  label: string;
  envVar: string;
  configured: boolean;
  openSource: boolean;
}

import type { ServerTools } from '../types/bos.ts';

export interface ServerConfig {
  port: number;
  nodeEnv: string;
  isProduction: boolean;
  logLevel: LogLevel;
  appUrl: string | null;
  jsonBodyLimit: string;
  sessionTtlMs: number;
  rateLimitWindowMs: number;
  /** How many reverse proxies stand in front of the server (0 = none). */
  trustedProxyHops: number;
  schedulerIntervalMs: number;
  shutdownTimeoutMs: number;
  db: {
    host: string | null;
    user: string | null;
    database: string | null;
    hasPassword: boolean;
    maxPoolSize: number;
    connectionTimeoutMs: number;
  };
  capabilities: Record<ModalityCapabilityKey, boolean>;
}

const SAFE_ENV_NAME_RE = /^[A-Z][A-Z0-9_]{1,64}$/;
const VALID_LOG_LEVELS = new Set<LogLevel>(['debug', 'info', 'warn', 'error']);

const CAPABILITY_DEFS: ReadonlyArray<{
  key: ModalityCapabilityKey;
  label: string;
  envVar: string;
  openSource: boolean;
}> = [
  { key: 'gemini', label: 'Gemini Managed API', envVar: 'GEMINI_API_KEY', openSource: false },
  { key: 'ollama', label: 'Ollama Local LLM & Embeddings', envVar: 'OLLAMA_BASE_URL', openSource: true },
  { key: 'openai_compat', label: 'OpenAI-Compatible Gateway (vLLM/Groq/Together)', envVar: 'OPENAI_COMPAT_API_KEY', openSource: true },
  { key: 'whisper', label: 'Whisper Speech-to-Text', envVar: 'WHISPER_BASE_URL', openSource: true },
  { key: 'tts', label: 'Open-Source TTS (Kokoro/LocalAI)', envVar: 'TTS_BASE_URL', openSource: true },
  { key: 'image_gen', label: 'Image Generation (Z-Image/Qwen-Image)', envVar: 'IMAGE_GEN_BASE_URL', openSource: true },
  { key: 'image_edit', label: 'Changing pictures (FLUX.2 klein 4B)', envVar: 'IMAGE_EDIT_BASE_URL', openSource: true },
  { key: 'cutout', label: 'Removing backgrounds (rembg)', envVar: 'CUTOUT_BASE_URL', openSource: true },
  { key: 'video_gen', label: 'Video Generation (Wan 2.2)', envVar: 'VIDEO_GEN_BASE_URL', openSource: true },
  { key: 'music_gen', label: 'Music Generation (ACE-Step)', envVar: 'MUSIC_GEN_BASE_URL', openSource: true },
  { key: 'three_d_gen', label: '3D Asset Generation (TRELLIS/TripoSR)', envVar: 'THREE_D_GEN_BASE_URL', openSource: true },
  { key: 'nllb_translate', label: 'Batch Translation (NLLB-200/LibreTranslate)', envVar: 'NLLB_BASE_URL', openSource: true },
  { key: 'webhook_signing', label: 'HMAC Webhook Signing Secret', envVar: 'WEBHOOK_SIGNING_SECRET', openSource: true },
];

export function isValidEnvVarName(name: string): boolean {
  return SAFE_ENV_NAME_RE.test(name.trim());
}

/**
 * Safely reads an environment variable by validated uppercase identifier.
 * Never logs or returns secrets for client exposure.
 */
export function getEnvSecret(envVarName: string, env: NodeJS.ProcessEnv = process.env): string {
  const trimmed = envVarName.trim();
  if (!isValidEnvVarName(trimmed)) return '';
  return (env[trimmed] ?? '').trim();
}

export function getModalityCapabilityList(env: NodeJS.ProcessEnv = process.env): ModalityCapabilityStatus[] {
  return CAPABILITY_DEFS.map((def) => ({
    ...def,
    configured: Boolean(getEnvSecret(def.envVar, env)),
  }));
}

/** Which media and local-model tools this server can really run. The screens switch off the others. */
export function getServerTools(env: NodeJS.ProcessEnv = process.env): ServerTools {
  const has = (name: string) => Boolean(getEnvSecret(name, env));
  const gemini = has('GEMINI_API_KEY');
  return {
    speech: gemini || has('TTS_BASE_URL'),
    transcribe: gemini || has('WHISPER_BASE_URL'),
    image: has('IMAGE_GEN_BASE_URL'),
    imageEdit: has('IMAGE_EDIT_BASE_URL'),
    cutout: has('CUTOUT_BASE_URL'),
    video: has('VIDEO_GEN_BASE_URL'),
    music: has('MUSIC_GEN_BASE_URL'),
    ollama: has('OLLAMA_BASE_URL'),
  };
}

export function parsePositiveInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return Math.min(parsed, max);
}

export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const nodeEnv = (env.NODE_ENV || 'development').trim();
  const isProduction = nodeEnv === 'production';
  const rawLevel = (env.LOG_LEVEL || (isProduction ? 'info' : 'debug')).trim().toLowerCase() as LogLevel;
  const logLevel: LogLevel = VALID_LOG_LEVELS.has(rawLevel) ? rawLevel : 'info';

  const capList = getModalityCapabilityList(env);
  const capabilities = capList.reduce(
    (acc, item) => {
      acc[item.key] = item.configured;
      return acc;
    },
    {} as Record<ModalityCapabilityKey, boolean>,
  );

  return {
    port: parsePositiveInt(env.PORT, 3000, 1, 65535),
    nodeEnv,
    isProduction,
    logLevel,
    appUrl: env.APP_URL?.trim() || null,
    jsonBodyLimit: '16mb',
    sessionTtlMs: parsePositiveInt(env.SESSION_TTL_HOURS, 24, 1, 720) * 60 * 60 * 1000,
    rateLimitWindowMs: 60_000,
    trustedProxyHops: parsePositiveInt(env.TRUST_PROXY_HOPS, 0, 0, 5),
    schedulerIntervalMs: parsePositiveInt(env.SCHEDULER_INTERVAL_SEC, 60, 15, 3600) * 1000,
    shutdownTimeoutMs: 10_000,
    db: {
      host: env.SQL_HOST?.trim() || null,
      user: env.SQL_USER?.trim() || null,
      database: env.SQL_DB_NAME?.trim() || null,
      hasPassword: Boolean(env.SQL_PASSWORD),
      maxPoolSize: parsePositiveInt(env.SQL_POOL_MAX, 10, 1, 50),
      connectionTimeoutMs: parsePositiveInt(env.SQL_CONNECT_TIMEOUT_MS, 15_000, 1000, 60_000),
    },
    capabilities,
  };
}

/**
 * Returns a secret-free diagnostic snapshot safe to return over authenticated APIs.
 */
export function getSafeConfigDiagnostics(env: NodeJS.ProcessEnv = process.env) {
  const cfg = loadServerConfig(env);
  const modalities = getModalityCapabilityList(env);
  const configuredCount = modalities.filter((m) => m.configured).length;
  const openSourceConfiguredCount = modalities.filter((m) => m.openSource && m.configured).length;
  return {
    nodeEnv: cfg.nodeEnv,
    databaseConfigured: Boolean(cfg.db.host && cfg.db.user && cfg.db.database && cfg.db.hasPassword),
    appUrlConfigured: Boolean(cfg.appUrl),
    logLevel: cfg.logLevel,
    modalities,
    summary: {
      totalCapabilities: modalities.length,
      configuredCount,
      openSourceConfiguredCount,
    },
  };
}

/**
 * Resolves a secret that a workspace asked for by name (AI provider / MCP server settings).
 *
 * Workspaces choose both the variable name and the destination URL, so a name alone must
 * never be enough: the operator has to pair the variable with an exact host, for example
 * TENANT_SECRET_BINDINGS="OPENAI_COMPAT_API_KEY@api.groq.com". Anything else returns ''.
 */
export function getBoundSecret(envVarName: string, destinationUrl: string, env: NodeJS.ProcessEnv = process.env): string {
  const name = (envVarName || '').trim();
  if (!isValidEnvVarName(name)) return '';
  let url: URL;
  try {
    url = new URL(destinationUrl);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:') return '';
  const wanted = `${name}@${url.host.toLowerCase()}`;
  const allowed = (env.TENANT_SECRET_BINDINGS || '').split(',').some((raw) => {
    const [bindName, bindHost] = raw.trim().split('@');
    return Boolean(bindHost) && `${bindName}@${bindHost.toLowerCase()}` === wanted;
  });
  return allowed ? getEnvSecret(name, env) : '';
}

/** Webhook settings may only name dedicated signing secrets, never other server variables. */
export function getWebhookSigningSecret(envVarName: string, env: NodeJS.ProcessEnv = process.env): string {
  const name = (envVarName || '').trim();
  return /^WEBHOOK_SIGNING_[A-Z0-9_]+$/.test(name) ? getEnvSecret(name, env) : '';
}

/** Google accounts are platform owners only when their verified email is listed in OWNER_EMAILS. */
export function isOwnerEmail(email: string | undefined, emailVerified: boolean, env: NodeJS.ProcessEnv = process.env): boolean {
  const wanted = (email || '').trim().toLowerCase();
  if (!wanted || !emailVerified) return false;
  return (env.OWNER_EMAILS || '').split(',').some((e) => e.trim().toLowerCase() === wanted);
}

/** Public base URL used in payment and OAuth redirects. Null when APP_URL is missing or a placeholder. */
export function getPublicAppUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  try {
    const url = new URL((env.APP_URL || '').trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.origin;
  } catch {
    return null;
  }
}
