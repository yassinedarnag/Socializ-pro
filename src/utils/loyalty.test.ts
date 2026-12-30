import assert from 'node:assert/strict';
import test from 'node:test';
import { computeRetentionMonth, computeRhythms, parseProgram, pointsFor, renderLoyaltyCard, type Sale } from './loyalty.ts';

const sale = (clientId: string | null, occurredOn: string, amountUsd = 10, kind = 'sale'): Sale => ({ clientId, occurredOn, amountUsd, kind });
const reward = (over = {}) => ({ id: 'rwd-coffee', name: ' Free  coffee ', points: 100, costUsd: '', ...over });
const program = (over = {}) => parseProgram({ pointsPerUsd: 1, startedOn: '2026-01-01', rewards: [reward()], ...over }, '2026-06-30');

test('a program accepts only complete and sensible rules', () => {
  assert.deepEqual(program(), { enabled: true, pointsPerUsd: 1, startedOn: '2026-01-01', rewards: [{ id: 'rwd-coffee', name: 'Free coffee', points: 100, costUsd: null }] });
  for (const bad of [{ pointsPerUsd: 0 }, { pointsPerUsd: 'x' }, { startedOn: '2026-07-01' }, { startedOn: '2026-02-30' }, { startedOn: '2026-99-99' }, { rewards: [] }, { rewards: [reward({ points: 1.5 })] }, { rewards: [reward({ name: '' })] }, { rewards: [reward({ costUsd: -1 })] }, { rewards: [reward(), reward()] }]) {
    assert.throws(() => program(bad), (e: any) => e.statusCode === 400, JSON.stringify(bad));
  }
  assert.deepEqual(program({ rewards: [reward({ points: 300 }), reward({ id: 'rwd-cake' })] }).rewards.map((r) => r.points), [100, 300]);
});

test('points are whole, without rounding errors', () => {
  assert.deepEqual([pointsFor(0.29, 100), pointsFor(19.99, 1), pointsFor(0.5, 1), pointsFor(1000, 0.1)], [29, 19, 0, 100]);
});

test('late depends on the usual rhythm of each customer', () => {
  const rows = computeRhythms(
    [
      sale('weekly', '2026-06-01'), sale('weekly', '2026-06-08'), sale('weekly', '2026-06-08'), sale('weekly', '2026-06-15'),
      sale('yearly', '2023-06-01'), sale('yearly', '2024-06-01'), sale('yearly', '2025-06-01'),
      sale('once', '2026-05-20'), sale('gone', '2024-01-01'), sale('quiet', '2026-03-01'),
      sale('refunded', '2026-06-29', 5, 'refund'), sale(null, '2026-06-29'),
    ],
    '2026-06-30',
  );
  const of = (id: string) => rows.find((r) => r.clientId === id)!;
  assert.deepEqual([of('weekly').purchases, of('weekly').usualGapDays, of('weekly').status, of('weekly').revenueUsd], [3, 7, 'late', 40]);
  assert.equal(of('yearly').status, 'on_track');
  assert.deepEqual([of('once').status, of('once').usualGapDays, of('quiet').status, of('gone').status], ['on_track', null, 'late', 'inactive']);
  assert.equal(of('refunded'), undefined, 'a refund alone is not a purchase');
});

test('returning means an earlier purchase on another day', () => {
  const r = computeRetentionMonth([sale('a', '2026-05-01'), sale('a', '2026-06-02', 50), sale('a', '2026-06-03', 20, 'refund'), sale('b', '2026-06-04'), sale('b', '2026-06-04'), sale(null, '2026-06-05')], '2026-06');
  assert.deepEqual(r, { buyers: 2, returning: 1, returningRevenueUsd: 30, unlinkedSales: 1 });
});

test('the points card shows typed text as text', () => {
  const html = renderLoyaltyCard({ nonce: 'n', businessName: '<b>Shop</b>', color: 'x', firstName: '<i>', points: -5, rewards: [{ id: 'r', name: '"><script>', points: 10, costUsd: 3 }] });
  assert.ok(!/<b>|<i>|<script/.test(html) && html.includes('>0<') && html.includes('10 to go') && !html.includes('$3'));
});
