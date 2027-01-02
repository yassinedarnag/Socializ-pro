import { and, asc, count, desc, eq, inArray, lte, notInArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { brandPages, brandUpdates, customerBrandKits, posts } from '../db/schema.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { HttpError } from '../middleware/security.ts';
import { looksBroken, oldPricesIn, withNewPrices } from '../utils/brandWatch.ts';
import { compareText, pickOffers, suggestPages } from '../utils/competitors.ts';
import { validatePublicWebsiteUrl } from '../utils/saasGrowthEngine.ts';
import { newId } from './businessIntelligenceService.ts';
import { visit } from './competitorService.ts';

/**
 * What a business says on its own website, read again every day. Everything here belongs to one workspace:
 * the prices of one client never reach the texts of another.
 */
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const DAY = 86_400_000;
export const MAX_BRAND_PAGES = 5;
const MAX_FACTS = 20;
const KEEP_UPDATES = 30;
const OPEN = ['draft', 'pending_review', 'scheduled'];
const host = (url: string) => new URL(url).hostname.replace(/^www\./, '');
const lock = (tx: Tx, workspaceId: string) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`brand:${workspaceId}`}))`);

/** What AI may say about prices today: the lines with a price or an offer, from all watched pages. */
async function saveFacts(tx: Tx, workspaceId: string) {
  const pages = await tx.select({ text: brandPages.text }).from(brandPages).where(eq(brandPages.workspaceId, workspaceId)).orderBy(asc(brandPages.createdAt));
  const facts = [...new Set(pages.flatMap((p) => pickOffers(p.text.lines, MAX_FACTS)).map((l) => l.slice(0, 200)))].slice(0, MAX_FACTS);
  await tx.update(customerBrandKits).set({ websiteFacts: facts }).where(eq(customerBrandKits.workspaceId, workspaceId));
}

export async function watchPage(workspaceId: string, address: string) {
  const valid = validatePublicWebsiteUrl(/^https?:/i.test(address) ? address : `https://${address}`);
  if (valid.ok === false) throw new HttpError(400, valid.error);
  const seen = await visit(valid.url.split('#', 1)[0]);
  await db.transaction(async (tx) => {
    await lock(tx, workspaceId);
    const pages = await tx.select({ url: brandPages.url }).from(brandPages).where(eq(brandPages.workspaceId, workspaceId));
    if (pages.length >= MAX_BRAND_PAGES) throw new HttpError(409, `You can watch up to ${MAX_BRAND_PAGES} pages. Remove one first.`);
    if (pages.length > 0 && host(pages[0].url) !== host(seen.url)) throw new HttpError(409, 'All pages have to be from the same website.');
    const [row] = await tx.insert(brandPages).values({ id: newId('bpg'), workspaceId, url: seen.url, text: seen.text, ideas: suggestPages(seen.links, seen.url, [seen.url]), nextCheckAt: new Date(Date.now() + DAY) }).onConflictDoNothing().returning({ id: brandPages.id });
    if (!row) throw new HttpError(409, 'You already watch this page.');
    await saveFacts(tx, workspaceId);
  });
  return seen.url;
}

export async function unwatchPage(workspaceId: string, id: string): Promise<string> {
  return db.transaction(async (tx) => {
    await lock(tx, workspaceId);
    const [gone] = await tx.delete(brandPages).where(and(eq(brandPages.id, id), eq(brandPages.workspaceId, workspaceId))).returning({ url: brandPages.url });
    if (!gone) throw new HttpError(404, 'Page not found.');
    await saveFacts(tx, workspaceId);
    return gone.url;
  });
}

