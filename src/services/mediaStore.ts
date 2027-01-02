import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { mediaAssets, mediaFiles } from '../db/schema.ts';
import { logger } from '../lib/logger.ts';
import { fetchPublic } from '../lib/publicFetch.ts';

const MAX_BYTES = 25_000_000;
const ALLOWED = /^(image\/(png|jpeg|webp|gif)|audio\/[\w.+-]+|video\/(mp4|webm)|model\/gltf-binary)$/;

type NewAsset = Omit<typeof mediaAssets.$inferInsert, 'id' | 'fileBytes' | 'contentUrl'>;

/**
 * Saves something that an AI service made, with its file. `source` is a data: address, a link of the
 * service, or the plain base64 text. Links of AI services stop working after some time, so the file is
 * copied here; if that fails, the link itself is kept and `fileBytes` stays empty.
 */
export async function saveMedia(asset: NewAsset, source: string | Buffer) {
  const id = `med-${crypto.randomBytes(6).toString('hex')}`;
  let data: Buffer | null = null;
  let mimeType = asset.mimeType || '';
  let contentUrl = '';
  if (typeof source !== 'string') {
    if (source.length === 0 || source.length > MAX_BYTES) throw new Error('The file is empty or too large.');
    data = source;
  } else if (/^https?:/i.test(source)) {
    contentUrl = source;
    try {
      const res = await fetchPublic(source, { timeoutMs: 30_000, maxBytes: MAX_BYTES });
      const type = res.contentType.split(';')[0].trim();
      if (res.status === 200 && res.bytes.length < MAX_BYTES && ALLOWED.test(type)) {
        data = res.bytes;
        mimeType = type;
        contentUrl = '';
      }
    } catch (err) {
      logger.warn('media.copy_failed', { id, error: err instanceof Error ? err.message : String(err) });
    }
  } else {
    const bytes = Buffer.from(source.replace(/^data:[^,]*,/, ''), 'base64');
    if (bytes.length === 0) throw new Error('The service returned an empty file.');
    if (bytes.length <= MAX_BYTES) data = bytes;
  }
  const row = await db.transaction(async (tx) => {
    const [saved] = await tx.insert(mediaAssets).values({ ...asset, id, mimeType, contentUrl, fileBytes: data?.length ?? null }).returning();
    if (data) await tx.insert(mediaFiles).values({ assetId: id, data });
    return saved;
  });
  return row;
}

export async function readMediaFile(workspaceId: string, id: string): Promise<{ type: string; data: Buffer } | null> {
  const [row] = await db
    .select({ type: mediaAssets.mimeType, data: mediaFiles.data })
    .from(mediaAssets)
    .innerJoin(mediaFiles, eq(mediaFiles.assetId, mediaAssets.id))
    .where(and(eq(mediaAssets.id, id), eq(mediaAssets.workspaceId, workspaceId)));
  if (!row) return null;
  const type = row.type.split(';')[0].trim().toLowerCase();
  return { type: ALLOWED.test(type) ? type : 'application/octet-stream', data: row.data };
}
