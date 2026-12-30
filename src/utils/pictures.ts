/** Pictures of a brand: reading files safely, designs made in the studio, and what the records say about their use. */
import type { Finding } from './businessIntelligence.ts';

export const MAX_PICTURES = 200;
export const MAX_FILE_BYTES = 3 * 1024 * 1024;
export const MAX_SMALL_BYTES = 200 * 1024;
export const MAX_TOTAL_BYTES = 150 * 1024 * 1024;
export const MAX_SIDE = 4096;
export const PICTURE_ID_RE = /^img-[a-f0-9]{32}$/;
export const pictureUrl = (id: string, small = false) => `/media/${id}${small ? '/small' : ''}`;

const badRequest = (message: string) => Object.assign(new Error(message), { statusCode: 400 });
const UNREADABLE = 'This file is not a complete JPG or PNG picture.';

export interface PictureFile {
  type: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
  /** The picture without hidden extras: place and camera of a photo, comments, anything after its end. */
  bytes: Uint8Array;
}

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
const join = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

function readJpeg(b: Uint8Array): PictureFile {
  const keep = [b.subarray(0, 2)];
  let width = 0;
  let height = 0;
  let scans = 0;
  let at = 2;
  while (at + 1 < b.length) {
    if (b[at] !== 0xff) throw badRequest(UNREADABLE);
    const marker = b[at + 1];
    if (marker === 0xff) {
      at += 1; // padding
      continue;
    }
    if (marker === 0xd9) {
      if (!width || !height || !scans) break;
      keep.push(b.subarray(at, at + 2));
      return { type: 'image/jpeg', width, height, bytes: join(keep) };
    }
    if (at + 4 > b.length) break;
    const end = at + 2 + b[at + 2] * 256 + b[at + 3];
    if (end < at + 4 || end > b.length) break;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (end < at + 9) break;
      height = b[at + 5] * 256 + b[at + 6];
      width = b[at + 7] * 256 + b[at + 8];
    }
    // Kept: how to show the colours. Left out: every other "APP" block, and comments.
    const isColour = marker === 0xe0 || marker === 0xee || (marker === 0xe2 && ascii(b, at + 4, at + 15) === 'ICC_PROFILE');
    if (isColour || !((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe)) keep.push(b.subarray(at, end));
    at = end;
    if (marker === 0xda) {
      scans += 1;
      while (at + 1 < b.length && !(b[at] === 0xff && b[at + 1] !== 0 && b[at + 1] !== 0xff && !(b[at + 1] >= 0xd0 && b[at + 1] <= 0xd7))) at += 1;
      keep.push(b.subarray(end, at));
    }
  }
  throw badRequest(UNREADABLE);
}

const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'bKGD', 'pHYs']);

function readPng(b: Uint8Array): PictureFile {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const keep = [b.subarray(0, 8)];
  let width = 0;
  let height = 0;
  let hasData = false;
  for (let at = 8; at + 12 <= b.length; ) {
    const end = at + 12 + view.getUint32(at);
    const type = ascii(b, at + 4, at + 8);
    if (end > b.length || (at === 8) !== (type === 'IHDR')) break;
    if (type === 'IHDR') {
      if (end !== at + 25) break;
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
    }
    if (type === 'IDAT') hasData = true;
    if (PNG_KEEP.has(type)) keep.push(b.subarray(at, end));
    if (type === 'IEND') {
      if (!hasData || !width || !height) break;
      return { type: 'image/png', width, height, bytes: join(keep) };
    }
    at = end;
  }
  throw badRequest(UNREADABLE);
}

/** Decides by the content of the file, never by its name. Other kinds (SVG, HTML) could carry scripts. */
export function readPicture(b: Uint8Array, maxBytes = MAX_FILE_BYTES): PictureFile {
  if (b.length > maxBytes) throw badRequest(`This picture is too large (${Math.round(maxBytes / 1024 / 102.4) / 10} MB at most).`);
  const file = b[0] === 0xff && b[1] === 0xd8 ? readJpeg(b) : ascii(b, 0, 8) === '\x89PNG\r\n\x1a\n' ? readPng(b) : null;
  if (!file) throw badRequest('Only JPG and PNG pictures can be saved.');
  if (file.width > MAX_SIDE || file.height > MAX_SIDE) throw badRequest(`This picture is too large (${MAX_SIDE} pixels per side at most).`);
  return file;
}

// ---- designs ----

export const DESIGN_SIZES = {
  square: { label: 'Square (1080 × 1080)', width: 1080, height: 1080 },
  portrait: { label: 'Portrait (1080 × 1350)', width: 1080, height: 1350 },
  landscape: { label: 'Landscape (1200 × 628)', width: 1200, height: 628 },
} as const;
export type DesignSize = keyof typeof DESIGN_SIZES;
export const SLIDE_LIMITS = { badge: 28, headline: 140, body: 280, footer: 40 } as const;
export type SlideText = Record<keyof typeof SLIDE_LIMITS, string>;

