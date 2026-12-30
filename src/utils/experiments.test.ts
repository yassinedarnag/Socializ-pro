import assert from 'node:assert/strict';
import test from 'node:test';
import { changedParts, decide, findTestAdvice, mergeVersion, planTest, testIdeas, visitsNeeded, type TestResult } from './experiments.ts';
import { parsePageContent } from './landingPage.ts';

const c = (visits: number, requests: number) => ({ visits, requests });

/** Repeatable random numbers (mulberry32). */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

test('visits needed: textbook values, and more for smaller improvements', () => {
  assert.ok(Math.abs(visitsNeeded(0.05, 50) - 1471) <= 2, String(visitsNeeded(0.05, 50)));
  assert.ok(Math.abs(visitsNeeded(0.1, 20) - 3841) <= 3, String(visitsNeeded(0.1, 20)));
  assert.ok(visitsNeeded(0.05, 20) > visitsNeeded(0.05, 50) && visitsNeeded(0.05, 50) > visitsNeeded(0.05, 100));
  for (const rate of [0, 1, 0.45]) assert.ok(Number.isFinite(visitsNeeded(rate, 100)) && visitsNeeded(rate, 100) > 0);
});

test('simulated tests: luck rarely wins, and real improvements are usually found', () => {
  const rnd = random(7);
  const draw = (n: number, p: number) => { let x = 0; for (let i = 0; i < n; i++) if (rnd() < p) x += 1; return c(n, x); };
  const share = (pa: number, pb: number, outcome: string, runs = 1500) => {
    const n = visitsNeeded(pa, 50);
    let hits = 0;
    for (let i = 0; i < runs; i++) if (decide(draw(n, pa), draw(n, pb)).outcome === outcome) hits += 1;
    return hits / runs;
  };
  const luck = share(0.1, 0.1, 'a') + share(0.1, 0.1, 'b');
  assert.ok(luck > 0.03 && luck < 0.07, `false winners: ${luck}`);
  const found = share(0.1, 0.15, 'b');
  assert.ok(found > 0.77 && found < 0.84, `found: ${found}`);
});

test('results say no more than the numbers do', () => {
  const better = decide(c(700, 28), c(702, 56));
  assert.equal(better.outcome, 'b');
  assert.ok(better.range![0] > 0 && better.range![1] > better.range![0]);
  assert.equal(decide(c(702, 56), c(700, 28)).outcome, 'a');
  assert.equal(decide(c(700, 30), c(700, 34)).outcome, 'unclear');
  assert.equal(decide(c(100, 0), c(100, 9)).outcome, 'unclear', 'too few requests');
  assert.equal(decide(c(100, 0), c(100, 0)).outcome, 'unclear');
  assert.equal(decide(c(50, 50), c(50, 50)).outcome, 'unclear');
  assert.deepEqual(decide(c(1000, 20), c(700, 60)), { outcome: 'uneven', a: c(1000, 20), b: c(700, 60), range: null });
  assert.equal(decide(c(0, 0), c(10, 2)).outcome, 'uneven');
});

test('the plan uses own numbers when there are enough, and says when it assumes', () => {
  const own = planTest(c(400, 40), 50);
  assert.deepEqual([own.source, own.baseRate, own.days[50]], ['history', 0.1, Math.ceil((own.perVersion[50] * 2) / 50)]);
  assert.equal(planTest(c(400, 40), 100_000).days[100], 7, 'never less than a week');
  const fresh = planTest(c(20, 9), 0);
  assert.deepEqual([fresh.source, fresh.baseRate, fresh.days[50]], ['assumed', 0.05, null]);
});

test('version B changes only what visitors see before they decide', () => {
  const a = parsePageContent({ headline: 'A', ctaLabel: 'Go', privacyUrl: 'https://a.test/', seoTitle: 'Title', inSearch: true, askNews: true, imageId: `img-${'a'.repeat(32)}`, imageAlt: 'x' });
  const b = mergeVersion(a, parsePageContent({ headline: 'B', ctaLabel: 'Go', seoTitle: 'Other', inSearch: false, thanksText: 'Hi' }));
  assert.deepEqual([b.headline, b.seoTitle, b.inSearch, b.privacyUrl, b.askNews, b.imageId, b.thanksText], ['B', 'Title', true, 'https://a.test/', true, undefined, '']);
  assert.deepEqual(changedParts(a, b), ['Headline', 'Picture']);
  assert.deepEqual(changedParts(a, mergeVersion(a, a)), []);
  assert.deepEqual(changedParts(parsePageContent({}), { ...parsePageContent({}), showReviews: undefined }), []);
  assert.ok(testIdeas(a).length >= 3);
});

test('advice: use a winner, or test a page with enough visitors', () => {
  const win: TestResult = { outcome: 'b', a: c(700, 28), b: c(702, 56), range: [1, 6] };
  const t = { id: 't2', pageId: 'p1', pageName: 'Roses', status: 'finished', result: win, appliedAt: null, pageChanged: false };
  const busy = { id: 'p2', name: 'Tulips', plan: planTest(c(4000, 400), 200) };
  const quiet = { id: 'p3', name: 'Quiet', plan: planTest(c(9, 0), 0.1) };
  assert.deepEqual(findTestAdvice({ tests: [t], pages: [busy, quiet] }).map((f) => f.key), ['experiment:use:t2', 'experiment:start:p2']);
  for (const other of [{ ...t, appliedAt: new Date() }, { ...t, pageChanged: true }]) assert.deepEqual(findTestAdvice({ tests: [other], pages: [] }), []);
  assert.deepEqual(findTestAdvice({ tests: [{ ...t, id: 't3', status: 'draft', result: null }, t], pages: [] }), [], 'a newer test replaces old advice');
});
