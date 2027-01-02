import assert from 'node:assert/strict';
import test from 'node:test';
import { readPack } from './autopilot.ts';
import { findBestTimes, isDated, localParts, nextAt, planTimes, zonedTime } from './bestTimes.ts';
import { isSensitive, newsSearchUrl, parseFeed, parseNewsSearch, withoutRepeats } from './feeds.ts';
import { guessIntent, splitPasted, templateReply } from './inbox.ts';
import { checkRules, draftKey, isBetter, rate, unknownNumbers, type Standards } from './postQuality.ts';

test('feeds: RSS and Atom, with markup, CDATA and bad links', () => {
  const rss = parseFeed(`<?xml version="1.0"?><rss><channel><title>Bread News</title><item><title><![CDATA[Flour &amp; <b>water</b>]]></title><link>https://a.example/1</link><pubDate>Fri, 01 Jan 2027 10:00:00 GMT</pubDate></item><item><title>Bad</title><link>javascript:alert(1)</link></item></channel></rss>`)!;
  assert.equal(rss.title, 'Bread News');
  assert.deepEqual(rss.items, [{ title: 'Flour & water', url: 'https://a.example/1', publisher: 'Bread News', publishedAt: new Date('2027-01-01T10:00:00Z') }]);
  const atom = parseFeed(`<feed xmlns="http://www.w3.org/2005/Atom"><title>A</title><entry><title type="html">One</title><link rel="self" href="https://a.example/self"/><link rel="alternate" href="https://a.example/one?x=1&amp;y=2"/><updated>2027-01-02T00:00:00Z</updated></entry></feed>`)!;
  assert.equal(atom.items[0].url, 'https://a.example/one?x=1&y=2');
  assert.equal(parseFeed('<html><body>no feed</body></html>'), null);
  const slow = Date.now();
  parseFeed(`<rss><channel>${'<item><title>'.repeat(50_000)}`);
  assert.ok(Date.now() - slow < 2000);
});

test('news search: a question for GDELT and its answer', () => {
  const url = new URL(newsSearchUrl(['bakery', 'wedding cake', 'x'])!);
  assert.equal(url.searchParams.get('query'), '(bakery OR "wedding cake")');
  assert.equal(new URL(newsSearchUrl(['bakery'])!).searchParams.get('query'), 'bakery');
  assert.equal(newsSearchUrl(['']), null);
  assert.deepEqual(parseNewsSearch('{}'), []);
  assert.equal(parseNewsSearch('Please limit requests to one every 5 seconds'), null);
  const [a] = parseNewsSearch(JSON.stringify({ articles: [{ url: 'https://n.example/a', title: 'Bread prices fall , says report', seendate: '20270101T101500Z', domain: 'n.example' }] }))!;
  assert.deepEqual([a.title, a.publishedAt?.toISOString()], ['Bread prices fall, says report', '2027-01-01T10:15:00.000Z']);
  const same = withoutRepeats([{ title: 'Bread prices fall across Morocco', url: 'https://a' }, { title: 'Across Morocco bread prices fall', url: 'https://b' }, { title: 'New ovens for bakers', url: 'https://c' }]);
  assert.deepEqual(same.map((s) => s.url), ['https://a', 'https://c']);
  assert.ok(isSensitive('Three killed in bakery fire') && isSensitive('زلزال قوي') && !isSensitive('Warm bread for a new award'));
});

const S: Standards = { avoid: ['cheap'], emojis: 'none', requiredText: '', facts: 'Cakes from 250 MAD. Open since 1987.', passMark: 70 };
const post = (caption: string) => ({ platform: 'Instagram', caption, hashtags: '#bread' });
test('quality: rules find what must not go out', () => {
  const stops = (c: string, s = S) => checkRules(post(c), s).filter((i) => i.level === 'stop').map((i) => i.text);
  assert.deepEqual(stops('Cakes from 250 MAD since 1987. 3 reasons to come.'), []);
  assert.deepEqual(stops('Now only 199 MAD and 20% off'), ['Numbers that are not in your Brand Kit or the source: 199, 20']);
  assert.deepEqual(stops('Our cheap bread'), ['Your Brand Kit says to avoid: cheap']);
  assert.match(stops('Guaranteed results, risk-free')[0], /promise/);
  assert.match(stops('نتائج مضمونة')[0], /promise/);
  assert.deepEqual(stops('Hello', { ...S, requiredText: 'Ad' }), ['This text has to be in every post: Ad']);
  assert.deepEqual(stops('Hello ad', { ...S, requiredText: 'Ad' }), []);
  assert.equal(checkRules(post('Bread 🍞'), S)[0].level, 'hint');
  assert.deepEqual(unknownNumbers('l3ers dyalek f 7did ta7t 24 x 1,500', '1500'), ['24']);
  assert.deepEqual(unknownNumbers('السعر ٣٠٠ درهم', '300'), []);
});
test('quality: a score only from AI, and a stop weighs more than any score', () => {
  const marks = { parts: { tone: 9, hook: 9, clarity: 9 }, advice: [], broken: [] };
  const good = rate(post('Warm bread every morning'), S, marks);
  assert.deepEqual([good.score, good.verdict, good.key], [90, 'ready', draftKey(post('Warm bread every morning'))]);
  const none = rate(post('Warm bread'), S, null);
  assert.deepEqual([none.score, none.verdict], [null, 'unrated']);
  const bad = rate(post('cheap bread'), S, marks);
  assert.deepEqual([bad.score, bad.verdict], [49, 'stop']);
  assert.equal(rate(post('x'), S, { ...marks, broken: ['Never use slang'] }).verdict, 'stop');
  assert.equal(rate(post('x'), S, { ...marks, parts: { tone: 5, hook: 5, clarity: 5 } }).verdict, 'improve');
  assert.ok(isBetter(none, bad) > 0);
  assert.notEqual(draftKey(post('a')), draftKey(post('b')));
});

