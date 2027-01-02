/**
 * Makes a finished video (MP4) out of pictures, clips, words and speech. Runs on this server with FFmpeg and sharp:
 * no AI model and no graphics card. Nothing typed by a customer ever becomes part of a command or a filter.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp, { type OverlayOptions, type Sharp } from 'sharp';
import { parsePositiveInt } from '../config/env.ts';
import { readableTextOn } from '../utils/landingPage.ts';
import type { MediaShape } from '../utils/mediaPrompts.ts';
import { videoType } from '../utils/mediaPrompts.ts';
import { CHANGE_SECONDS, ENDING_SECONDS, REEL_SIZES, sceneSeconds, type ReelLook } from '../utils/reels.ts';

const FONT_FILE = fileURLToPath(new URL('../../assets/fonts/Outfit.ttf', import.meta.url));
const FPS = 30;
const SOUND_RATE = 48_000;
export const REEL_TIMEOUT_MS = 270_000;
const MAX_BYTES = 24_000_000;
/** Pictures are prepared larger than the video, so slow movement does not tremble. */
const ROOM = 2;
const MAX_PIXELS = 8192 * 8192;

export interface SceneFiles {
  picture: Buffer | null;
  clip: Buffer | null;
  clipFrom: number;
  clipSound: boolean;
  text: string;
  speech: string;
  /** Sound file with the speech, or null. */
  voice: Buffer | null;
  seconds: number;
}
export interface ReelInput {
  scenes: SceneFiles[];
  shape: MediaShape;
  look: ReelLook;
  ending: string;
  brand: { name: string; color: string; background: string; logo: Buffer | null };
}

export const program = () => process.env.FFMPEG_PATH?.trim() || 'ffmpeg';
let found: boolean | undefined;
/** Asked once: is FFmpeg here, with everything we use? */
export function canMakeReels(): boolean {
  if (found === undefined) {
    const list = (what: string) => String(spawnSync(program(), ['-hide_banner', what], { timeout: 10_000, maxBuffer: 4_000_000 }).stdout ?? '');
    found = / libx264 /.test(list('-encoders')) && [' xfade ', ' zoompan ', ' overlay '].every((f) => list('-filters').includes(f));
  }
  return found;
}

export function run(args: string[], cwd: string, signal?: AbortSignal, { timeout = REEL_TIMEOUT_MS, command = program(), quiet = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y'] } = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // Only files of the working folder may be opened, never an address inside a file.
    const child = spawn(command, [...quiet, ...args], { cwd, env: { PATH: process.env.PATH ?? '' }, signal, killSignal: 'SIGKILL', timeout, stdio: ['ignore', 'pipe', 'pipe'] });
    try {
      if (child.pid) os.setPriority(child.pid, 10); // the website stays fast
    } catch {
      // Not allowed on this system: it works without.
    }
    const out: Buffer[] = [];
    let problem = '';
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.stderr.on('data', (d: Buffer) => (problem = (problem + d.toString()).slice(-2000)));
    child.on('error', reject);
    child.on('close', (code, killed) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`FFmpeg stopped (${killed ?? code}): ${problem}`))));
  });
}

// ---- pictures ----

