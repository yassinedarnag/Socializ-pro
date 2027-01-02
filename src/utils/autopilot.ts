/** Shapes and limits of the AI autopilot, shared by the server and the screens. */
import { textList } from './aiAnswer.ts';
import { parseSlideText, type SlideText } from './pictures.ts';
import type { PostQuality } from './postQuality.ts';
import { MAX_SCENE_SPEECH, MAX_SCENE_TEXT } from './reels.ts';

export interface IdeaSource {
  kind: 'news' | 'feed' | 'competitor';
  title: string;
  url: string;
  publisher: string;
  on: string;
}
export interface PackPost {
  platform: string;
  caption: string;
  hashtags: string;
  quality: PostQuality | null;
  /** Set once it is in the calendar. */
  postId: string | null;
}
export interface PackScene {
  text: string;
  speech: string;
  seconds: number;
}
export interface ContentPack {
  posts: PackPost[];
  slides: SlideText[];
  scenes: PackScene[];
  /** A description for the picture model, in English. */
  picture: string;
}

export const MAX_DAILY_IDEAS = 3;
export const CREDITS = { concepts: 3, write: 4, check: 2, pack: 10, sort: 1 } as const;
export const MAX_RULES = 10;
/** What one day of ideas uses at most, when every text has to be written a second time. */
export const dailyCredits = (ideas: number) => (ideas === 0 ? 0 : CREDITS.concepts + ideas * (CREDITS.write * 2 + CREDITS.check * 2));
export const packCredits = (posts: number) => ({ least: CREDITS.pack + posts * CREDITS.check, most: CREDITS.pack + posts * (CREDITS.check * 2 + CREDITS.write) });

/** What the AI answered, cut to what fits. Parts it left out stay empty and are not filled with anything. */
export function readPack(raw: Record<string, unknown>, platforms: readonly string[], footer: string): ContentPack {
  const list = (v: unknown) => (Array.isArray(v) ? v : []).filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object');
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max).trim() : '');
  const written = list(raw.posts);
  const posts = platforms.flatMap((platform): PackPost[] => {
    const p = written.find((x) => x.platform === platform);
    const caption = text(p?.caption, 2200);
    const hashtags = Array.isArray(p?.hashtags) ? textList(p.hashtags, 10).join(' ') : text(p?.hashtags, 300);
    return caption ? [{ platform, caption, hashtags, quality: null, postId: null }] : [];
  });
  return {
    posts,
    slides: list(raw.slides).slice(0, 8).map((s) => ({ ...parseSlideText(s), footer })).filter((s) => s.headline),
    scenes: list(raw.scenes).slice(0, 8).map((s) => ({ text: text(s.text, MAX_SCENE_TEXT), speech: text(s.speech, MAX_SCENE_SPEECH), seconds: Math.max(2, Math.min(6, Math.round(Number(s.seconds)) || 3)) })).filter((s) => s.text),
    picture: text(raw.picture, 500),
  };
}
