import assert from 'node:assert/strict';
import test from 'node:test';
import { describeVoice, EMPTY_VOICE, findAvoided, parseClientLines, parsePersonas, parseProposal, parseVoice } from './brandVoice.ts';

test('a voice is cut to its limits, whoever sent it', () => {
  assert.deepEqual(parseVoice(null), EMPTY_VOICE);
  assert.deepEqual(parseVoice({ words: 'fresh', emojis: 'lots' }), EMPTY_VOICE);
  const v = parseVoice({ words: [' fresh ', 'fresh', '', {}, 7], avoid: Array.from({ length: 50 }, (_, i) => `w${i}`), samples: ['x'.repeat(900)], emojis: 'none' });
  assert.deepEqual(v.words, ['fresh', '7']);
  assert.equal(v.avoid.length, 30);
  assert.equal(v.samples[0]!.length, 600);
  assert.equal(v.emojis, 'none');
  assert.deepEqual(parsePersonas([{ name: '' }, 'x', { name: 'Parents', wants: 'time' }]), [{ name: 'Parents', about: '', wants: 'time', worries: '' }]);
  const p = parseProposal({ businessName: 'A', preferredPlatforms: ['Instagram', 'MySpace'], contentLanguage: 'klingon' });
  assert.deepEqual([p.preferredPlatforms, p.contentLanguage], [['Instagram'], 'en']);
});

test('the voice reaches AI, without numbers of old texts', () => {
  const said = describeVoice({ brandVoice: 'Warm', voiceProfile: { ...EMPTY_VOICE, avoid: ['cheap'], samples: ['Only 49 dirhams!'], emojis: 'none' }, personas: [{ name: 'Parents', about: '', wants: 'time', worries: '' }] });
  assert.match(said, /^Warm\. .*must not appear: cheap.*No emojis.*Parents, wants time/);
  assert.match(said, /Only … dirhams/);
  assert.doesNotMatch(said, /49/);
  assert.equal(describeVoice({ brandVoice: 'Warm' }), 'Warm');
});

test('avoided words are found as whole words, in any language', () => {
  assert.deepEqual(findAvoided('Start today. CHEAP!', ['art', 'cheap', ' ']), ['cheap']);
  assert.deepEqual(findAvoided('عرض رخيص اليوم', ['رخيص', 'رخ']), ['رخيص']);
  assert.deepEqual(findAvoided('100% (free)', ['(free)', 'a.b']), ['(free)']);
});

test('a list of clients: name and website in any order', () => {
  const { clients, problems } = parseClientLines('Atlas Bakery, atlas.ma\nhttps://nour.com; Nour\nwww.solo.com\nOnly Name\n\nA, B, c.com\nA, B\natlas bakery, other.com');
  assert.deepEqual(clients, [
    { name: 'Atlas Bakery', websiteUrl: 'https://atlas.ma' },
    { name: 'Nour', websiteUrl: 'https://nour.com' },
    { name: 'solo', websiteUrl: 'https://www.solo.com' },
    { name: 'Only Name', websiteUrl: '' },
  ]);
  assert.deepEqual(problems, ['A, B, c.com', 'A, B']);
  assert.equal(parseClientLines(Array.from({ length: 22 }, (_, i) => `C${i}`).join('\n')).problems.length, 2);
});
