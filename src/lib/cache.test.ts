import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TtlLruCache } from './cache.ts';

describe('lib/cache', () => {
  it('stores, retrieves, tracks hits/misses, and supports getOrLoad', async () => {
    const cache = new TtlLruCache<string>({ maxEntries: 10, defaultTtlMs: 5_000 });
    assert.equal(cache.get('missing'), undefined);

    cache.set('k1', 'v1');
    assert.equal(cache.get('k1'), 'v1');

    let loads = 0;
    const loader = async () => {
      loads += 1;
      return 'computed';
    };
    assert.equal(await cache.getOrLoad('k2', loader), 'computed');
    assert.equal(await cache.getOrLoad('k2', loader), 'computed');
    assert.equal(loads, 1);

    const stats = cache.stats();
    assert.equal(stats.size, 2);
    assert.equal(stats.hits, 2);
    assert.equal(stats.misses, 2);
    assert.equal(stats.hitRatePct, 50);
  });

  it('evicts least-recently-used entry when exceeding maxEntries', () => {
    const cache = new TtlLruCache<number>({ maxEntries: 10, defaultTtlMs: 5_000 });
    for (let i = 0; i < 10; i += 1) cache.set(`k${i}`, i);
    // Touch k0 so k1 becomes oldest
    assert.equal(cache.get('k0'), 0);
    cache.set('k10', 10);

    assert.equal(cache.get('k0'), 0);
    assert.equal(cache.get('k1'), undefined);
    assert.equal(cache.get('k10'), 10);
  });

  it('expires entries and invalidates by prefix', async () => {
    const cache = new TtlLruCache<string>({ maxEntries: 20, defaultTtlMs: 100 });
    cache.set('ws:1:a', 'A', 15);
    cache.set('ws:1:b', 'B', 5_000);
    cache.set('ws:2:a', 'C', 5_000);

    await new Promise((r) => setTimeout(r, 30));
    assert.equal(cache.pruneExpired(), 1);
    assert.equal(cache.invalidatePrefix('ws:1:'), 1);
    assert.equal(cache.get('ws:2:a'), 'C');
    assert.equal(cache.delete('ws:2:a'), true);
    assert.equal(cache.delete('ws:2:a'), false);
  });
});
