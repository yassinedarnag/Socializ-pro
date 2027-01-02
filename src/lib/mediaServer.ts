/**
 * Talks to servers that run open picture and video models. The format is the one of vLLM-Omni, which
 * other servers use too: POST /images/generations, POST /images/edits, and POST /videos, GET /videos/:id,
 * GET /videos/:id/content. Speech has the format of Kokoro-FastAPI, removing a background the one of rembg.
 */
import { validateOperatorUrl } from '../services/integrationClients.ts';
import { videoFrames, videoType } from '../utils/mediaPrompts.ts';
import { parsePositiveInt } from '../config/env.ts';
import { fetchPublic } from './publicFetch.ts';

const MAX_PICTURE_BYTES = 20_000_000;
const MAX_VIDEO_BYTES = 25_000_000;
export const PICTURE_TIMEOUT_MS = 280_000;

/** `again`: the same request may work later (server busy, starting or not reachable). `gone`: it does not know this video. */
export class MediaServerError extends Error {
  constructor(message: string, readonly again = false, readonly gone = false) {
    super(message);
  }
}

const PREFIX = { picture: 'IMAGE_GEN', edit: 'IMAGE_EDIT', cutout: 'CUTOUT', video: 'VIDEO_GEN', speech: 'TTS' } as const;
export type ServerKind = keyof typeof PREFIX;
export const SERVER_KINDS = Object.keys(PREFIX) as ServerKind[];
export const serverSetting = (kind: ServerKind) => `${PREFIX[kind]}_BASE_URL`;
export const isServerSet = (kind: ServerKind, env: NodeJS.ProcessEnv = process.env) => Boolean(env[serverSetting(kind)]?.trim());

function settings(kind: ServerKind) {
  const name = PREFIX[kind];
  const raw = process.env[`${name}_BASE_URL`]?.trim();
  if (!raw) throw new MediaServerError(`This needs ${name}_BASE_URL on the server.`);
  // Set by the operator, not by a customer: a server in the private network is allowed.
  const url = validateOperatorUrl(raw);
  if (!url.ok) throw new MediaServerError(`${name}_BASE_URL: ${url.error}`);
  const key = process.env[`${name}_API_KEY`]?.trim();
  return { base: url.normalizedUrl, model: process.env[`${name}_MODEL`]?.trim() ?? '', headers: (key ? { Authorization: `Bearer ${key}` } : {}) as Record<string, string> };
}

async function request(kind: ServerKind, path: string, init: RequestInit = {}, timeoutMs = 60_000): Promise<Response> {
  const { base, headers } = settings(kind);
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) }, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw new MediaServerError(`No answer: ${err instanceof Error ? err.message : String(err)}`, true);
  }
  if (res.ok) return res;
  const text = (await res.text().catch(() => '')).slice(0, 300);
  throw new MediaServerError(`HTTP ${res.status} ${text}`, res.status >= 500 || res.status === 429 || res.status === 408, res.status === 404);
}

/** Stops reading when a file is larger than we keep. */
async function readBytes(res: Response, max: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > max) throw new MediaServerError('The file is too large.');
      chunks.push(chunk);
    }
  } catch (err) {
    throw err instanceof MediaServerError ? err : new MediaServerError('The download was interrupted.', true);
  }
  return Buffer.concat(chunks);
}

async function readJson<T>(res: Response, max: number): Promise<T> {
  const text = (await readBytes(res, max)).toString('utf8');
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new MediaServerError('The answer was not understood.');
  }
}

export interface MadePicture {
  data: Buffer;
  type: string;
  /** What the server settings or the server itself say, or empty. It is never guessed. */
  model: string;
}

export async function makePicture(params: { prompt: string; size: string }): Promise<MadePicture> {
  const { model } = settings('picture');
  const res = await request(
    'picture',
    '/images/generations',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...(model ? { model } : {}), prompt: params.prompt, n: 1, size: params.size, response_format: 'b64_json' }) },
    PICTURE_TIMEOUT_MS,
  );
  return readPictureAnswer('picture', res);
}

/** Changes a picture as told, for example "put it on a marble table". */
export async function editPicture(params: { prompt: string; size: string; picture: { type: string; data: Buffer } }): Promise<MadePicture> {
  const { model } = settings('edit');
  const form = new FormData();
  for (const [name, value] of Object.entries({ prompt: params.prompt, size: params.size, n: '1', response_format: 'b64_json', output_format: 'png', ...(model ? { model } : {}) })) form.set(name, value);
  form.set('image', new Blob([new Uint8Array(params.picture.data)], { type: params.picture.type }), params.picture.type === 'image/png' ? 'picture.png' : 'picture.jpg');
  return readPictureAnswer('edit', await request('edit', '/images/edits', { method: 'POST', body: form }, PICTURE_TIMEOUT_MS));
}

/** An open model that may be used in a business. rembg itself would otherwise take one that may not (BRIA RMBG). */
export const CUTOUT_MODEL = 'isnet-general-use';

