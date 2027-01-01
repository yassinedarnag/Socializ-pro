import type {
  CircuitState,
  ProviderCircuitSnapshot,
  TokenCostEstimate,
} from '../types/api.ts';
import { estimateTokenCount as ragEstimateTokenCount } from '../utils/ragEngine.ts';

interface CircuitRecord {
  providerId: string;
  providerName: string;
  state: CircuitState;
  consecutiveFailures: number;
  failureCount: number;
  successCount: number;
  totalLatencyMs: number;
  lastFailureAt: number | null;
  lastFailureReason: string | null;
  lastSuccessAt: number | null;
  openedAt: number | null;
}

export interface CircuitBreakerOptions {
  failureThreshold?: number;
  cooldownMs?: number;
  nowFn?: () => number;
}

export interface ModelPricingRate {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
}

/**
 * List prices in USD per million tokens on the paid standard tier, from 1 January 2027.
 * Source: https://aistudio.google.com/docs/pricing. The Gemini 4 Hydrogen price was only confirmed
 * through price comparison sites. Compare this table with the page when a price or model changes.
 * A model that is not listed has an unknown price: its cost is null, never a guess.
 */
const MODEL_PRICES: Readonly<Record<string, ModelPricingRate>> = {
  'gemini-helium': { inputPerMillionUsd: 1.5, outputPerMillionUsd: 7.5 },
  'gemini-4-hydrogen': { inputPerMillionUsd: 1.5, outputPerMillionUsd: 7.5 },
  'gemini-3.5-flash-lite': { inputPerMillionUsd: 0.3, outputPerMillionUsd: 2.5 },
  'gemini-embedding-2': { inputPerMillionUsd: 0.2, outputPerMillionUsd: 0 },
  'gemini-3.5-transcribe': { inputPerMillionUsd: 2, outputPerMillionUsd: 12 },
  'gemini-3.8-flash-tts': { inputPerMillionUsd: 1, outputPerMillionUsd: 18 },
  'gemini-3.8-flash-lite-tts': { inputPerMillionUsd: 1, outputPerMillionUsd: 12 },
};

/** Models on the owner's own Ollama server are named "ollama/…" here and have no price per token. */
const isLocalModel = (model: string) => model.startsWith('ollama/');

export function resolveModelPricing(model: string): ModelPricingRate | null {
  const name = model.trim();
  if (isLocalModel(name)) return { inputPerMillionUsd: 0, outputPerMillionUsd: 0 };
  return MODEL_PRICES[name] ?? null;
}

export function estimateTokenCount(text: string): number {
  if (!text || !text.trim()) return 0;
  return ragEstimateTokenCount(text);
}

export function estimateModelCost(
  model: string,
  inputTokens: number,
  outputTokens: number,
): TokenCostEstimate {
  const safeInput = Math.max(0, Math.round(Number.isFinite(inputTokens) ? inputTokens : 0));
  const safeOutput = Math.max(0, Math.round(Number.isFinite(outputTokens) ? outputTokens : 0));
  const rate = resolveModelPricing(model);
  const total = rate
    ? Math.round(safeInput * rate.inputPerMillionUsd + safeOutput * rate.outputPerMillionUsd) / 1_000_000
    : null;

  return {
    model: model.trim() || 'unknown',
    estimatedInputTokens: safeInput,
    estimatedOutputTokens: safeOutput,
    inputRatePerMillionUsd: rate?.inputPerMillionUsd ?? null,
    outputRatePerMillionUsd: rate?.outputPerMillionUsd ?? null,
    estimatedTotalCostUsd: total,
    isOpenSourceLocal: isLocalModel(model.trim()),
  };
}

/**
 * In-memory provider circuit breaker & latency tracker.
 * Transitions: closed -> open (after failureThreshold consecutive failures)
 *              open -> half_open (after cooldownMs elapses)
 *              half_open -> closed (on success) or open (on failure)
 */
export class AiModelManager {
  private readonly records = new Map<string, CircuitRecord>();
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly nowFn: () => number;

