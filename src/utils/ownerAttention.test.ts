import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reasonsFor, urgency, type AttentionInput } from './ownerAttention.ts';

test('who needs attention, and who does not', () => {
  const now = new Date('2027-01-20T12:00:00Z');
  const at = (days: number) => new Date(now.getTime() + days * 86_400_000);
  const fine: AttentionInput = { income: 'stripe', periodEnd: at(20), cancelsOn: null, joinedAt: at(-10), posts: 3, failedPosts: 0, waitingMessages: 0, ownedByMe: false };
  const kinds = (p: Partial<AttentionInput>) => reasonsFor({ ...fine, ...p }, now).map((r) => r.kind);
  assert.deepEqual(kinds({}), []);
  assert.deepEqual(kinds({ income: 'failed', failedPosts: 2, waitingMessages: 1, posts: 0 }), ['payment_failed', 'message_waiting', 'post_failed', 'never_posted']);
  assert.deepEqual(kinds({ income: 'trial', periodEnd: at(2.5) }), ['trial_ending']);
  assert.deepEqual(kinds({ income: 'trial', periodEnd: at(4) }), []);
  assert.deepEqual(kinds({ cancelsOn: at(5) }), ['plan_ending']);
  assert.deepEqual(kinds({ cancelsOn: at(-1) }), []);
  for (const quiet of [{ joinedAt: at(-1) }, { joinedAt: at(-40) }, { ownedByMe: true }, { income: 'trial_ended' as const }]) assert.deepEqual(kinds({ posts: 0, ...quiet }), []);
  assert.match(reasonsFor({ ...fine, income: 'trial', periodEnd: at(2.5) }, now)[0].text, /in 3 days/);
  assert.match(reasonsFor({ ...fine, income: 'trial', periodEnd: at(0.3) }, now)[0].text, /within a day/);
  assert.ok(urgency(reasonsFor({ ...fine, income: 'failed' }, now)) < urgency(reasonsFor({ ...fine, posts: 0 }, now)));
});
