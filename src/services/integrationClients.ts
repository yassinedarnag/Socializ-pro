import crypto from 'node:crypto';
import { getEnvSecret } from '../config/env.ts';
import type { EndpointProbeResult } from '../types/api.ts';
import { validateExternalAiEndpoint } from '../utils/ragEngine.ts';

export interface SafeFetchRetryOptions {
  timeoutMs?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  fetchFn?: typeof fetch;
  allowOperatorEnvHost?: boolean;
}

const RETRYABLE_STATUS_CODES = new Set([429, 502, 503, 504]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function validateOperatorUrl(rawUrl: string): { ok: true; normalizedUrl: string } | { ok: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// or https:// endpoints are allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URLs must not embed credentials.' };
  }
  return { ok: true, normalizedUrl: parsed.toString().replace(/\/+$/, '') };
}

/**
 * Outbound HTTP client with strict URL validation, manual redirect blocking,
 * bounded timeouts, and exponential backoff + jitter for transient failures.
 */
export async function safeFetchWithRetry(
  url: string,
  init: RequestInit = {},
  options: SafeFetchRetryOptions = {},
): Promise<Response> {
  const validation = options.allowOperatorEnvHost
    ? validateOperatorUrl(url)
    : validateExternalAiEndpoint(url);

  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const timeoutMs = Math.max(500, Math.min(60_000, options.timeoutMs ?? 10_000));
  const maxRetries = Math.max(0, Math.min(4, options.maxRetries ?? 2));
  const baseDelayMs = Math.max(50, Math.min(5_000, options.baseDelayMs ?? 250));
  const fetchImpl = options.fetchFn ?? fetch;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const response = await fetchImpl(validation.normalizedUrl, {
        ...init,
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (RETRYABLE_STATUS_CODES.has(response.status) && attempt < maxRetries) {
        const jitter = Math.floor(Math.random() * 100);
        await sleep(baseDelayMs * Math.pow(2, attempt) + jitter);
        continue;
      }

      return response;
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries) {
        const jitter = Math.floor(Math.random() * 100);
        await sleep(baseDelayMs * Math.pow(2, attempt) + jitter);
        continue;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('External request failed after retries.');
}

/**
 * Computes an HMAC-SHA256 webhook signature header (`sha256=<hex>`).
 */
export function signWebhookPayload(rawBody: Buffer | string, secret: string): string {
  const trimmedSecret = secret.trim();
  if (!trimmedSecret) {
    throw new Error('Webhook signing secret must not be empty.');
  }
  const digest = crypto
    .createHmac('sha256', trimmedSecret)
    .update(rawBody)
    .digest('hex');
  return `sha256=${digest}`;
}

/**
 * Constant-time verification of an incoming `sha256=<hex>` webhook signature
 * against the exact raw HTTP request body bytes.
 */
export function verifyWebhookSignature(
  rawBody: Buffer | string,
  providedHeader: string | undefined | null,
  secret: string,
): boolean {
  const trimmedSecret = secret.trim();
  const header = (providedHeader ?? '').trim();
  if (!trimmedSecret || !header) return false;

  const expected = signWebhookPayload(rawBody, trimmedSecret);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(header, 'utf8');

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

interface OpenSourceEndpointDef {
  key: string;
  label: string;
  envVar: string;
  probePath: string;
}

const OPEN_SOURCE_ENDPOINTS: ReadonlyArray<OpenSourceEndpointDef> = [
  { key: 'ollama', label: 'Ollama Local LLM & Embeddings', envVar: 'OLLAMA_BASE_URL', probePath: '/api/tags' },
  { key: 'whisper', label: 'Whisper Speech-to-Text', envVar: 'WHISPER_BASE_URL', probePath: '/health' },
  { key: 'tts', label: 'Open-Source TTS (Kokoro/LocalAI)', envVar: 'TTS_BASE_URL', probePath: '/health' },
  { key: 'image_gen', label: 'Image Generation (Z-Image/Qwen-Image)', envVar: 'IMAGE_GEN_BASE_URL', probePath: '/health' },
  { key: 'image_edit', label: 'Changing pictures (FLUX.2 klein 4B)', envVar: 'IMAGE_EDIT_BASE_URL', probePath: '/health' },
  { key: 'cutout', label: 'Removing backgrounds (rembg)', envVar: 'CUTOUT_BASE_URL', probePath: '/api' },
  { key: 'video_gen', label: 'Video Generation (Wan 2.2)', envVar: 'VIDEO_GEN_BASE_URL', probePath: '/health' },
  { key: 'music_gen', label: 'Music Generation (ACE-Step)', envVar: 'MUSIC_GEN_BASE_URL', probePath: '/health' },
  { key: 'three_d_gen', label: '3D Generation (TRELLIS/TripoSR)', envVar: 'THREE_D_GEN_BASE_URL', probePath: '/health' },
  { key: 'nllb_translate', label: 'Batch Translation (NLLB-200)', envVar: 'NLLB_BASE_URL', probePath: '/languages' },
];

/**
 * Probes server-configured open-source AI endpoints without exposing URLs or secrets.
 */
export async function probeOpenSourceEndpoints(
  env: NodeJS.ProcessEnv = process.env,
  fetchFn: typeof fetch = fetch,
  timeoutMs = 3_000,
): Promise<EndpointProbeResult[]> {
  const results = await Promise.all(
    OPEN_SOURCE_ENDPOINTS.map(async (def): Promise<EndpointProbeResult> => {
      const rawUrl = getEnvSecret(def.envVar, env);
      if (!rawUrl) {
        return {
          key: def.key,
          label: def.label,
          envVar: def.envVar,
          configured: false,
          reachable: false,
          statusCode: null,
          latencyMs: null,
          message: 'Not configured in server environment.',
        };
      }

      const check = validateOperatorUrl(rawUrl);
      if (!check.ok) {
        return {
          key: def.key,
          label: def.label,
          envVar: def.envVar,
          configured: true,
          reachable: false,
          statusCode: null,
          latencyMs: null,
          message: check.error,
        };
      }

      const targetUrl = `${check.normalizedUrl}${def.probePath}`;
      const start = Date.now();
      try {
        const res = await fetchFn(targetUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(timeoutMs),
        });
        const latencyMs = Date.now() - start;
        // 2xx, 3xx, or 401/404 still confirm the host/service responded on the port
        const reachable = res.status < 500;
        return {
          key: def.key,
          label: def.label,
          envVar: def.envVar,
          configured: true,
          reachable,
          statusCode: res.status,
          latencyMs,
          message: reachable
            ? res.ok
              ? `Healthy (HTTP ${res.status})`
              : `Host reachable (HTTP ${res.status} on ${def.probePath})`
            : `Service error (HTTP ${res.status})`,
        };
      } catch (err) {
        return {
          key: def.key,
          label: def.label,
          envVar: def.envVar,
          configured: true,
          reachable: false,
          statusCode: null,
          latencyMs: Date.now() - start,
          message: err instanceof Error ? err.message.slice(0, 140) : 'Endpoint unreachable',
        };
      }
    }),
  );

  return results;
}
