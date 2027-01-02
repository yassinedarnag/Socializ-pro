/**
 * Videos from a phone or camera: checked, and turned into one common format (MP4, H.264, at most Full HD).
 * The new file holds only picture and sound, so the place where it was filmed does not go along.
 */
import { spawnSync } from 'node:child_process';
import { mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parsePositiveInt } from '../config/env.ts';
import { MAX_UPLOAD_SECONDS, videoType, type MediaShape } from '../utils/mediaPrompts.ts';
import { canMakeReels, program, run } from './reelRenderer.ts';

const MAX_BYTES = 24_000_000;
const MAX_PIXELS = 4096 * 2304;
export const CONVERT_TIMEOUT_MS = 15 * 60_000;

const probeProgram = () => program().replace(/ffmpeg(?=(\.exe)?$)/, 'ffprobe');
let found: { upload: boolean; hdr: boolean } | undefined;
const tools = () =>
  (found ??= {
    upload: canMakeReels() && spawnSync(probeProgram(), ['-version'], { timeout: 10_000 }).status === 0,
    hdr: / zscale /.test(String(spawnSync(program(), ['-hide_banner', '-filters'], { timeout: 10_000, maxBuffer: 4_000_000 }).stdout ?? '')),
  });
export const canTakeVideos = () => tools().upload;

export class VideoProblem extends Error {}

interface VideoFacts { format: 'mov' | 'matroska'; width: number; height: number; seconds: number | null; transfer: string }
const evenly = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Only these two kinds of file are opened, and only by their own reader: no playlists, no addresses inside a file. */
const openAs = (format: string, file: string) => ['-f', format, '-protocol_whitelist', 'file', '-i', file];

export async function inspectVideo(dir: string, file: string, signal?: AbortSignal): Promise<VideoFacts> {
  const start = Buffer.alloc(16);
  const handle = await open(path.join(dir, file));
  await handle.read(start, 0, 16, 0).finally(() => handle.close());
  const oldMov = ['moov', 'mdat', 'wide', 'free', 'skip'].includes(start.toString('latin1', 4, 8));
  const type = oldMov ? 'video/mp4' : videoType(start);
  if (!type) throw new VideoProblem('This file is not a video we can read. Use MP4, MOV or WebM.');
  const format = type === 'video/mp4' ? 'mov' : 'matroska';
  type Stream = { codec_type?: string; width?: number; height?: number; color_transfer?: string; sample_aspect_ratio?: string; side_data_list?: Array<{ rotation?: number }>; disposition?: { attached_pic?: number } };
  let info: { streams?: Stream[]; format?: { duration?: string } };
  try {
    info = JSON.parse(String(await run(['-show_streams', '-show_format', '-of', 'json', ...openAs(format, file)], dir, signal, { timeout: 30_000, command: probeProgram(), quiet: ['-v', 'error'] })));
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new VideoProblem('This video is damaged or not complete. Try to export it again on your device.');
  }
  const picture = info.streams?.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  if (!picture?.width || !picture.height) throw new VideoProblem('There is no picture in this file, only sound.');
  if (picture.width * picture.height > MAX_PIXELS) throw new VideoProblem('This video is larger than 4K. Export it in Full HD or 4K.');
  const seconds = Number(info.format?.duration) || null;
  if (seconds !== null && seconds > MAX_UPLOAD_SECONDS + 1) throw new VideoProblem(`This video is longer than ${MAX_UPLOAD_SECONDS / 60} minutes. Cut it on your device first.`);
  if (seconds !== null && seconds < 1) throw new VideoProblem('This video is shorter than one second.');
  const [a, b] = (picture.sample_aspect_ratio ?? '').split(':').map(Number);
  const wide = picture.width * (a > 0 && b > 0 ? a / b : 1);
  const turned = Math.abs(picture.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0) % 180 === 90;
  return { format, width: turned ? picture.height : wide, height: turned ? wide : picture.height, seconds, transfer: picture.color_transfer ?? '' };
}

