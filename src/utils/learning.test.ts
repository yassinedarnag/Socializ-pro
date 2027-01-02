import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adviceOf, findLessons, keepsLinks, traitsOf } from './learning.ts';

const post = (caption: string, visits: number, imageId: string | null = null) => ({ caption, visits, imageId, videoId: null });

test('says nothing with too little to compare', () => {
  assert.deepEqual(findLessons([]), { lessons: [], visits: 0, enough: false });
  assert.equal(findLessons(Array.from({ length: 5 }, () => post('Why?', 50))).enough, false);
  assert.equal(findLessons(Array.from({ length: 8 }, () => post('Why?', 1))).enough, false);
});

test('finds what clearly brought more people, and leaves the rest out', () => {
  const r = findLessons([post('Ready for spring?', 20, 'a'), post('Who bakes?\nWe do', 16, 'a'), post('جاهزون؟', 12, 'a'), post('New bread', 4), post('We are open', 2), post('Fresh today', 3)]);
  assert.deepEqual(r.lessons.map((l) => [l.kind, l.value, l.posts, l.average, l.otherPosts, l.otherAverage]), [['hook', 'question', 3, 16, 3, 3], ['visual', 'picture', 3, 16, 3, 3]]);
  assert.equal(adviceOf(r.lessons).length, 2);
  const even = findLessons([...Array.from({ length: 4 }, () => post('Ready?', 10)), ...Array.from({ length: 4 }, () => post('Ready', 9))]);
  assert.deepEqual([even.enough, even.lessons], [true, []]);
});

test('reads traits and protects links', () => {
  assert.deepEqual(traitsOf({ caption: '3 tips', imageId: null, videoId: 'v' }), { hook: 'number', length: 'short', visual: 'video' });
  assert.deepEqual([keepsLinks('Look https://a.com/p/x?post=1', 'New https://a.com/p/x?post=1 now'), keepsLinks('https://a.com', 'gone')], [true, false]);
});
