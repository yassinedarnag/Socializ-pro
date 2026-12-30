import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePageContent, renderLandingPage } from './landingPage.ts';
import { buildSlides, comparePosts, findPictureAdvice, isUnfinished, parseDesign, readPicture } from './pictures.ts';

const text = (s: string) => [...Buffer.from(s, 'latin1')];
const block = (marker: number, data: number[]) => [0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255, ...data];
const frame = (w: number, h: number) => block(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]);
const scan = [...block(0xda, [1, 1, 0, 0, 63, 0]), 1, 2, 0xff, 0, 3, 0xff, 0xd0, 4];
const jpeg = (...parts: number[][]) => Uint8Array.from([0xff, 0xd8, ...parts.flat()]);
const chunk = (type: string, data: number[]) => [0, 0, data.length >> 8, data.length & 255, ...text(type), ...data, 0, 0, 0, 0];
const size = (w: number, h: number) => [0, 0, w >> 8, w & 255, 0, 0, h >> 8, h & 255, 8, 2, 0, 0, 0];
const png = (...parts: number[][]) => Uint8Array.from([...text('\x89PNG\r\n\x1a\n'), ...parts.flat()]);
const has = (bytes: Uint8Array, s: string) => Buffer.from(bytes).includes(s, 0, 'latin1');

test('JPG: size is read, and place, comments and hidden endings are removed', () => {
  const file = readPicture(jpeg(block(0xe0, text('JFIF\0')), block(0xe1, text('Exif GPS 48.85')), block(0xe2, text('ICC_PROFILE\0sRGB')), block(0xe2, text('MPF\0')), block(0xfe, text('my home')), frame(640, 480), scan, scan, [0xff, 0xd9], text('<script>hidden')));
  assert.deepEqual([file.type, file.width, file.height], ['image/jpeg', 640, 480]);
  for (const gone of ['GPS', 'MPF', 'my home', 'script']) assert.ok(!has(file.bytes, gone), gone);
  for (const kept of ['JFIF', 'ICC_PROFILE']) assert.ok(has(file.bytes, kept), kept);
  assert.deepEqual([...file.bytes.slice(-2 - scan.length)], [...scan, 0xff, 0xd9]);
  assert.deepEqual(readPicture(file.bytes).bytes, file.bytes, 'reading it again changes nothing');
});

test('PNG: size is read, and texts are removed', () => {
  const file = readPicture(png(chunk('IHDR', size(300, 200)), chunk('tEXt', text('Author me')), chunk('eXIf', text('GPS')), chunk('tRNS', [1]), chunk('IDAT', [1, 2, 3]), chunk('IEND', []), text('after')));
  assert.deepEqual([file.type, file.width, file.height], ['image/png', 300, 200]);
  for (const gone of ['Author', 'GPS', 'after']) assert.ok(!has(file.bytes, gone), gone);
  assert.ok(has(file.bytes, 'tRNS'));
});

test('anything else is refused, whatever its name says', () => {
  const bad: Array<[Uint8Array, RegExp]> = [
    [Buffer.from('<svg onload="alert(1)"/>'), /Only JPG and PNG/], [Buffer.from('GIF89a'), /Only JPG and PNG/], [new Uint8Array(), /Only JPG and PNG/],
    [jpeg(frame(10, 10), scan), /not a complete/], [jpeg([0xff, 0xd9]), /not a complete/], [jpeg(text('<html>')), /not a complete/], [jpeg([0xff, 0xe1, 0xff, 0xff, 1]), /not a complete/], [jpeg([0xff, 0xe1, 0, 0, 1, 1]), /not a complete/],
    [jpeg(frame(5000, 10), scan, [0xff, 0xd9]), /4096 pixels/], [png(chunk('IDAT', [1])), /not a complete/], [png(chunk('IHDR', size(9000, 1)), chunk('IDAT', [1]), chunk('IEND', [])), /4096 pixels/],
    [png([255, 255, 255, 255, ...text('IHDR'), 0, 0, 0, 0, 0]), /not a complete/], [new Uint8Array(4 * 1024 * 1024), /3 MB/],
  ];
  for (const [bytes, error] of bad) assert.throws(() => readPicture(bytes), error);
});

test('slides without AI use only the words of the customer, and must be finished first', () => {
  const slides = buildSlides({ topic: 'Winter care', businessName: 'Rosé & Co', primaryOffer: '' });
  assert.deepEqual([slides.length, slides[0].headline, slides[0].footer, slides[4].headline], [5, 'Winter care', '@roseco', 'Talk to Rosé & Co']);
  assert.deepEqual(slides.map(isUnfinished), [false, true, true, true, false]);
  assert.ok(isUnfinished({ badge: '', headline: 'Your headline', body: '', footer: '' }));
});

test('designs are checked', () => {
  const design = { size: 'square', color: '#112233', background: '#ffffff', photoId: '../etc', showLogo: true, text: { headline: 'x'.repeat(500), other: 'y' } };
  assert.deepEqual(parseDesign(design), { ...design, photoId: null, text: { badge: '', headline: 'x'.repeat(140), body: '', footer: '' } });
  assert.equal(parseDesign(undefined), null);
  for (const bad of [{ ...design, size: 'toString' }, { ...design, color: 'red' }, 'x']) assert.throws(() => parseDesign(bad), /not complete/);
});

test('advice and results come from the records', () => {
  const id = `img-${'a'.repeat(32)}`;
  assert.deepEqual(findPictureAdvice({ hasLogo: true, livePages: [{ name: 'A', imageId: id, imageAlt: 'Roses' }], upcomingPosts: [{ imageId: id }] }), []);
  const advice = findPictureAdvice({ hasLogo: false, livePages: [{ name: 'A' }, { name: 'B', imageId: id }], upcomingPosts: [{ imageId: null }, { imageId: id }] });
  assert.deepEqual(advice.map((f) => f.key), ['creative:pages', 'creative:posts', 'creative:logo', 'creative:alt']);
  assert.match(advice[1].detail, /^1 of 2 planned posts has no picture/);
  assert.deepEqual(comparePosts([{ hasPicture: true, visits: 3, requests: 1 }, { hasPicture: false, visits: 2, requests: 0 }, { hasPicture: true, visits: 1, requests: 0 }]), { withPicture: { posts: 2, visits: 4, requests: 1 }, without: { posts: 1, visits: 2, requests: 0 } });
});

test('a landing page shows the logo and the picture safely', () => {
  const id = `img-${'b'.repeat(32)}`;
  const view = { slug: 's', url: 'https://app.test/p/s', businessName: 'Rose "R" Shop', color: '#112233', nonce: 'n', visitId: 'v', query: '', countVisit: false, sent: false };
  const content = parsePageContent({ headline: 'Hi', imageId: id, imageAlt: 'A "red" <rose>' });
  const html = renderLandingPage(content, { ...view, logo: { id, width: 10, height: 5 }, image: { id, width: 800, height: 600 } });
  assert.ok(html.includes(`<img src="/media/${id}" alt="A &#34;red&#34; &#60;rose&#62;" width="800" height="600"`));
  assert.ok(html.includes(`content="https://app.test/media/${id}"`) && html.includes('class="logo"') && !html.includes('class="brand"'));
  assert.ok(!renderLandingPage(content, view).includes('<img'), 'a deleted picture is not shown');
  assert.equal(parsePageContent({ imageId: '"><script>' }).imageId, undefined);
});
