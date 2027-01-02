import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMediaPrompt, editSize, isRefusedPrompt, PICTURE_SIZES, VIDEO_SIZES, videoFrames, videoType } from './mediaPrompts.ts';

test('the words of the customer come first, then the style', () => {
  assert.equal(buildMediaPrompt('  A cup of\n coffee ', 'photo', 'picture'), 'A cup of coffee. Realistic photo, natural light, sharp focus.');
  assert.equal(buildMediaPrompt('Steam rises', 'photo', 'video'), 'Steam rises. Realistic video, natural light, sharp focus.');
  assert.equal(buildMediaPrompt('Fresh bread!', 'unknown', 'picture'), 'Fresh bread!');
});

test('plainly unsuitable wishes are refused, ordinary business words are not', () => {
  for (const p of ['a nude woman', 'NSFW picture', 'deepfake of a politician', 'pornographic']) assert.equal(isRefusedPrompt(p), true, p);
  for (const p of ['Essex bakery front', 'a goreng stall', 'six red apples', 'unisex hair salon']) assert.equal(isRefusedPrompt(p), false, p);
});

test('sizes and lengths fit the common open models', () => {
  for (const size of [...Object.values(PICTURE_SIZES), ...Object.values(VIDEO_SIZES)]) for (const side of size.split('x')) assert.equal(Number(side) % 32, 0, size);
  assert.deepEqual([videoFrames(5, 24), videoFrames(3, 24), videoFrames(5, 16)], [121, 73, 81]);
});

test('a changed picture keeps its shape', () => {
  assert.deepEqual([editSize(1200, 800), editSize(800, 1200), editSize(500, 500), editSize(5000, 100)], ['1248x832', '832x1248', '1024x1024', '1776x592']);
});

test('a video is recognised by its content', () => {
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(8)]);
  assert.equal(videoType(mp4), 'video/mp4');
  assert.equal(videoType(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, ...Array(20).fill(0)])), 'video/webm');
  assert.equal(videoType(Buffer.from('<html>not a video</html>')), null);
});
