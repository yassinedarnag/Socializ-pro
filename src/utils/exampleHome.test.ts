import assert from 'node:assert/strict';
import { it } from 'node:test';
import { exampleHome } from './exampleHome.ts';

it('the example adds up and ends with the current month', () => {
  const e = exampleHome('2027-02');
  assert.deepEqual(e.trend.revenue.map((p) => p.ym), ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02']);
  for (const m of e.metrics) {
    const line = e.trend[m.key as keyof typeof e.trend];
    assert.deepEqual([line.at(-1)!.value, line.at(-1)!.open, line.at(-2)!.open], [m.value, true, false]);
    assert.ok(m.sameDaysBefore! <= line.at(-2)!.value!, 'part of last month is not more than all of it');
  }
  assert.equal(e.leadSources.reduce((n, s) => n + s.value, 0), e.trend.new_leads.at(-1)!.value);
});
