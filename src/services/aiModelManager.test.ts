import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AiModelManager, estimateModelCost, estimateTokenCount } from './aiModelManager.ts';

describe('services/aiModelManager', () => {
  it('transitions circuit breaker closed -> open -> half_open -> closed', () => {
    let now = 1_000_000;
    const mgr = new AiModelManager({
      failureThreshold: 2,
      cooldownMs: 10_000,
      nowFn: () => now,
    });

    assert.equal(mgr.canAttempt('p1'), true);
    mgr.recordFailure('p1', 'Provider One', 'timeout');
    assert.equal(mgr.canAttempt('p1'), true);
    assert.equal(mgr.getSnapshot('p1')?.state, 'closed');

    mgr.recordFailure('p1', 'Provider One', 'HTTP 503');
    assert.equal(mgr.canAttempt('p1'), false);
    assert.equal(mgr.getSnapshot('p1')?.state, 'open');

    // Advance past cooldown -> half_open allows a probe
    now += 10_001;
    assert.equal(mgr.canAttempt('p1'), true);
    assert.equal(mgr.getSnapshot('p1')?.state, 'half_open');

    // Success restores closed state and records latency
    mgr.recordSuccess('p1', 'Provider One', 180);
    const snap = mgr.getSnapshot('p1');
    assert.equal(snap?.state, 'closed');
    assert.equal(snap?.avgLatencyMs, 180);
    assert.equal(snap?.failureCount, 2);
    assert.equal(snap?.successCount, 1);

    assert.equal(mgr.reset('p1'), true);
    assert.equal(mgr.reset('unknown'), false);
  });

  it('re-opens immediately on failure during half_open', () => {
    let now = 5_000;
    const mgr = new AiModelManager({
      failureThreshold: 1,
      cooldownMs: 5_000,
      nowFn: () => now,
    });
    mgr.recordFailure('p2', 'Local vLLM', 'down');
    assert.equal(mgr.getSnapshot('p2')?.state, 'open');
    now += 5_000;
    assert.equal(mgr.getSnapshot('p2')?.state, 'half_open');
    mgr.recordFailure('p2', 'Local vLLM', 'still down');
    assert.equal(mgr.getSnapshot('p2')?.state, 'open');
  });

  it('estimates tokens and differentiates local open-source ($0) from managed models', () => {
    assert.equal(estimateTokenCount(''), 0);
    assert.ok(estimateTokenCount('Hello MULTIVERSE ADVANCE enterprise operating system') >= 6);

    const localCost = estimateModelCost('ollama/llama3.2:latest', 50_000, 10_000);
    assert.equal(localCost.isOpenSourceLocal, true);
    assert.equal(localCost.estimatedTotalCostUsd, 0);

    const heliumCost = estimateModelCost('gemini-helium', 1_000_000, 1_000_000);
    assert.equal(heliumCost.isOpenSourceLocal, false);
    assert.equal(heliumCost.estimatedTotalCostUsd, 9);

    // A model without a listed price has an unknown cost, not a cheap one
    assert.equal(estimateModelCost('llama-3.3-70b-versatile', 1_000_000, 0).estimatedTotalCostUsd, null);
    assert.equal(estimateModelCost('gemini-9-future', 1_000_000, 0).estimatedTotalCostUsd, null);
  });
});