/** Returns the same picture as PNG, with a transparent background. */
export async function removeBackground(picture: { type: string; data: Buffer }): Promise<MadePicture> {
  const model = settings('cutout').model || CUTOUT_MODEL;
  const form = new FormData();
  form.set('model', model);
  form.set('file', new Blob([new Uint8Array(picture.data)], { type: picture.type }), picture.type === 'image/png' ? 'picture.png' : 'picture.jpg');
  const data = await readBytes(await request('cutout', '/api/remove', { method: 'POST', body: form }, 180_000), MAX_PICTURE_BYTES);
  if (data[0] !== 0x89) throw new MediaServerError('The answer was not a PNG picture.');
  return { data, type: 'image/png', model };
}

/** Returns a sound file with these words spoken. */
export async function makeSpeech(text: string, voice: string): Promise<Buffer> {
  const model = settings('speech').model || 'kokoro';
  const res = await request('speech', '/audio/speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, input: text, voice, response_format: 'wav' }) }, 120_000);
  const data = await readBytes(res, MAX_PICTURE_BYTES);
  if (data.length < 1000) throw new MediaServerError('The answer had no sound in it.');
  return data;
}

async function readPictureAnswer(kind: 'picture' | 'edit', res: Response): Promise<MadePicture> {
  const { base, model, headers } = settings(kind);
  const answer = await readJson<{ model?: string; data?: Array<{ url?: string | null; b64_json?: string | null }> }>(res, MAX_PICTURE_BYTES * 1.4);
  const first = answer.data?.[0];
  let data: Buffer;
  if (first?.b64_json) data = Buffer.from(first.b64_json.replace(/^data:[^,]*,/, ''), 'base64');
  else if (first?.url) {
    const url = new URL(first.url, `${base}/`);
    // A file on the model server itself may be in the private network. Anywhere else has to be public.
    if (url.origin === new URL(base).origin) data = await readBytes(await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(60_000) }), MAX_PICTURE_BYTES);
    else data = (await fetchPublic(url.href, { timeoutMs: 60_000, maxBytes: MAX_PICTURE_BYTES })).bytes;
  } else throw new MediaServerError('The answer had no picture in it.');
  const type = data[0] === 0x89 ? 'image/png' : data[0] === 0xff && data[1] === 0xd8 ? 'image/jpeg' : data.subarray(8, 12).toString('latin1') === 'WEBP' ? 'image/webp' : '';
  if (!type) throw new MediaServerError('The answer was not a picture.');
  return { data, type, model: model || (typeof answer.model === 'string' ? answer.model.slice(0, 120) : '') };
}

export async function startVideo(params: { prompt: string; size: string; seconds: number; picture?: { type: string; data: Buffer } }): Promise<{ id: string; model: string }> {
  const { model } = settings('video');
  const fps = parsePositiveInt(process.env.VIDEO_GEN_FPS, 24, 8, 60);
  const form = new FormData();
  const fields = { prompt: params.prompt, size: params.size, seconds: String(params.seconds), fps: String(fps), num_frames: String(videoFrames(params.seconds, fps)), ...(model ? { model } : {}) };
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  if (params.picture) form.set('input_reference', new Blob([new Uint8Array(params.picture.data)], { type: params.picture.type }), params.picture.type === 'image/png' ? 'start.png' : 'start.jpg');
  const answer = await readJson<{ id?: unknown; model?: unknown }>(await request('video', '/videos', { method: 'POST', body: form }), 1_000_000);
  if (typeof answer.id !== 'string' || !/^[\w.:-]{1,200}$/.test(answer.id)) throw new MediaServerError('The answer had no number for the video.');
  return { id: answer.id, model: model || (typeof answer.model === 'string' ? answer.model.slice(0, 120) : '') };
}

export async function checkVideo(id: string): Promise<{ status: 'working' | 'done' } | { status: 'failed'; reason: string }> {
  const answer = await readJson<{ status?: string; error?: { message?: string } | string | null }>(await request('video', `/videos/${encodeURIComponent(id)}`), 1_000_000);
  if (answer.status === 'completed') return { status: 'done' };
  if (answer.status === 'queued' || answer.status === 'in_progress') return { status: 'working' };
  return { status: 'failed', reason: String((typeof answer.error === 'object' ? answer.error?.message : answer.error) || answer.status || 'unknown').slice(0, 300) };
}

export async function downloadVideo(id: string): Promise<{ data: Buffer; type: 'video/mp4' | 'video/webm' }> {
  const data = await readBytes(await request('video', `/videos/${encodeURIComponent(id)}/content`, {}, 120_000), MAX_VIDEO_BYTES);
  const type = videoType(data);
  if (!type) throw new MediaServerError('The file was not a video.');
  return { data, type };
}

/** Frees the model server. Not worth an error: it also cleans up by itself. */
export async function dropVideo(id: string): Promise<void> {
  await request('video', `/videos/${encodeURIComponent(id)}`, { method: 'DELETE' }, 10_000).catch(() => undefined);
}

/** Asks which model is loaded, without making anything. */
export async function askModel(kind: ServerKind): Promise<string> {
  if (kind === 'cutout') {
    await request(kind, '/api', {}, 10_000); // the page with its description: rembg has no list of models
    return settings(kind).model || CUTOUT_MODEL;
  }
  const answer = await readJson<{ data?: Array<{ id?: string }> }>(await request(kind, '/models', {}, 10_000), 1_000_000);
  return answer.data?.[0]?.id ?? '';
}
