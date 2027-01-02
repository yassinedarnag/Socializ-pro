/** A video made from the customer's own pictures and words. The screen and the server use the same rules. */
import { PICTURE_ID_RE } from './pictures.ts';
import type { MediaShape } from './mediaPrompts.ts';

export const REEL_SIZES: Record<MediaShape, { width: number; height: number }> = { portrait: { width: 1080, height: 1920 }, square: { width: 1080, height: 1080 }, landscape: { width: 1920, height: 1080 } };
export const MAX_SCENES = 10;
export const MAX_SCENE_TEXT = 90;
export const MAX_SCENE_SPEECH = 220;
export const SCENE_SECONDS = [2, 3, 4, 5, 6, 10, 15] as const;
/** Long enough for Reels, TikTok and Shorts, and small enough to keep. */
export const MAX_REEL_SECONDS = 90;

export const REEL_LOOKS = [
  { id: 'calm', label: 'Calm', hint: 'Soft changes between the scenes' },
  { id: 'lively', label: 'Lively', hint: 'Scenes slide in' },
] as const;
export type ReelLook = (typeof REEL_LOOKS)[number]['id'];

// Voices of Kokoro-82M (Apache-2.0), one woman and one man per language where the model has both.
export const REEL_VOICES = [
  { id: 'af_heart', label: 'English (US), woman' },
  { id: 'am_michael', label: 'English (US), man' },
  { id: 'bf_emma', label: 'English (UK), woman' },
  { id: 'bm_george', label: 'English (UK), man' },
  { id: 'ff_siwis', label: 'French, woman' },
  { id: 'ef_dora', label: 'Spanish, woman' },
  { id: 'em_alex', label: 'Spanish, man' },
  { id: 'if_sara', label: 'Italian, woman' },
  { id: 'im_nicola', label: 'Italian, man' },
  { id: 'pf_dora', label: 'Portuguese (Brazil), woman' },
  { id: 'pm_alex', label: 'Portuguese (Brazil), man' },
] as const;
export type ReelVoice = (typeof REEL_VOICES)[number]['id'];

export interface ReelScene {
  /** A picture of the library, a video (an AI clip or an upload), or neither: then the brand color is behind the text. */
  pictureId: string | null;
  clipId: string | null;
  /** Where in the video the scene starts, in seconds. */
  clipFrom: number;
  /** Keep what is heard in the video. */
  clipSound: boolean;
  text: string;
  speech: string;
  seconds: number;
}
export interface ReelPlan {
  scenes: ReelScene[];
  look: ReelLook;
  voice: ReelVoice | null;
  /** The last scene with the logo and the name of the business. Empty text: no such scene. */
  ending: string;
}

export const emptyScene = (pictureId: string | null = null): ReelScene => ({ pictureId, clipId: null, clipFrom: 0, clipSound: false, text: '', speech: '', seconds: 3 });
export const ENDING_SECONDS = 3;
/** Scenes overlap while one changes into the next. */
export const CHANGE_SECONDS = 0.5;
export const REEL_CREDITS = 3;
export const SPEECH_CREDITS = 2;
export const reelCredits = (voice: string | null) => REEL_CREDITS + (voice ? SPEECH_CREDITS : 0);

/** How long a scene is once it is spoken. People and voices say about 14 characters a second. */
export const sceneSeconds = (scene: Pick<ReelScene, 'seconds' | 'speech'>, spoken = scene.speech.length / 14) => (scene.speech ? Math.max(scene.seconds, Math.ceil((spoken + 0.9) * 10) / 10) : scene.seconds);

/** An estimate when a voice speaks, otherwise exact. */
export function reelSeconds(plan: Pick<ReelPlan, 'scenes' | 'ending'>): number {
  const lengths = [...plan.scenes.map((s) => sceneSeconds(s)), ...(plan.ending ? [ENDING_SECONDS] : [])];
  return lengths.reduce((a, b) => a + b, 0) - Math.max(0, lengths.length - 1) * CHANGE_SECONDS;
}

const clean = (value: unknown, max: number) => (typeof value === 'string' ? value.normalize('NFC').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, max) : '');

/** Reads what the browser sent. Returns a plain sentence when something is wrong. */
export function readReelPlan(input: unknown): ReelPlan | string {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const list = Array.isArray(raw.scenes) ? raw.scenes : [];
  if (list.length === 0) return 'Add at least one scene.';
  if (list.length > MAX_SCENES) return `A video can have up to ${MAX_SCENES} scenes.`;
  const look = REEL_LOOKS.find((l) => l.id === raw.look)?.id;
  if (!look) return 'Choose how the scenes change.';
  const voice = raw.voice ? REEL_VOICES.find((v) => v.id === raw.voice)?.id : null;
  if (voice === undefined) return 'Choose a voice from the list.';
  const scenes: ReelScene[] = [];
  for (const [i, item] of list.entries()) {
    const s = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const pictureId = typeof s.pictureId === 'string' && s.pictureId ? s.pictureId : null;
    const clipId = typeof s.clipId === 'string' && s.clipId ? s.clipId : null;
    if ((pictureId && !PICTURE_ID_RE.test(pictureId)) || (clipId && !/^mj-[0-9a-f]{20}$/.test(clipId)) || (pictureId && clipId)) return `Choose the picture of scene ${i + 1} again.`;
    const clipFrom = clipId ? Math.round(Number(s.clipFrom ?? 0) * 10) / 10 : 0;
    if (!(clipFrom >= 0 && clipFrom < 3600)) return `Choose where the video of scene ${i + 1} starts.`;
    const scene = { pictureId, clipId, clipFrom, clipSound: Boolean(clipId) && s.clipSound === true, text: clean(s.text, MAX_SCENE_TEXT), speech: voice ? clean(s.speech, MAX_SCENE_SPEECH) : '', seconds: Number(s.seconds) };
    if (!(SCENE_SECONDS as readonly number[]).includes(scene.seconds)) return `Choose how long scene ${i + 1} is.`;
    if (!pictureId && !clipId && !scene.text) return `Scene ${i + 1} is empty. Add a picture or a text.`;
    scenes.push(scene);
  }
  if (voice && scenes.every((s) => !s.speech)) return 'Write what the voice should say, or choose "No voice".';
  const plan = { scenes, look, voice, ending: clean(raw.ending, MAX_SCENE_TEXT) };
  return reelSeconds(plan) > MAX_REEL_SECONDS ? `The video would be longer than ${MAX_REEL_SECONDS} seconds. Shorten it a little.` : plan;
}