const svg = (w: number, h: number, body: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`);
const escapeMarkup = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Words as a picture, as large as they fit. Pango also sets Arabic, Hebrew, Chinese and other scripts correctly. */
async function drawText(text: string, color: string, size: number, maxWidth: number, maxHeight: number, align: 'left' | 'centre' = 'left') {
  for (let dpi = size; ; dpi *= 0.88) {
    const made = await sharp({ text: { text: `<span foreground="${color}">${escapeMarkup(text)}</span>`, font: 'Outfit ExtraBold', fontfile: FONT_FILE, rgba: true, width: Math.round(maxWidth), dpi: Math.round(dpi), wrap: 'word-char', align } })
      .png()
      .toBuffer({ resolveWithObject: true });
    if ((made.info.height <= maxHeight && made.info.width <= maxWidth) || dpi < 120) return { data: made.data, width: made.info.width, height: Math.min(made.info.height, maxHeight) };
  }
}

function brandBackground(w: number, h: number, brand: ReelInput['brand']) {
  return svg(w, h, `<defs><radialGradient id="g" cx="85%" cy="12%" r="90%"><stop offset="0" stop-color="${brand.color}" stop-opacity=".55"/><stop offset="1" stop-color="${brand.color}" stop-opacity="0"/></radialGradient></defs><rect width="100%" height="100%" fill="${brand.background}"/><rect width="100%" height="100%" fill="url(#g)"/>`);
}

async function drawBackground(picture: Buffer | null, w: number, h: number, brand: ReelInput['brand'], withWords: boolean): Promise<Buffer> {
  const jpeg = (s: Sharp) => s.flatten({ background: brand.background }).jpeg({ quality: 92 }).toBuffer();
  const empty = () => sharp(brandBackground(w, h, brand));
  if (!picture) return jpeg(empty());
  const open = () => sharp(picture, { limitInputPixels: MAX_PIXELS }).rotate();
  const info = await open().metadata();
  const fit = (part: number) => open().resize(Math.round(w * part), Math.round(h * part), { fit: 'inside' }).png({ compressionLevel: 1 }).toBuffer();
  if (info.hasAlpha && !(await sharp(picture, { limitInputPixels: MAX_PIXELS }).stats()).isOpaque) {
    // A product that was cut out: as large as it fits, above the words.
    const product = await sharp(await open().png({ compressionLevel: 1 }).toBuffer()).trim().resize(Math.round(w * 0.82), Math.round(h * (withWords ? 0.5 : 0.8)), { fit: 'inside' }).png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true });
    return jpeg(empty().composite([{ input: product.data, left: Math.round((w - product.info.width) / 2), top: Math.round(h * (withWords ? 0.34 : 0.5) - product.info.height / 2) }]));
  }
  const ratio = (info.autoOrient.width / info.autoOrient.height) / (w / h);
  if (ratio < 1.9 && ratio > 1 / 1.9) return jpeg(open().resize(w, h, { fit: 'cover', position: 'attention' }));
  // Too much would be cut off: show all of it, with a soft version of itself behind.
  const soft = await open().resize(Math.round(w / 8), Math.round(h / 8), { fit: 'cover' }).blur(12).modulate({ brightness: 0.6 }).toBuffer();
  return jpeg(sharp(await sharp(soft).resize(w, h).toBuffer()).composite([{ input: await fit(1), gravity: 'centre' }]));
}

/** What lies still on top of the moving picture. Keeps clear of the places where the apps put their own buttons. */
async function drawWords(text: string, onPicture: boolean, shape: MediaShape, brand: ReelInput['brand']): Promise<Buffer | null> {
  if (!text) return null;
  const { width: w, height: h } = REEL_SIZES[shape];
  const side = Math.round(w * (shape === 'landscape' ? 0.07 : 0.08));
  const room = shape === 'portrait' ? w - side * 2.6 : shape === 'landscape' ? w * 0.62 : w - side * 2;
  const color = onPicture || readableTextOn(brand.background) === '#ffffff' ? '#ffffff' : '#0f172a';
  const words = await drawText(text, color, shape === 'landscape' ? 520 : onPicture ? 580 : 680, room, h * (onPicture ? 0.3 : 0.5));
  const bottom = onPicture ? Math.round(h * (shape === 'portrait' ? 0.8 : 0.9)) : Math.round((h + words.height) / 2);
  const top = bottom - words.height;
  const layers: OverlayOptions[] = [];
  if (onPicture) {
    const from = Math.max(0, top - h * 0.16) / h;
    layers.push({ input: svg(w, h, `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="${from}" stop-opacity="0"/><stop offset="${top / h}" stop-opacity=".58"/><stop offset="1" stop-opacity=".78"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>`) });
  }
  const bar = Math.round(Math.min(w, h) * 0.011);
  // Arabic and Hebrew start on the right.
  const fromRight = /^[^\p{L}]*[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(text);
  const barWidth = Math.round(w * 0.11);
  const left = (width: number) => (fromRight ? w - side - width : side);
  layers.push({ input: svg(barWidth, bar, `<rect width="100%" height="100%" rx="${bar / 2}" fill="${brand.color}"/>`), left: left(barWidth), top: Math.max(0, top - bar * 4) }, { input: words.data, left: left(words.width), top });
  return sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(layers).png({ compressionLevel: 3 }).toBuffer();
}

async function drawEnding(text: string, shape: MediaShape, brand: ReelInput['brand']): Promise<Buffer> {
  const { width: w, height: h } = REEL_SIZES[shape];
  const color = readableTextOn(brand.background) === '#ffffff' ? '#ffffff' : '#0f172a';
  const small = Math.min(w, h);
  const parts: Array<{ data: Buffer; width: number; height: number }> = [];
  if (brand.logo) {
    const logo = await sharp(brand.logo, { limitInputPixels: MAX_PIXELS }).rotate().resize(Math.round(small * 0.42), Math.round(small * 0.24), { fit: 'inside' }).png().toBuffer({ resolveWithObject: true });
    const pad = Math.round(small * 0.035);
    const [pw, ph] = [logo.info.width + pad * 2, logo.info.height + pad * 2];
    // On white, because a logo is normally made for a white page.
    parts.push({ width: pw, height: ph, data: await sharp(svg(pw, ph, `<rect width="100%" height="100%" rx="${pad}" fill="#fff"/>`)).composite([{ input: logo.data, gravity: 'centre' }]).png().toBuffer() });
  }
  if (brand.name) parts.push(await drawText(brand.name, color, 380, w * 0.84, h * 0.16, 'centre'));
  parts.push(await drawText(text, color, 560, w * 0.84, h * 0.34, 'centre'));
  const gap = Math.round(small * 0.055);
  let top = Math.round((h - parts.reduce((n, p) => n + p.height, 0) - gap * (parts.length - 1)) / 2);
  const layers: OverlayOptions[] = [];
  for (const p of parts) {
    layers.push({ input: p.data, left: Math.round((w - p.width) / 2), top });
    top += p.height + gap;
  }
  return sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(layers).png({ compressionLevel: 3 }).toBuffer();
}

// ---- the video ----

const MOVES = [
  { z: (n: number) => `1+0.10*on/${n}`, x: () => 'iw/2-iw/zoom/2' },
  { z: () => '1.12', x: (n: number) => `(iw-iw/zoom)*on/${n}` },
  { z: (n: number) => `1.10-0.10*on/${n}`, x: () => 'iw/2-iw/zoom/2' },
  { z: () => '1.12', x: (n: number) => `(iw-iw/zoom)*(1-on/${n})` },
];
const CHANGES: Record<ReelLook, string[]> = { calm: ['fade'], lively: ['smoothleft', 'smoothup', 'smoothright'] };

export async function renderReel(input: ReelInput, signal?: AbortSignal): Promise<{ data: Buffer; seconds: number }> {
  const { width: w, height: h } = REEL_SIZES[input.shape];
  const dir = await mkdtemp(path.join(os.tmpdir(), 'reel-'));
  try {
    const sources: string[] = [];
    const filters: string[] = [];
    const sound: Array<{ at: number; data: Buffer; part: number }> = [];
    const lengths: number[] = [];
    let inputs = 0;
    let start = 0;
    const save = async (name: string, data: Buffer) => {
      await writeFile(path.join(dir, name), data);
      return name;
    };
    const add = (...args: string[]) => {
      sources.push(...args);
      return inputs++;
    };

    const scenes = [...input.scenes.map((s) => ({ ...s, ending: false })), ...(input.ending ? [{ picture: null, clip: null, clipFrom: 0, clipSound: false, text: input.ending, speech: '', voice: null, seconds: ENDING_SECONDS, ending: true }] : [])];
    for (const [i, scene] of scenes.entries()) {
      let seconds = scene.seconds;
      if (scene.voice) {
        const spoken = await run(['-protocol_whitelist', 'file,pipe', '-i', await save(`v${i}.sound`, scene.voice), '-vn', '-t', '60', '-af', 'silenceremove=start_periods=1:start_threshold=-50dB', '-ac', '1', '-ar', String(SOUND_RATE), '-f', 's16le', 'pipe:1'], dir, signal);
        seconds = sceneSeconds(scene, spoken.length / 2 / SOUND_RATE);
        sound.push({ at: start + 0.35, data: spoken, part: 1 });
      }
      const frames = Math.round(seconds * FPS);
      let back: string;
      if (scene.clip) {
        const type = videoType(scene.clip);
        if (!type) throw new Error('A clip is not a video.');
        const file = await save(`c${i}.clip`, scene.clip);
        const open = ['-f', type === 'video/mp4' ? 'mov' : 'matroska', '-protocol_whitelist', 'file', '-stream_loop', '-1', '-ss', String(scene.clipFrom), '-t', String(seconds), '-i', file];
        const n = add(...open);
        if (scene.clipSound) {
          const fade = `afade=t=in:d=0.25,afade=t=out:st=${(seconds - CHANGE_SECONDS).toFixed(2)}:d=${CHANGE_SECONDS}`;
          const heard = await run([...open, '-vn', '-map', '0:a:0', '-af', fade, '-ac', '1', '-ar', String(SOUND_RATE), '-f', 's16le', 'pipe:1'], dir, signal).catch((err) => {
            if (signal?.aborted) throw err;
            return null; // no sound in this video
          });
          // Under a spoken voice it stays in the background.
          if (heard) sound.push({ at: start, data: heard, part: scene.voice ? 0.2 : 1 });
        }
        back = `[${n}:v]fps=${FPS},scale=${w}:${h}:force_original_aspect_ratio=increase:flags=lanczos,crop=${w}:${h}`;
      } else {
        const n = add('-i', await save(`p${i}.jpg`, await drawBackground(scene.picture, w * ROOM, h * ROOM, input.brand, scene.text !== '')));
        const move = scene.picture ? MOVES[i % MOVES.length] : { z: () => '1', x: () => '0' };
        back = `[${n}:v]zoompan=z='${move.z(frames)}':x='${move.x(frames)}':y='ih/2-ih/zoom/2':d=${frames}:s=${w}x${h}:fps=${FPS}`;
      }
      filters.push(`${back},setsar=1,format=yuv420p[b${i}]`);
      const words = scene.ending ? await drawEnding(scene.text, input.shape, input.brand) : await drawWords(scene.text, Boolean(scene.picture || scene.clip), input.shape, input.brand);
      if (words) {
        const n = add('-loop', '1', '-framerate', String(FPS), '-t', String(seconds), '-i', await save(`t${i}.png`, words));
        filters.push(`[${n}:v]format=yuva420p,fade=t=in:st=0.2:d=0.45:alpha=1[t${i}]`, `[b${i}][t${i}]overlay=0:0,trim=duration=${seconds},settb=1/${FPS},setpts=N[s${i}]`);
      } else filters.push(`[b${i}]trim=duration=${seconds},settb=1/${FPS},setpts=N[s${i}]`);
      lengths.push(seconds);
      start += seconds - CHANGE_SECONDS;
    }

    let last = 's0';
    let offset = 0;
    for (let i = 1; i < lengths.length; i += 1) {
      offset += lengths[i - 1] - CHANGE_SECONDS;
      const kinds = CHANGES[input.look];
      filters.push(`[${last}][s${i}]xfade=transition=${kinds[(i - 1) % kinds.length]}:duration=${CHANGE_SECONDS}:offset=${offset.toFixed(3)}[x${i}]`);
      last = `x${i}`;
    }
    const total = offset + lengths.at(-1)!;

    // One sound track. Without speech it is silent: some networks refuse a video without sound.
    const track = Buffer.alloc(Math.ceil(total * SOUND_RATE) * 2);
    for (const s of sound) {
      const from = Math.round(s.at * SOUND_RATE);
      const count = Math.min(Math.floor(s.data.length / 2), track.length / 2 - from);
      for (let i = 0; i < count; i += 1) {
        const mixed = track.readInt16LE((from + i) * 2) + s.data.readInt16LE(i * 2) * s.part;
        track.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(mixed))), (from + i) * 2);
      }
    }
    const audio = add('-f', 's16le', '-ar', String(SOUND_RATE), '-ac', '1', '-i', await save('sound.raw', track));
    filters.push(`[${audio}:a]${sound.length > 0 ? `loudnorm=I=-16:TP=-1.5:LRA=11,aresample=${SOUND_RATE},` : ''}aformat=channel_layouts=stereo[a]`);

    const kbit = Math.min(6000, Math.floor((MAX_BYTES * 8) / 1000 / total) - 160);
    const threads = String(parsePositiveInt(process.env.REEL_THREADS, 2, 1, 32));
    await run(
      [...sources, '-filter_complex_threads', threads, '-filter_complex', filters.join(';'), '-map', `[${last}]`, '-map', '[a]', '-t', total.toFixed(3),
        '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'high', '-crf', '20', '-maxrate', `${kbit}k`, '-bufsize', `${kbit}k`, '-g', String(FPS * 2), '-pix_fmt', 'yuv420p', '-threads', threads,
        '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', 'out.mp4'],
      dir,
      signal,
    );
    return { data: await readFile(path.join(dir, 'out.mp4')), seconds: Math.round(total * 10) / 10 };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
