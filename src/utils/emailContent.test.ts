import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { formatSender, getEmailMode, verifyEmailWebhook } from '../services/emailProvider.ts';
import { findBlockers, isAudience, parseEmailContent, pickAudience, renderAlertConfirm, renderCampaignEmail, renderLeadAlert, shouldStopSending } from './emailContent.ts';

const content = parseEmailContent({ subject: 'Hello\r\nBcc: x@example.com', body: 'Hi {name},\n\n<b>News</b> {points}', ctaLabel: 'Read "more"', pageId: 'page-1' });

test('email text is one line in the subject, and never becomes code in the message', () => {
  assert.equal(content.subject, 'Hello Bcc: x@example.com');
  const mail = renderCampaignEmail(content, { businessName: 'A & B', color: 'red;x', postalAddress: '1 Road\nTown', recipientName: '<i>Ann</i> $& Lee', ctaUrl: 'https://a.example/p/x?a=1&b="2"', points: 1250, unsubscribeUrl: 'https://a.example/e/stop/1' });
  assert.ok(!/<b>|<i>|red;x/.test(mail.html) && mail.html.includes('1 Road<br>Town') && mail.html.includes('A &#38; B'));
  assert.ok(mail.html.includes('b=&#34;2&#34;') && mail.html.includes('/e/stop/1') && mail.text.includes('/e/stop/1'));
  assert.ok(mail.text.startsWith('Hi <i>Ann</i>,'));
  assert.ok(renderCampaignEmail(content, { businessName: 'A', color: '', postalAddress: '', recipientName: ' ', ctaUrl: null, points: 1250, unsubscribeUrl: '#' }).text.startsWith('Hi there,'));
  assert.ok(mail.text.includes('1,250') && mail.html.includes('1,250'));
  assert.throws(() => parseEmailContent({ subject: 'x'.repeat(151) }), /too long/);
});

test('an email with missing parts or links in the text cannot be sent', () => {
  assert.deepEqual(findBlockers(content), []);
  assert.equal(findBlockers(parseEmailContent({})).length, 2);
  assert.match(findBlockers({ ...content, body: 'See https://example.com' })[0], /button/);
  assert.match(findBlockers({ ...content, ctaLabel: '' })[0], /button/);
});

test('audiences count each address once and use only recorded sales', () => {
  const c = (id: string, email: string, stage: string, lastSaleOn: string | null = null) => ({ id, name: id, email, stage, lastSaleOn, points: id === '2' || id === '6' ? 100 : 0, askedForReview: id === '6', bought: id === '1' || id === '5' ? ['rye bread'] : [] });
  const people = [c('1', 'A@x.io', 'new_lead'), c('2', 'a@x.io', 'won', '2026-01-01'), c('3', 'b@x.io', 'lost'), c('4', 'c@x.io', 'proposal'), c('5', 'd@x.io', 'won'), c('6', 'e@x.io', 'won', '2026-06-20')];
  const pick = (a: Parameters<typeof pickAudience>[1]) => pickAudience(people, a, new Date('2026-07-01T00:00:00Z'), 100).map((p) => p.email);
  assert.deepEqual(pick('all'), ['a@x.io', 'b@x.io', 'c@x.io', 'd@x.io', 'e@x.io']);
  assert.deepEqual(pick('open'), ['c@x.io']);
  assert.deepEqual(pick('customers'), ['a@x.io', 'd@x.io', 'e@x.io']);
  assert.deepEqual(pick('reward'), ['a@x.io', 'e@x.io']);
  assert.deepEqual(pickAudience(people, 'reward', new Date()), [], 'no program, no rewards');
  assert.deepEqual(pick('review'), ['a@x.io', 'd@x.io'], 'customers only, and nobody twice');
  assert.deepEqual(pick('bought:Rye bread'), ['a@x.io', 'd@x.io']);
  assert.deepEqual([isAudience('bought:x'), isAudience('bought:'), isAudience('nobody')], [true, false, false]);
  assert.deepEqual(pick('quiet'), ['a@x.io'], 'no recorded sale is unknown, not quiet');
});

