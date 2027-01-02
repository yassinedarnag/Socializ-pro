import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readMetaEvents } from './metaEvents.ts';
import { goesOutAlone, linkOf, readLinks } from './socialAccounts.ts';

test('reads only what it knows, and never fails on strange input', () => {
  for (const x of [null, 5, 'x', [], {}, { object: 'page' }, { object: 'page', entry: 'x' }, { object: 'user', entry: [{ id: '1' }] }, { object: 'instagram', entry: [null, { id: {} }, { id: '1', changes: [null, { field: 'comments' }], messaging: [5, { message: {} }] }] }]) assert.deepEqual(readMetaEvents(x), []);
});

test('comments and messages, without what the business wrote itself', () => {
  const entry = { id: 'P', changes: [{ field: 'feed', value: { item: 'comment', verb: 'edited', comment_id: 'c', message: 'New', from: { id: 'a' } } }, { field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'd', from: { id: 'P' } } }], messaging: [{ sender: { id: 'P' }, message: { mid: 'x' } }, { sender: { id: 'a' }, message: { mid: 'm', is_deleted: true } }] };
  assert.deepEqual(readMetaEvents({ object: 'page', entry: [entry] }), [
    { what: 'changed', network: 'Facebook', account: 'P', id: 'c', text: 'New' },
    { what: 'removed', network: 'Facebook', account: 'P', id: 'm' },
  ]);
});

test('which networks publish by themselves', () => {
  const now = new Date('2027-01-02T00:00:00Z');
  const links = readLinks([{ platform: 'instagram', expiresAt: new Date('2027-03-01') }, { platform: 'facebook', expiresAt: now }, { platform: 'meta_pending', expiresAt: new Date('2027-03-01') }], now);
  assert.deepEqual(links, { Facebook: 'expired', Instagram: 'live' });
  assert.deepEqual([goesOutAlone(links, 'Instagram'), goesOutAlone(links, 'Facebook'), goesOutAlone(links, 'TikTok'), linkOf(links, 'LinkedIn')], [true, false, false, undefined]);
});
