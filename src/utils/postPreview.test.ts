import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildPostText, checkPost, foldText, postLength, splitPostText } from './postPreview.ts';

const post = (caption: string, over = {}) => ({ caption, hashtags: '', imageId: 'img-1', ...over });

describe('post preview', () => {
  it('counts like the network does', () => {
    assert.equal(postLength('LinkedIn', 'Hi https://example.com/a-very-long-address'), 42);
    assert.equal(postLength('X', 'Hi https://example.com/a-very-long-address'), 26);
    assert.equal(postLength('X', 'Olé “wow” 🌹'), 12);
  });

  it('shows where the text is cut, at a word, and only when something is hidden', () => {
    assert.equal(foldText('Instagram', 'Short.'), null);
    const cut = foldText('Instagram', 'Garden '.repeat(40).trim())!;
    assert.ok(cut.length <= 125 && cut.endsWith('Garden'));
    assert.equal(foldText('LinkedIn', 'a\nb\nc\nd'), 'a\nb\nc');
    assert.equal(foldText('X', 'word '.repeat(50)), null);
    assert.equal(foldText('Instagram', 'x'.repeat(300))!.length, 125);
  });

  it('says what will not work', () => {
    assert.deepEqual(checkPost('X', post('a'.repeat(279), { hashtags: '#b' })), [{ level: 'problem', text: '3 characters too long for X.' }]);
    assert.deepEqual(checkPost('LinkedIn', post('See https://example.com', { imageId: null })), []);
    assert.deepEqual(checkPost('Instagram', post('See https://example.com', { imageId: null })).map((c) => c.level), ['hint', 'hint']);
    assert.match(checkPost('Instagram', post(Array.from({ length: 31 }, (_, i) => `#t${i}`).join(' ')))[0]!.text, /You have 31/);
  });

  it('marks links and hashtags and keeps every character', () => {
    const text = 'New: #été at https://example.com/#top, mail a@b.com';
    const parts = splitPostText(text);
    assert.equal(parts.map((p) => p.text).join(''), text);
    assert.deepEqual(parts.filter((p) => p.mark).map((p) => p.text), ['#été', 'https://example.com/#top,']);
    assert.equal(buildPostText({ caption: ' Hi ', hashtags: '' }), 'Hi');
  });
});

it('a video is enough for networks that need one', () => {
  for (const network of ['Instagram', 'TikTok']) assert.deepEqual(checkPost(network, post('Hi', { imageId: null, videoId: 'med-1' })), []);
  assert.equal(checkPost('TikTok', post('Hi')).length, 1, 'one picture is not what TikTok wants');
});