test('best times: own visits in the own time zone, otherwise a general start', () => {
  const few = findBestTimes([{ at: new Date(), asked: true }], 'Africa/Casablanca');
  assert.deepEqual([few.source, few.windows[0].visits], ['general', 0]);
  // 40 Tuesdays-ish: every visit at 18:30 UTC on Tuesdays and Thursdays, plus one busy lunch.
  const samples = Array.from({ length: 10 }, (_, w) => [2, 4].flatMap((d) => [0, 1].map(() => ({ at: new Date(Date.UTC(2026, 8, 6 + d + w * 7, 18, 30)), asked: d === 4 })))).flat();
  const t = findBestTimes(samples, 'UTC');
  assert.deepEqual([t.source, t.windows[0].weekday, t.windows[0].hour, t.windows[0].requests], ['own', 4, 17, 20]);
  assert.equal(findBestTimes(samples, 'America/New_York').windows[0].hour, 13);
});
test('times: daylight saving, one post per network and day, nothing in the past', () => {
  assert.equal(zonedTime('2027-01-15', 18, 'Europe/Paris'), '2027-01-15T18:00:00+01:00');
  assert.equal(zonedTime('2027-07-15', 18, 'Europe/Paris'), '2027-07-15T18:00:00+02:00');
  assert.equal(zonedTime('2027-01-15', 6, 'America/New_York'), '2027-01-15T06:00:00-05:00');
  const now = new Date('2027-01-05T12:30:00Z'); // a Tuesday
  assert.equal(localParts(now, 'UTC').weekday, 2);
  const windows = [{ weekday: 2, hour: 12, visits: 0, requests: 0 }, { weekday: 4, hour: 18, visits: 0, requests: 0 }];
  const plan = planTimes([{ id: 'a', platform: 'X' }, { id: 'b', platform: 'X' }, { id: 'c', platform: 'Instagram' }], windows, 'UTC', [{ platform: 'Instagram', day: '2027-01-07' }], now);
  assert.deepEqual([...plan.values()], ['2027-01-07T18:00:00+00:00', '2027-01-12T12:00:00+00:00', '2027-01-12T12:00:00+00:00']);
  assert.equal(nextAt(6, 'UTC', now).toISOString(), '2027-01-06T06:00:00.000Z');
  assert.ok(isDated('Only this weekend') && isDated('20% off') && isDated('عرض رمضان') && !isDated('How we bake our bread'));
});

test('inbox: what people want, in several languages', () => {
  const is = (t: string) => { const g = guessIntent(t); return `${g.intent}${g.urgent ? '!' : ''}`; };
  assert.deepEqual(['How much is the cake?', 'Bonjour, combien coûte la tarte ?', 'بشحال هاد الحلوة؟', 'My order never arrived', 'I got food poisoning, I call my lawyer', 'Earn $500 daily with crypto', 'Merci, magnifique !', 'Hi'].map(is), ['lead', 'lead', 'lead', 'support', 'support!', 'spam', 'feedback', 'other']);
  assert.match(templateReply('Bonjour, combien ?', 'Nadia B', 'lead'), /^Bonjour Nadia,/);
  assert.match(templateReply('بشحال', '@x', 'lead'), /^مرحبا،/);
  assert.equal(templateReply('buy', 'x', 'spam'), '');
  assert.deepEqual(splitPasted('Nadia: How much?\n\nhttps://x.example nice\n\n'), [{ author: 'Nadia', text: 'How much?' }, { author: '', text: 'https://x.example nice' }]);
});

test('pack: only what AI gave, cut to what fits', () => {
  const p = readPack({ posts: [{ platform: 'X', caption: 'a', hashtags: ['#a', '#b'] }, { platform: 'TikTok', caption: 'no' }, null], slides: [{ headline: 'H' }, { body: 'no headline' }], scenes: [{ text: 'T', seconds: 99 }], picture: 5 }, ['X', 'LinkedIn'], '@me');
  assert.deepEqual([p.posts.length, p.posts[0].hashtags, p.slides.length, p.slides[0].footer, p.scenes[0].seconds, p.picture], [1, '#a #b', 1, '@me', 6, '']);
});
