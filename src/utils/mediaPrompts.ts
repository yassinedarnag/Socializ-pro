/** What customers can choose when a picture or a video is made for them, and what is sent to the model. */
/** picture: from words. edit: changes a picture as told. cutout: removes the background. video: a clip by an AI model. reel: a video from own pictures. */
export const MADE_KINDS = ['picture', 'edit', 'cutout', 'video', 'reel'] as const;
/** upload: a video of the customer, brought into a common format. */
export const MEDIA_KINDS = [...MADE_KINDS, 'upload'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];
/** Ends up in the picture library. The others are video files. */
export const isPictureKind = (kind: string) => kind === 'picture' || kind === 'edit' || kind === 'cutout';

export const CUTOUT_BACKGROUNDS = [
  { id: 'transparent', label: 'Transparent', hint: 'To put it on something else' },
  { id: 'white', label: 'White', hint: 'For shops and marketplaces' },
  { id: 'brand', label: 'My brand color', hint: 'The background color of your brand' },
] as const;
export type CutoutBackground = (typeof CUTOUT_BACKGROUNDS)[number]['id'];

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

export const MEDIA_CREDITS: Record<MediaKind, number> = { picture: 5, edit: 5, cutout: 1, video: 40, reel: 3, upload: 0 };
export const MAX_PROMPT = 600;
export const MAX_WAITING = 3;
export const MAX_VIDEOS = 20;
/** What customers may upload. A minute from a phone is often 60 to 150 MB. */
export const MAX_UPLOAD_BYTES = 200_000_000;
export const MAX_UPLOAD_SECONDS = 120;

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

/** Nearest size the edit model accepts: same shape as the picture, about one megapixel, sides in steps of 16. */
export function editSize(width: number, height: number): string {
  const ratio = Math.min(3, Math.max(1 / 3, width / height));
  const side = (n: number) => Math.round(n / 16) * 16;
  return `${side(1024 * Math.sqrt(ratio))}x${side(1024 / Math.sqrt(ratio))}`;
}

/** Video models work with 8 pictures at a time, plus the first one. */
export const videoFrames = (seconds: number, fps: number) => Math.max(1, Math.round((seconds * fps) / 8)) * 8 + 1;

/** Decides by the content of the file, never by what the server says it is. */
export function videoType(b: Uint8Array): 'video/mp4' | 'video/webm' | null {
  if (b.length > 12 && String.fromCharCode(...b.subarray(4, 8)) === 'ftyp') return 'video/mp4';
  return b.length > 12 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3 ? 'video/webm' : null;
}
