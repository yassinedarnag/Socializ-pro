import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFallbackLeadFollowUp,
  buildMonthCalendarGrid,
  computeLeadPipelineSummary,
  computePostStatusSummary,
  sanitizeLeadCaptureInput,
} from './customerWorkspaceEngine.ts';

test('buildMonthCalendarGrid groups scheduled posts by date and isolates unscheduled items', () => {
  const grid = buildMonthCalendarGrid(
    2026,
    11, // December 2026
    [
      { id: 'p1', platform: 'Instagram', caption: 'Launch teaser', status: 'draft', scheduledFor: '2026-12-03' },
      { id: 'p2', platform: 'LinkedIn', caption: 'Case study', status: 'scheduled', scheduledFor: '2026-12-03T09:00:00Z' },
      { id: 'p3', platform: 'TikTok', caption: 'Unscheduled idea', status: 'draft', scheduledFor: '' },
    ],
    '2026-12-30',
  );

  assert.equal(grid.label, 'December 2026');
  assert.equal(grid.cells.length % 7, 0);
  const dec3 = grid.cells.find((c) => c.dateKey === '2026-12-03');
  assert.ok(dec3);
  assert.equal(dec3.inCurrentMonth, true);
  assert.equal(dec3.posts.length, 2);
  const today = grid.cells.find((c) => c.isToday);
  assert.equal(today?.dateKey, '2026-12-30');
  assert.equal(grid.unscheduledPosts.length, 1);
  assert.equal(grid.unscheduledPosts[0].id, 'p3');
});

test('computePostStatusSummary counts draft, scheduled, and published accurately', () => {
  const summary = computePostStatusSummary([
    { id: '1', platform: 'Instagram', caption: 'a', status: 'draft' },
    { id: '2', platform: 'Instagram', caption: 'b', status: 'pending_review' },
    { id: '3', platform: 'LinkedIn', caption: 'c', status: 'scheduled' },
    { id: '4', platform: 'X', caption: 'd', status: 'published' },
  ]);
  assert.deepEqual(summary, { total: 4, draft: 2, scheduled: 1, published: 1, other: 0 });
});

test('computeLeadPipelineSummary aggregates open vs won USD and follow-ups set', () => {
  const summary = computeLeadPipelineSummary([
    { id: 'l1', name: 'A', monthlyValueUsd: 500, status: 'prospect', pipelineStage: 'new_lead', nextAction: 'Call Friday' },
    { id: 'l2', name: 'B', monthlyValueUsd: 1200, status: 'prospect', pipelineStage: 'proposal' },
    { id: 'l3', name: 'C', monthlyValueUsd: 2000, status: 'active', pipelineStage: 'won' },
    { id: 'l4', name: 'D', monthlyValueUsd: 300, status: 'churned', pipelineStage: 'lost' },
  ]);
  assert.equal(summary.totalLeads, 4);
  assert.equal(summary.openPipelineValueUsd, 1700);
  assert.equal(summary.wonValueUsd, 2000);
  assert.equal(summary.followUpsSet, 1);
  assert.equal(summary.stages.find((s) => s.stage === 'won')?.count, 1);
});

test('sanitizeLeadCaptureInput enforces contact validation and flags honeypot bots', () => {
  const missingContact = sanitizeLeadCaptureInput({ name: 'Sara' });
  assert.equal(missingContact.ok, false);

  const badEmail = sanitizeLeadCaptureInput({ name: 'Sara', email: 'not-an-email' });
  assert.equal(badEmail.ok, false);

  const bot = sanitizeLeadCaptureInput({ name: 'Bot', email: 'bot@spam.test', website: 'http://spam.example' });
  assert.equal(bot.ok, true);
  if (bot.ok) assert.equal(bot.isBotTrap, true);

  const valid = sanitizeLeadCaptureInput({
    name: '  Sara Mansouri  ',
    email: 'sara@brand.com',
    phone: '+1 555 0100',
    message: 'Interested in the growth plan.',
    source: 'Instagram',
    utmCampaign: 'winter-launch',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.isBotTrap, false);
    assert.equal(valid.data.name, 'Sara Mansouri');
    assert.equal(valid.data.source, 'Instagram');
  }
});

test('buildFallbackLeadFollowUp adapts copy by channel and stage', () => {
  const emailMsg = buildFallbackLeadFollowUp({
    leadName: 'Sara Mansouri',
    businessName: 'Nova Studio',
    primaryOffer: 'free brand audit',
    channel: 'email',
    stage: 'new_lead',
  });
  assert.match(emailMsg.subject, /Nova Studio/);
  assert.match(emailMsg.message, /Sara/);

  const proposalMsg = buildFallbackLeadFollowUp({
    leadName: 'Karim Benali',
    businessName: 'Nova Studio',
    primaryOffer: 'retainer package',
    channel: 'dm',
    stage: 'proposal',
  });
  assert.match(proposalMsg.message, /proposal/i);
});
