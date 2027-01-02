import { and, desc, eq, isNull, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { brandAssets, customerBrandKits } from '../db/schema.ts';

export interface PictureChoice {
  id: string;
  shows: string;
}
/** The newest pictures of this business, described with words, so that AI can choose one. Never the logo. */
export async function listPictures(workspaceId: string, without: string | null = null): Promise<PictureChoice[]> {
  const [[kit], rows] = await Promise.all([
    db.select({ logoId: customerBrandKits.logoId }).from(customerBrandKits).where(eq(customerBrandKits.workspaceId, workspaceId)),
    db.select({ id: brandAssets.id, name: brandAssets.name, alt: brandAssets.alt }).from(brandAssets).where(and(eq(brandAssets.workspaceId, workspaceId), isNull(brandAssets.deletedAt), ...(without ? [ne(brandAssets.id, without)] : []))).orderBy(desc(brandAssets.createdAt)).limit(41),
  ]);
  return rows.filter((r) => r.id !== kit?.logoId).slice(0, 40).map((r) => ({ id: r.id, shows: [r.name, r.alt].filter(Boolean).join(': ').slice(0, 200) }));
}
export const chosenPicture = (list: PictureChoice[], n: unknown): string | null => (typeof n === 'number' && Number.isInteger(n) ? (list[n - 1]?.id ?? null) : null);
