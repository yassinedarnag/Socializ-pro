import assert from 'node:assert/strict';
import test from 'node:test';
import type { Finding, Section } from './businessIntelligence.ts';
import { buildTodayTasks, sectionOfAction, waitsForApproval, waitsForPosting, type TodayInput } from './todayTasks.ts';

const today = '2026-07-16';
const finding = (key: string, section: Section = 'leads', goalMetric: Finding['goalMetric'] = 'revenue'): Finding => ({ key, goalMetric, title: key, detail: 'x', section });
const input = (over: Partial<TodayInput>): TodayInput => ({ role: 'owner', today, newLeads: [], posts: [], links: {}, findings: [], behind: [], actions: [], ...over });
const keys = (over: Partial<TodayInput>) => buildTodayTasks(input(over)).map((t) => t.key);
const post = (status: string, scheduledFor: string, platform = 'Instagram') => ({ status, scheduledFor, platform });

test('people who wait come first, then own plans, then ideas', () => {
  const tasks = buildTodayTasks(
    input({
      newLeads: [{ name: 'Ann', days: 0 }, { name: 'Bob', days: 3 }],
      posts: [post('failed', today), post('draft', '2026-07-18')],
      findings: [finding('waiting-leads'), finding('failed-posts', 'calendar'), finding('behind:revenue', 'review'), finding('shop:best:x', 'shop'), finding('reviews:low', 'reviews')],
      actions: [{ id: 'a1', findingKey: 'email:open', title: 'Write to your open leads', detail: '', section: 'email' }, { id: 'a2', findingKey: 'waiting-leads', title: 'x', detail: '', section: 'review' }],
    }),
  );
  assert.deepEqual(tasks.map((t) => [t.kind, t.key]), [['now', 'now:leads'], ['now', 'now:reviews'], ['now', 'now:failed'], ['now', 'now:approve'], ['chosen', 'email:open'], ['idea', 'shop:best:x']]);
  assert.deepEqual([tasks[0].title, tasks[0].detail], ['Answer 2 new leads', 'Bob has waited 3 days.']);
  assert.equal(buildTodayTasks(input({ newLeads: [{ name: 'Ann', days: 0 }] }))[0].detail, 'This lead came in today.');
  assert.deepEqual(buildTodayTasks(input({})), []);
});

test('posts: what needs approval, and what must be posted by hand', () => {
  assert.deepEqual(['2026-07-15', '2026-07-16', '2026-07-23', '2026-07-24', ''].map((d) => waitsForApproval(post('draft', d), today)), [false, true, true, false, false]);
  assert.equal(waitsForApproval(post('pending_review', ''), today), true);
  assert.deepEqual(['2026-07-15T09:00', today, '2026-07-17', ''].map((d) => waitsForPosting(post('scheduled', d), today, {})), [true, true, false, false]);
  assert.deepEqual(([{ LinkedIn: 'live' }, { LinkedIn: 'expired' }, {}, { Facebook: 'live' }] as const).map((l) => waitsForPosting(post('scheduled', today, 'LinkedIn'), today, l)), [false, false, true, true]);
  assert.deepEqual(keys({ links: { LinkedIn: 'expired' }, posts: [post('scheduled', '2026-07-20', 'LinkedIn')] }), ['now:linkedin']);
  assert.deepEqual(keys({ links: { LinkedIn: 'expired' } }), [], 'nothing planned, nothing blocked');
});

test('ideas: one per module, goals that are behind first', () => {
  const findings = [finding('seo:page:1', 'seo', 'new_leads'), finding('page:no-visits:1', 'calendar', 'new_leads'), finding('page:no-requests:2', 'pages', 'new_leads'), finding('radar:repeat_sale:1'), finding('radar:stuck_deal:1', 'leads', 'new_customers'), finding('unknown:thing')];
  assert.deepEqual(keys({ findings }), ['radar:stuck_deal:1', 'page:no-requests:2', 'seo:page:1', 'unknown:thing']);
  assert.deepEqual(keys({ findings, behind: ['new_leads'] }).slice(0, 2), ['page:no-requests:2', 'seo:page:1']);
  assert.equal(keys({ findings: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((k) => finding(k)) }).length, 5);
});

test('nobody gets a task their role cannot do', () => {
  const full: Partial<TodayInput> = { newLeads: [{ name: 'Ann', days: 1 }], posts: [post('failed', today), post('draft', today)], findings: [finding('shop:x', 'shop'), finding('page:x', 'pages')], actions: [{ id: 'a', findingKey: 'email:open', title: 't', detail: '', section: 'email' }] };
  assert.deepEqual(keys({ ...full, role: 'viewer' }), []);
  assert.deepEqual(keys({ ...full, role: 'editor' }), ['page:x']);
  assert.equal(keys({ ...full, role: 'manager' }).length, 6);
});

test('a saved action leads to the page that suggested it', () => {
  assert.deepEqual(['email:open', 'radar:stuck_deal:c1', 'whatif:start:p', 'record-sales'].map(sectionOfAction), ['email', 'leads', 'whatif', 'review']);
});