  constructor(options: CircuitBreakerOptions = {}) {
    this.failureThreshold = Math.max(1, Math.floor(options.failureThreshold ?? 3));
    this.cooldownMs = Math.max(1_000, Math.floor(options.cooldownMs ?? 30_000));
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  private getOrCreate(providerId: string, providerName?: string): CircuitRecord {
    const existing = this.records.get(providerId);
    if (existing) {
      if (providerName && providerName.trim()) {
        existing.providerName = providerName.trim();
      }
      return existing;
    }
    const created: CircuitRecord = {
      providerId,
      providerName: providerName?.trim() || providerId,
      state: 'closed',
      consecutiveFailures: 0,
      failureCount: 0,
      successCount: 0,
      totalLatencyMs: 0,
      lastFailureAt: null,
      lastFailureReason: null,
      lastSuccessAt: null,
      openedAt: null,
    };
    this.records.set(providerId, created);
    return created;
  }

  private maybeTransitionToHalfOpen(rec: CircuitRecord): void {
    if (rec.state === 'open' && rec.openedAt !== null) {
      const now = this.nowFn();
      if (now - rec.openedAt >= this.cooldownMs) {
        rec.state = 'half_open';
      }
    }
  }

  canAttempt(providerId: string): boolean {
    const rec = this.records.get(providerId);
    if (!rec) return true;
    this.maybeTransitionToHalfOpen(rec);
    return rec.state !== 'open';
  }

  recordSuccess(providerId: string, providerName: string, latencyMs: number): void {
    const rec = this.getOrCreate(providerId, providerName);
    const safeLatency = Math.max(0, Number.isFinite(latencyMs) ? Math.round(latencyMs) : 0);
    rec.successCount += 1;
    rec.totalLatencyMs += safeLatency;
    rec.consecutiveFailures = 0;
    rec.lastSuccessAt = this.nowFn();
    rec.state = 'closed';
    rec.openedAt = null;
  }

  recordFailure(providerId: string, providerName: string, reason: string): void {
    const rec = this.getOrCreate(providerId, providerName);
    const now = this.nowFn();
    rec.failureCount += 1;
    rec.consecutiveFailures += 1;
    rec.lastFailureAt = now;
    rec.lastFailureReason = reason.trim().slice(0, 300) || 'Provider request failed';

    if (rec.state === 'half_open' || rec.consecutiveFailures >= this.failureThreshold) {
      rec.state = 'open';
      rec.openedAt = now;
    }
  }

  reset(providerId: string): boolean {
    const rec = this.records.get(providerId);
    if (!rec) return false;
    rec.state = 'closed';
    rec.consecutiveFailures = 0;
    rec.openedAt = null;
    rec.lastFailureReason = null;
    return true;
  }

  clearAll(): void {
    this.records.clear();
  }

  private toSnapshot(rec: CircuitRecord): ProviderCircuitSnapshot {
    this.maybeTransitionToHalfOpen(rec);
    const totalRequests = rec.successCount + rec.failureCount;
    const errorRatePct =
      totalRequests > 0 ? Math.round((rec.failureCount / totalRequests) * 1000) / 10 : 0;
    const avgLatencyMs =
      rec.successCount > 0 ? Math.round(rec.totalLatencyMs / rec.successCount) : 0;
    const nextAttemptAt =
      rec.state === 'open' && rec.openedAt !== null
        ? new Date(rec.openedAt + this.cooldownMs).toISOString()
        : null;

    return {
      providerId: rec.providerId,
      providerName: rec.providerName,
      state: rec.state,
      failureCount: rec.failureCount,
      successCount: rec.successCount,
      totalRequests,
      errorRatePct,
      avgLatencyMs,
      lastFailureAt: rec.lastFailureAt ? new Date(rec.lastFailureAt).toISOString() : null,
      lastFailureReason: rec.lastFailureReason,
      lastSuccessAt: rec.lastSuccessAt ? new Date(rec.lastSuccessAt).toISOString() : null,
      nextAttemptAt,
    };
  }

  getSnapshot(providerId: string): ProviderCircuitSnapshot | null {
    const rec = this.records.get(providerId);
    if (!rec) return null;
    return this.toSnapshot(rec);
  }

  getAllSnapshots(): ProviderCircuitSnapshot[] {
    return Array.from(this.records.values())
      .map((rec) => this.toSnapshot(rec))
      .sort((a, b) => a.providerName.localeCompare(b.providerName));
  }
}

export const sharedAiModelManager = new AiModelManager({
  failureThreshold: 3,
  cooldownMs: 30_000,
});
