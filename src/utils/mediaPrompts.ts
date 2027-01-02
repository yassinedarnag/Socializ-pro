/** What customers can choose when AI makes a picture or a video, and what is sent to the model. */
export const MEDIA_KINDS = ['picture', 'video'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

export const MEDIA_SHAPES = [
  { id: 'square', label: 'Square', hint: 'Instagram, LinkedIn' },
  { id: 'portrait', label: 'Portrait', hint: 'Stories, Reels, TikTok' },
  { id: 'landscape', label: 'Landscape', hint: 'Website, YouTube' },
] as const;
export type MediaShape = (typeof MEDIA_SHAPES)[number]['id'];

// Sides that the common open models accept: multiples of 32, about one megapixel or 720p.
export const PICTURE_SIZES: Record<MediaShape, string> = { square: '1024x1024', portrait: '896x1152', landscape: '1216x832' };
export const VIDEO_SIZES: Record<MediaShape, string> = { square: '960x960', portrait: '704x1280', landscape: '1280x704' };
export const VIDEO_SECONDS = [3, 5] as const;

export const MEDIA_STYLES = [
  { id: 'photo', label: 'Realistic', words: 'Realistic photo, natural light, sharp focus.' },
  { id: 'product', label: 'Product shot', words: 'Professional product photo, clean background, soft studio light.' },
  { id: 'cinematic', label: 'Cinematic', words: 'Cinematic look, dramatic light, shallow depth of field.' },
  { id: 'illustration', label: 'Illustration', words: 'Modern flat illustration, clean shapes, harmonious colors.' },
  { id: '3d', label: '3D', words: 'High quality 3D render, soft shadows, realistic materials.' },
] as const;
export type MediaStyle = (typeof MEDIA_STYLES)[number]['id'];

export const MEDIA_CREDITS: Record<MediaKind, number> = { picture: 5, video: 40 };
export const MAX_PROMPT = 600;
export const MAX_WAITING = 3;
export const MAX_VIDEOS = 20;

// Open models have no filter of their own. This stops the plain cases; it cannot understand every sentence.
const REFUSED = /\b(nude|nudes|nudity|naked|topless|porn\w*|nsfw|hentai|erotic\w*|sexual\w*|sexy|sex|genital\w*|undress\w*|strip ?tease|fetish\w*|deep ?fakes?|gore|gory|behead\w*|dismember\w*|swastikas?)\b/i;

export const isRefusedPrompt = (prompt: string) => REFUSED.test(prompt.normalize('NFKC'));

/** The customer's words first, because models give the start of a text the most weight. */
export function buildMediaPrompt(prompt: string, style: string, kind: MediaKind): string {
  const look = MEDIA_STYLES.find((s) => s.id === style)?.words ?? '';
  const words = kind === 'video' ? look.replace(/\bphoto\b/, 'video') : look; // "photo" would make a video stand still
  const text = prompt.trim().replace(/\s+/g, ' ');
  return `${text}${/[.!?]$/.test(text) ? '' : '.'} ${words}`.trim();
}

/** Video models work with 8 pictures at a time, plus the first one. */
export const videoFrames = (seconds: number, fps: number) => Math.max(1, Math.round((seconds * fps) / 8)) * 8 + 1;

/** Decides by the content of the file, never by what the server says it is. */
export function videoType(b: Uint8Array): 'video/mp4' | 'video/webm' | null {
  if (b.length > 12 && String.fromCharCode(...b.subarray(4, 8)) === 'ftyp') return 'video/mp4';
  return b.length > 12 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3 ? 'video/webm' : null;
}
