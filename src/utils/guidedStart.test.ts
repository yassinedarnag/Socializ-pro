import assert from 'node:assert/strict';
import test from 'node:test';
import { firstPostText, guideSteps, nextGuideStep, withPageLink } from './guidedStart.ts';

test('guided start: steps follow the real records', () => {
  const none = { brandSaved: false, pages: [], posts: [], links: {} };
  assert.deepEqual(guideSteps(none), { brand: false, page: false, post: false });
  const post = (status: string, platform = 'LinkedIn', live = false) => guideSteps({ ...none, posts: [{ status, platform }], links: live ? { LinkedIn: 'live' } : {} }).post;
  assert.deepEqual([post('draft'), post('scheduled'), post('published', 'Facebook')], [false, false, true]);
  assert.deepEqual([post('scheduled', 'LinkedIn', true), post('scheduled', 'Facebook', true), post('failed', 'LinkedIn', true)], [true, false, false]);
  assert.deepEqual([guideSteps({ ...none, pages: [{ live: false }] }).page, guideSteps({ ...none, pages: [{ live: false }, { live: true }] }).page], [false, true]);
});

test('guided start: the next step, with steps skipped for now', () => {
  const steps = { brand: true, page: false, post: false };
  assert.equal(nextGuideStep(steps, []), 'page');
  assert.equal(nextGuideStep(steps, ['page']), 'post');
  assert.equal(nextGuideStep(steps, ['page', 'post']), null);
});

test('guided start: the first post uses only what the customer told us', () => {
  assert.equal(firstPostText({ businessName: 'Olga Shop', primaryOffer: 'Fresh bread', targetAudience: '' }), 'Hello from Olga Shop!\n\nWhat we offer: Fresh bread\n\nDo you have a question? Write to us.');
  assert.equal(firstPostText({ businessName: 'Olga Shop', primaryOffer: '', targetAudience: '' }), 'Hello from Olga Shop!\n\nDo you have a question? Write to us.');
  assert.deepEqual([withPageLink('Hi', null), withPageLink('Hi', 'https://a.example/p/x')], ['Hi', 'Hi\n\nFind out more: https://a.example/p/x']);
});
