import { useCallback, useEffect, useState } from 'react';
import type { Finding } from '../../utils/businessIntelligence.ts';
import { DESIGN_SIZES, MAX_FILE_BYTES, pictureUrl, type PictureDesign, type PictureResults } from '../../utils/pictures.ts';
import { readableTextOn } from '../../utils/landingPage.ts';

export type ApiCall = (url: string, init?: RequestInit) => Promise<any>;
export interface Picture {
  id: string;
  name: string;
  alt: string;
  type: string;
  width: number;
  height: number;
  bytes: number;
  design: PictureDesign | null;
  /** Set when AI made it. */
  aiModel: string | null;
  usedIn: string[];
}
export interface Library {
  pictures: Picture[];
  storage: { count: number; maxCount: number; bytes: number; maxBytes: number };
  results: PictureResults & { days: number };
  suggestions: Finding[];
}

export function useLibrary(workspaceId: string, apiCall: ApiCall, tick = 0) {
  const [data, setData] = useState<Library | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try {
      setData(await apiCall(`/api/customer/pictures?workspaceId=${encodeURIComponent(workspaceId)}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your pictures.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, tick]);
  return { data, error, load };
}

const LONGEST_SIDE = 2000;
const SMALL_SIDE = 320;

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('This browser could not prepare the picture.'))), type, quality));
const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('This browser could not read the picture.'));
    reader.readAsDataURL(blob);
  });

function resize(source: CanvasImageSource, width: number, height: number, longest: number) {
  const scale = Math.min(1, longest / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser could not prepare the picture.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function hasTransparency(canvas: HTMLCanvasElement): boolean {
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
  return false;
}

/** Makes the file small enough to send. Transparent pictures (logos) stay PNG, everything else becomes JPG. */
async function encode(source: CanvasImageSource, width: number, height: number) {
  const small = resize(source, width, height, SMALL_SIDE);
  const type = hasTransparency(small) ? 'image/png' : 'image/jpeg';
  let side = LONGEST_SIDE;
  let blob = await toBlob(resize(source, width, height, side), type, 0.9);
  while (blob.size > MAX_FILE_BYTES && side > 400) {
    side = Math.round(side * 0.75);
    blob = await toBlob(resize(source, width, height, side), type, 0.85);
  }
  return { data: await toBase64(blob), small: await toBase64(await toBlob(small, type, 0.8)) };
}

export async function uploadFile(file: File, workspaceId: string, apiCall: ApiCall): Promise<{ picture: Picture; isNew: boolean }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(`"${file.name}" cannot be opened as a picture. Save it as JPG or PNG and try again.`);
  }
  try {
    const files = await encode(bitmap, bitmap.width, bitmap.height);
    const name = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 80) || 'Picture';
    return await apiCall('/api/customer/pictures', { method: 'POST', body: JSON.stringify({ workspaceId, name, ...files }) });
  } finally {
    bitmap.close();
  }
}

export async function saveGraphic(canvas: HTMLCanvasElement, info: { name: string; alt: string; design: PictureDesign }, workspaceId: string, apiCall: ApiCall): Promise<{ picture: Picture; isNew: boolean }> {
  const files = await encode(canvas, canvas.width, canvas.height);
  return apiCall('/api/customer/pictures', { method: 'POST', body: JSON.stringify({ workspaceId, ...info, ...files }) });
}

// ---- drawing ----

const loadImage = (id: string) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null); // deleted: the graphic is drawn without it
    img.src = pictureUrl(id);
  });

export async function loadDesignImages(photoId: string | null, logoId: string | null) {
  const [photo, logo] = await Promise.all([
    photoId ? loadImage(photoId) : null,
    logoId ? loadImage(logoId) : null,
    // Canvas text does not wait for web fonts by itself. Without them, the system font is used.
    document.fonts.load('800 72px Outfit').catch(() => undefined),
    document.fonts.load('400 40px "Plus Jakarta Sans"').catch(() => undefined),
  ]);
  return { photo, logo };
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    // A word wider than the picture is broken.
    for (const ch of word) {
      if (line && ctx.measureText(line + ch).width > maxWidth) {
        lines.push(line);
        line = '';
      }
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Writes the whole text into the space, smaller if needed, so no word is ever left out. Returns where it ends. */
function drawText(ctx: CanvasRenderingContext2D, text: string, font: (size: number) => string, x: number, y: number, width: number, height: number, start: number): number {
  if (!text) return y;
  let size = start;
  ctx.font = font(size);
  let lines = wrap(ctx, text, width);
  while (lines.length * size * 1.22 > height && size > 12) {
    size -= 2;
    ctx.font = font(size);
    lines = wrap(ctx, text, width);
  }
  lines.forEach((line, i) => ctx.fillText(line, x, y + size * 0.95 + i * size * 1.22));
  return y + lines.length * size * 1.22;
}

export function drawDesign(canvas: HTMLCanvasElement, design: PictureDesign, brandName: string, images: { photo: HTMLImageElement | null; logo: HTMLImageElement | null }) {
  const { width, height } = DESIGN_SIZES[design.size];
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const s = design.size === 'landscape' ? 0.68 : 1;
  const pad = 88 * s;
  const inner = width - pad * 2;
  const ink = readableTextOn(design.background);
  const heading = (size: number) => `800 ${size}px Outfit, system-ui, sans-serif`;
  const body = (weight: number) => (size: number) => `${weight} ${size}px "Plus Jakarta Sans", system-ui, sans-serif`;

  ctx.fillStyle = design.background;
  ctx.fillRect(0, 0, width, height);
  if (images.photo) {
    const { naturalWidth: w, naturalHeight: h } = images.photo;
    const scale = Math.max(width / w, height / h);
    ctx.drawImage(images.photo, (width - w * scale) / 2, (height - h * scale) / 2, w * scale, h * scale);
    ctx.globalAlpha = 0.72; // so the text stays readable on any photo
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = design.color;
  ctx.fillRect(0, 0, width, 14);

  const rowHeight = 76 * s;
  if (design.showLogo && images.logo) {
    const { naturalWidth: w, naturalHeight: h } = images.logo;
    const scale = Math.min((320 * s) / w, rowHeight / h);
    const gap = 14 * s;
    // A white plate, because a dark logo would disappear on a dark background.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(pad - gap, pad * 0.75 - gap, w * scale + gap * 2, h * scale + gap * 2, 14 * s);
    ctx.fill();
    ctx.drawImage(images.logo, pad, pad * 0.75, w * scale, h * scale);
  } else {
    ctx.fillStyle = ink;
    drawText(ctx, brandName, body(700), pad, pad * 0.75 + 12 * s, inner, rowHeight, 32 * s);
  }

  let y = pad * 0.75 + rowHeight + 50 * s;
  const bottom = height - pad - 40 * s;
  if (design.text.badge) {
    ctx.font = body(700)(26 * s);
    const w = ctx.measureText(design.text.badge).width + 48 * s;
    ctx.fillStyle = design.color;
    ctx.beginPath();
    ctx.roundRect(pad, y, w, 56 * s, 10 * s);
    ctx.fill();
    ctx.fillStyle = readableTextOn(design.color);
    ctx.fillText(design.text.badge, pad + 24 * s, y + 38 * s);
    y += 92 * s;
  }
  ctx.fillStyle = ink;
  const space = bottom - y - 30 * s;
  y = drawText(ctx, design.text.headline, heading, pad, y, inner, design.text.body ? space * 0.6 : space, 80 * s) + 30 * s;
  drawText(ctx, design.text.body, body(400), pad, y, inner, bottom - y, 42 * s);
  if (design.text.footer) {
    ctx.fillStyle = design.color;
    ctx.fillRect(pad, bottom + 14 * s, 64 * s, 5 * s);
    ctx.fillStyle = ink;
    ctx.font = body(600)(28 * s);
    ctx.fillText(design.text.footer, pad, bottom + 58 * s);
  }
}