/** Everything needed to open a saved graphic again and change it. */
export interface PictureDesign {
  size: DesignSize;
  color: string;
  background: string;
  photoId: string | null;
  showLogo: boolean;
  text: SlideText;
}

export const isColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);

export function parseSlideText(raw: unknown): SlideText {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const text = (key: keyof SlideText) => (typeof r[key] === 'string' ? (r[key] as string).trim().slice(0, SLIDE_LIMITS[key]) : '');
  return { badge: text('badge'), headline: text('headline'), body: text('body'), footer: text('footer') };
}

export function parseDesign(raw: unknown): PictureDesign | null {
  if (raw === undefined || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof raw !== 'object' || !Object.hasOwn(DESIGN_SIZES, String(r.size)) || !isColor(r.color) || !isColor(r.background)) throw badRequest('This design is not complete.');
  const photoId = typeof r.photoId === 'string' && PICTURE_ID_RE.test(r.photoId) ? r.photoId : null;
  return { size: r.size as DesignSize, color: r.color, background: r.background, photoId, showLogo: r.showLogo === true, text: parseSlideText(r.text) };
}

/**
 * A starting point without AI. It uses only the customer's own words: the middle slides say what to
 * write there, because we cannot know it.
 */
export function buildSlides(input: { topic: string; businessName: string; primaryOffer: string }): SlideText[] {
  const handle = `@${input.businessName.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '') || 'yourbrand'}`;
  const slides = [
    { badge: 'Swipe', headline: input.topic, body: '', footer: handle },
    ...[1, 2, 3].map((n) => ({ badge: `Point ${n}`, headline: `Write point ${n} here`, body: 'Explain it in one or two short sentences.', footer: handle })),
    { badge: 'Next step', headline: input.primaryOffer || `Talk to ${input.businessName}`, body: 'Send us a message.', footer: handle },
  ];
  return slides.map(parseSlideText);
}
export const FIRST_HEADLINE = 'Your headline';
export const isUnfinished = (t: SlideText) => t.headline === FIRST_HEADLINE || /^Write point \d here$/.test(t.headline) || t.body === 'Explain it in one or two short sentences.';

// ---- what the records say ----

export interface PostUse {
  hasPicture: boolean;
  visits: number;
  requests: number;
}
export interface PictureResults {
  withPicture: { posts: number; visits: number; requests: number };
  without: { posts: number; visits: number; requests: number };
}

/** Counts only. With few posts, or posts without a link, this proves nothing, so no conclusion is drawn. */
export function comparePosts(posts: PostUse[]): PictureResults {
  const sum = (list: PostUse[]) => ({ posts: list.length, visits: list.reduce((n, p) => n + p.visits, 0), requests: list.reduce((n, p) => n + p.requests, 0) });
  return { withPicture: sum(posts.filter((p) => p.hasPicture)), without: sum(posts.filter((p) => !p.hasPicture)) };
}

export interface PictureFacts {
  hasLogo: boolean;
  livePages: Array<{ name: string; imageId?: string; imageAlt?: string }>;
  /** Posts planned for today or later that are not published yet. */
  upcomingPosts: Array<{ imageId: string | null }>;
}

const names = (list: Array<{ name: string }>) => `${list.slice(0, 3).map((p) => `"${p.name}"`).join(', ')}${list.length > 3 ? ` and ${list.length - 3} more` : ''}`;

export function findPictureAdvice(f: PictureFacts): Finding[] {
  const out: Finding[] = [];
  const plain = f.livePages.filter((p) => !p.imageId);
  const silent = f.livePages.filter((p) => p.imageId && !p.imageAlt);
  const bare = f.upcomingPosts.filter((p) => !p.imageId).length;
  if (plain.length > 0) out.push({ key: 'creative:pages', goalMetric: 'new_leads', title: 'Show what you offer on your landing pages', detail: `Online without a picture: ${names(plain)}.`, section: 'pages' });
  if (bare > 0) out.push({ key: 'creative:posts', goalMetric: 'new_leads', title: 'Add pictures to your next posts', detail: `${bare} of ${f.upcomingPosts.length} planned posts ${bare === 1 ? 'has' : 'have'} no picture yet.`, section: 'calendar' });
  if (!f.hasLogo) out.push({ key: 'creative:logo', goalMetric: 'new_customers', title: 'Add your logo', detail: 'Your landing pages and graphics show only your name. With a logo, people recognize you.', section: 'brand' });
  if (silent.length > 0) out.push({ key: 'creative:alt', goalMetric: 'new_leads', title: 'Describe the pictures on your landing pages', detail: `No description for people who cannot see the picture: ${names(silent)}.`, section: 'pages' });
  return out;
}
