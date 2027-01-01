import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCumulativeDailySeries,
  buildDailyCountSeries,
  holdUntil,
  toDateKey,
} from './timeSeriesHelpers.ts';

describe('utils/timeSeriesHelpers', () => {
  it('extracts YYYY-MM-DD cleanly and rejects invalid values', () => {
    assert.equal(toDateKey('2026-12-30T10:15:00.000Z'), '2026-12-30');
    assert.equal(toDateKey('2026-12-01'), '2026-12-01');
    assert.equal(toDateKey(new Date('2026-11-15T00:00:00Z')), '2026-11-15');
    assert.equal(toDateKey(''), null);
    assert.equal(toDateKey('not-a-date'), null);
    assert.equal(toDateKey(undefined), null);
  });

  it('builds cumulative daily series strictly from real timestamps without fabricating points', () => {
    assert.deepEqual(buildCumulativeDailySeries([]), []);
    assert.deepEqual(buildCumulativeDailySeries(['invalid', null]), []);

    const series = buildCumulativeDailySeries([
      '2026-12-03T12:00:00Z',
      '2026-12-01T08:00:00Z',
      '2026-12-01T14:00:00Z',
      '2026-12-05T09:00:00Z',
    ]);
    assert.deepEqual(series, [
      { date: '2026-12-01', value: 2 },
      { date: '2026-12-03', value: 3 },
      { date: '2026-12-05', value: 4 },
    ]);
  });

  it('builds daily event counts sorted chronologically', () => {
    const counts = buildDailyCountSeries([
      '2026-12-10T01:00:00Z',
      '2026-12-09T09:00:00Z',
      '2026-12-10T18:00:00Z',
    ]);
    assert.deepEqual(counts, [
      { date: '2026-12-09', value: 1 },
      { date: '2026-12-10', value: 2 },
    ]);
  });

  it('counts a day without events as 0 and ends on the day asked for', () => {
    const counts = buildDailyCountSeries(['2026-12-28T10:00:00Z', '2026-12-30T10:00:00Z'], '2027-01-01');
    assert.deepEqual(counts.map((c) => c.value), [1, 0, 1, 0, 0]);
    assert.equal(counts.at(-1)!.date, '2027-01-01');
    assert.deepEqual(buildDailyCountSeries([], '2027-01-01'), []);
  });

  it('keeps a total at its last value until today', () => {
    assert.deepEqual(holdUntil([{ date: '2026-12-01', value: 3 }], '2027-01-01').at(-1), { date: '2027-01-01', value: 3 });
    assert.deepEqual(holdUntil([], '2027-01-01'), []);
  });
});