/** Reads a page again. A changed price goes into the main offer, and from then on into every new text. */
async function checkPage(page: typeof brandPages.$inferSelect): Promise<'changed' | 'same' | 'failed'> {
  const { workspaceId } = page;
  const of = eq(brandPages.id, page.id);
  const fail = async (reason: string) => {
    await db.update(brandPages).set({ lastError: reason, nextCheckAt: new Date(Date.now() + DAY) }).where(of);
    return 'failed' as const;
  };
  let seen: Awaited<ReturnType<typeof visit>>;
  try {
    seen = await visit(page.url);
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    return fail(err.message);
  }
  if (host(seen.url) !== host(page.url)) return fail(`The page now leads to another website (${host(seen.url)}).`);
  const broken = 'Almost all text is gone. Maybe the page is being repaired, so we look again tomorrow.';
  if (looksBroken(page.text, seen.text) && page.lastError !== broken) return fail(broken);

  const changed = await db.transaction(async (tx) => {
    await lock(tx, workspaceId);
    const [row] = await tx.select().from(brandPages).where(of);
    if (!row) return false; // removed meanwhile
    const changes = compareText(row.text, seen.text);
    const now = new Date();
    await tx.update(brandPages).set({ text: seen.text, ideas: suggestPages(seen.links, seen.url, [row.url]), lastError: '', checkedAt: now, nextCheckAt: new Date(now.getTime() + DAY) }).where(of);
    if (!changes) return false;
    await saveFacts(tx, workspaceId);
    const mine = eq(customerBrandKits.workspaceId, workspaceId);
    const [kit] = await tx.select({ offer: customerBrandKits.primaryOffer }).from(customerBrandKits).where(mine).for('update');
    const offer = withNewPrices(kit?.offer ?? '', changes.prices);
    const offerChanged = kit !== undefined && offer !== kit.offer;
    if (offerChanged) await tx.update(customerBrandKits).set({ primaryOffer: offer, updatedAt: now }).where(mine);
    const ofWorkspace = eq(brandUpdates.workspaceId, workspaceId);
    await tx.insert(brandUpdates).values({ id: newId('bup'), workspaceId, url: row.url, changes, ...(offerChanged && { offerBefore: kit.offer, offerAfter: offer }) });
    const keep = tx.select({ id: brandUpdates.id }).from(brandUpdates).where(ofWorkspace).orderBy(desc(brandUpdates.createdAt)).limit(KEEP_UPDATES);
    await tx.delete(brandUpdates).where(and(ofWorkspace, notInArray(brandUpdates.id, keep)));
    return true;
  });
  if (changed) broadcastWorkspaceEvent({ type: 'brand_updated', workspaceId, entityId: workspaceId, summary: 'Your website changed, and AI knows it.' });
  return changed ? 'changed' : 'same';
}

const WAIT_MS = 60_000;
export async function checkBrandNow(workspaceId: string) {
  const now = new Date();
  const pages = await db.transaction(async (tx) => {
    await lock(tx, workspaceId);
    const rows = await tx.select().from(brandPages).where(eq(brandPages.workspaceId, workspaceId));
    if (rows.length === 0) throw new HttpError(409, 'Add a page of your website first.');
    // Claimed by moving the next visit, so a double click opens the pages once.
    if (rows.some((p) => now.getTime() - p.checkedAt.getTime() < WAIT_MS || Math.abs(p.nextCheckAt.getTime() - now.getTime() - DAY) < WAIT_MS)) throw new HttpError(429, 'We just looked at these pages. Please wait a minute.');
    await tx.update(brandPages).set({ nextCheckAt: new Date(now.getTime() + DAY) }).where(eq(brandPages.workspaceId, workspaceId));
    return rows;
  });
  const results = await Promise.all(pages.map(checkPage));
  const n = (r: string) => results.filter((x) => x === r).length;
  return { changed: n('changed'), same: n('same'), failed: n('failed') };
}

/** Every page once a day. Runs under the lease of the autopilot, so on one server only. */
export async function checkDueBrandPages(isPaid: (workspaceId: string) => Promise<boolean>, now = new Date()): Promise<void> {
  const due = await db.select().from(brandPages).where(lte(brandPages.nextCheckAt, now)).orderBy(asc(brandPages.nextCheckAt)).limit(12);
  if (due.length === 0) return;
  await db.update(brandPages).set({ nextCheckAt: new Date(now.getTime() + DAY) }).where(inArray(brandPages.id, due.map((p) => p.id)));
  const work = async () => {
    for (let page = due.shift(); page; page = due.shift()) {
      try {
        if (await isPaid(page.workspaceId)) await checkPage(page);
      } catch (err) {
        console.error('Reading the website of a business failed', { pageId: page.id, err });
      }
    }
  };
  await Promise.all([work(), work(), work()]);
}