/** Writes the finished video next to the original and returns it. */
export async function convertVideo(dir: string, file: string, facts: VideoFacts, signal?: AbortSignal): Promise<{ data: Buffer; seconds: number; shape: MediaShape }> {
  const kbit = Math.min(6000, Math.floor((MAX_BYTES * 8) / 1000 / Math.min(facts.seconds ?? MAX_UPLOAD_SECONDS, MAX_UPLOAD_SECONDS)) - 160);
  // A long video looks better smaller than with too little room for every picture.
  const [long, short] = kbit < 2500 ? [1280, 720] : [1920, 1080];
  const factor = Math.min(1, long / Math.max(facts.width, facts.height), short / Math.min(facts.width, facts.height));
  const [width, height] = [evenly(facts.width * factor), evenly(facts.height * factor)];
  // Newer phones film in HDR. Most networks and screens would show that pale.
  const hdr = ['arib-std-b67', 'smpte2084'].includes(facts.transfer) && tools().hdr;
  const colors = hdr ? `zscale=tin=${facts.transfer}:pin=bt2020:min=bt2020nc:rin=tv:t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,` : '';
  const threads = String(parsePositiveInt(process.env.REEL_THREADS, 2, 1, 32));
  await run(
    ['-threads', threads, ...openAs(facts.format, file), '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-filter_threads', threads,
      '-map', '0:v:0', '-map', (await hasSound(dir, file, facts.format, signal)) ? '0:a:0' : '1:a:0', '-shortest', '-t', String(MAX_UPLOAD_SECONDS + 2), '-map_metadata', '-1', '-map_chapters', '-1',
      '-vf', `scale=${width}:${height}:flags=lanczos,setsar=1,${colors}format=yuv420p`, '-fpsmax', '30',
      '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'high', '-crf', '21', '-maxrate', `${kbit}k`, '-bufsize', `${kbit}k`, '-g', '60', '-threads', threads, ...(hdr ? ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'] : []),
      '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000', '-movflags', '+faststart', 'ready.mp4'],
    dir,
    signal,
    { timeout: CONVERT_TIMEOUT_MS },
  );
  // Some recordings do not say how long they are. This finds the ones that are too long.
  const made = await inspectVideo(dir, 'ready.mp4', signal);
  return { data: await readFile(path.join(dir, 'ready.mp4')), seconds: made.seconds ?? 0, shape: width > height * 1.1 ? 'landscape' : height > width * 1.1 ? 'portrait' : 'square' };
}

async function hasSound(dir: string, file: string, format: string, signal?: AbortSignal): Promise<boolean> {
  const list = await run(['-select_streams', 'a', '-show_entries', 'stream=codec_name,channels', '-of', 'csv=p=0', ...openAs(format, file)], dir, signal, { timeout: 30_000, command: probeProgram(), quiet: ['-v', 'error'] });
  // Extra tracks of some phones have no name that FFmpeg knows; the first one must be usable.
  return /^(?!unknown)[\w-]+,[1-9]/.test(String(list));
}

/** A small still from near the beginning, for lists. Null when none can be made: a list works without it. */
export async function makePoster(data: Buffer): Promise<string | null> {
  const type = videoType(data);
  if (!type || !canMakeReels()) return null;
  const dir = await mkdtemp(path.join(os.tmpdir(), 'poster-'));
  try {
    await writeFile(path.join(dir, 'in.video'), data);
    const still = await run([...openAs(type === 'video/mp4' ? 'mov' : 'matroska', 'in.video'), '-vf', 'thumbnail=45,scale=240:240:force_original_aspect_ratio=decrease', '-frames:v', '1', '-q:v', '6', '-f', 'mjpeg', 'pipe:1'], dir, undefined, { timeout: 30_000 });
    return still.length > 0 && still.length < 40_000 ? `data:image/jpeg;base64,${still.toString('base64')}` : null;
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