test('sending stops when too many emails bounce or are reported', () => {
  assert.equal(shouldStopSending({ sent: 10, bounced: 4, complained: 1 }), false);
  assert.equal(shouldStopSending({ sent: 50, bounced: 5, complained: 0 }), true);
  assert.equal(shouldStopSending({ sent: 1000, bounced: 5, complained: 2 }), false);
  assert.equal(shouldStopSending({ sent: 100, bounced: 0, complained: 2 }), true);
});

test('real sending needs every setting, and the stand-in always wins', () => {
  const live = { APP_URL: 'https://a.example', RESEND_API_KEY: 'k', RESEND_WEBHOOK_SECRET: 's', EMAIL_FROM_ADDRESS: 'news@a.example' };
  assert.equal(getEmailMode({}), 'off');
  assert.equal(getEmailMode(live), 'live');
  for (const key of Object.keys(live)) assert.equal(getEmailMode({ ...live, [key]: '' }), 'off', key);
  assert.equal(getEmailMode({ ...live, EMAIL_PROVIDER: 'test' }), 'test');
  assert.equal(formatSender('Ann "x" <a@b.c>\r\nBcc: y', 'news@a.example'), '"Ann x a@b.c Bcc: y" <news@a.example>');
});

test('delivery reports need a fresh and correct signature', () => {
  const key = crypto.randomBytes(24);
  const now = 1_800_000_000_000;
  const timestamp = String(now / 1000);
  const signature = `v1,${crypto.createHmac('sha256', key).update(`msg_1.${timestamp}.{}`).digest('base64')}`;
  const secret = `whsec_${key.toString('base64')}`;
  const check = (over = {}, body = '{}', at = now, s = secret) => verifyEmailWebhook(body, { id: 'msg_1', timestamp, signature, ...over }, s, at);
  assert.equal(check(), true);
  assert.equal(check({ signature: `v1,AAAA ${signature}` }), true);
  assert.equal(check({}, '{"a":1}'), false);
  assert.equal(check({ id: 'msg_2' }), false);
  assert.equal(check({ signature: '' }), false);
  assert.equal(check({}, '{}', now + 301_000), false);
  assert.equal(check({}, '{}', now, ''), false);
});

test('lead alerts: what a visitor typed stays text, and many messages stay short', () => {
  const item = { isNew: true, name: 'Eve\r\nBcc: x@example.com', email: 'eve@example.com', phone: '', source: 'Web', message: '<script>x</script>\nSecond line' };
  const frame = { businessName: 'A & B', color: '#123456', inboxUrl: 'https://a.example/#open=leads', stopUrl: 'https://a.example/e/alerts/off/1' };
  const one = renderLeadAlert({ ...frame, items: [item] });
  assert.equal(one.subject, 'New lead: Eve Bcc: x@example.com');
  assert.ok(!one.html.includes('<script>') && one.html.includes('Second line') && one.html.includes('/e/alerts/off/1'));
  assert.ok(one.text.includes('You can answer this email') && !one.text.includes('Phone:'));
  assert.equal(renderLeadAlert({ ...frame, items: [{ ...item, name: 'Eve', isNew: false }] }).subject, 'New message: Eve');
  const many = renderLeadAlert({ ...frame, items: Array.from({ length: 14 }, (_, i) => ({ ...item, name: `Person ${i}.` })) });
  assert.equal(many.subject, '14 new messages for A & B');
  assert.ok(many.text.includes('Person 9.') && !many.text.includes('Person 10.') && many.text.includes('And 4 more') && !many.text.includes('You can answer'));
  assert.ok(renderAlertConfirm({ ...frame, confirmUrl: 'https://a.example/c' }).text.includes('https://a.example/c'));
});