/** Posts that are not out yet and still show a price the website changed. */
export async function findOldPrices(workspaceId: string) {
  const updates = await db.select({ changes: brandUpdates.changes }).from(brandUpdates).where(eq(brandUpdates.workspaceId, workspaceId)).orderBy(desc(brandUpdates.createdAt)).limit(KEEP_UPDATES);
  const [{ facts } = { facts: [] as string[] }] = await db.select({ facts: customerBrandKits.websiteFacts }).from(customerBrandKits).where(eq(customerBrandKits.workspaceId, workspaceId));
  // A price that came back is not old.
  const prices = updates.flatMap((u) => u.changes.prices).filter((p) => !facts.some((f) => f.includes(p.from)));
  if (prices.length === 0) return [];
  const rows = await db.select({ id: posts.id, platform: posts.platform, caption: posts.caption, status: posts.status, scheduledFor: posts.scheduledFor }).from(posts).where(and(eq(posts.workspaceId, workspaceId), inArray(posts.status, OPEN))).limit(300);
  return rows.flatMap((p) => {
    const old = oldPricesIn(p.caption, prices);
    return old.length > 0 ? [{ ...p, caption: p.caption.slice(0, 160), old }] : [];
  });
}

/** Puts the new price into these posts. They have to be approved again, because the text is another one. */
export async function fixOldPrices(workspaceId: string): Promise<{ fixed: number; left: number }> {
  const updates = await db.select({ changes: brandUpdates.changes }).from(brandUpdates).where(eq(brandUpdates.workspaceId, workspaceId)).orderBy(asc(brandUpdates.createdAt));
  const found = await findOldPrices(workspaceId);
  let fixed = 0;
  for (const { id } of found) {
    fixed += await db.transaction(async (tx) => {
      const [post] = await tx.select().from(posts).where(and(eq(posts.id, id), eq(posts.workspaceId, workspaceId), inArray(posts.status, OPEN))).for('update');
      if (!post) return 0;
      const caption = updates.reduce((text, u) => withNewPrices(text, u.changes.prices), post.caption);
      const different = caption !== post.caption;
      // Where the new price is in doubt the post is only held back, and a person corrects it.
      await tx.update(posts).set({ caption, ...(different && { quality: null }), ...(post.status === 'scheduled' && { status: 'draft', approvedAt: null }) }).where(eq(posts.id, id));
      return Number(different);
    });
  }
  if (found.length > 0) broadcastWorkspaceEvent({ type: 'post_updated', workspaceId, entityId: workspaceId, summary: 'Prices in posts were updated.' });
  return { fixed, left: found.length - fixed };
}

export async function getBrandWatch(workspaceId: string) {
  const [pages, updates, [kit], oldPrices] = await Promise.all([
    db.select({ id: brandPages.id, url: brandPages.url, ideas: brandPages.ideas, error: brandPages.lastError, checkedAt: brandPages.checkedAt }).from(brandPages).where(eq(brandPages.workspaceId, workspaceId)).orderBy(asc(brandPages.createdAt)),
    db.select().from(brandUpdates).where(eq(brandUpdates.workspaceId, workspaceId)).orderBy(desc(brandUpdates.createdAt)).limit(10),
    db.select({ facts: customerBrandKits.websiteFacts, websiteUrl: customerBrandKits.websiteUrl }).from(customerBrandKits).where(eq(customerBrandKits.workspaceId, workspaceId)),
    findOldPrices(workspaceId),
  ]);
  return {
    pages: pages.map(({ ideas: _i, ...p }) => p),
    ideas: pages.length >= MAX_BRAND_PAGES ? [] : [...new Set(pages.flatMap((p) => p.ideas))].filter((u) => !pages.some((p) => p.url === u)).slice(0, 3),
    facts: kit?.facts ?? [],
    websiteUrl: kit?.websiteUrl ?? '',
    updates: updates.map(({ workspaceId: _w, ...u }) => u),
    oldPrices,
  };
}
export type BrandWatchData = Awaited<ReturnType<typeof getBrandWatch>>;
export const isWatching = async (workspaceId: string) => (await db.select({ n: count() }).from(brandPages).where(eq(brandPages.workspaceId, workspaceId)))[0].n > 0;
