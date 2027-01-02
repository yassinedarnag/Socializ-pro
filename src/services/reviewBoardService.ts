import crypto from 'node:crypto';
import { AUTO_NETWORKS, connectionKey } from '../utils/socialAccounts.ts';
import { and, asc, desc, eq, gt, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { auditLogs, brandAssets, customerBrandKits, postComments, postVersions, posts, reviewLinks, socialConnections, workspaces } from '../db/schema.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { HttpError } from '../middleware/security.ts';
import { getAgencyBrand, hashToken, newToken } from './agencyService.ts';
import { recordActivity } from './businessIntelligenceService.ts';
import { sameVersion } from '../utils/postVersions.ts';

/** The page where a client looks at posts and answers: with a personal link, the link of the workspace, or a login. */
export interface Reviewer {
  workspaceId: string;
  /** For the history: who decided. */
  uid: string;
  name: string;
  canApprove: boolean;
  /** May let AI change a post. */
  aiChanges: boolean;
  /** What they get to see. Drafts only through the older link for the whole workspace. */
  statuses: string[];
  /** Until when the link works. */
  until: Date | null;
}
export const REVIEW_TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;
const SENT = ['pending_review', 'scheduled'];
const gone = () => new HttpError(404, 'This link does not work any more. Ask for a new one.');

export async function findReviewer(token: string): Promise<Reviewer> {
  if (!REVIEW_TOKEN_RE.test(token)) throw gone();
  const [[link], [ws]] = await Promise.all([
    db
      .select({ link: reviewLinks })
      .from(reviewLinks)
      .innerJoin(workspaces, eq(workspaces.id, reviewLinks.workspaceId))
      .where(and(eq(reviewLinks.tokenHash, hashToken(token)), gt(reviewLinks.expiresAt, new Date()), eq(workspaces.status, 'active'))),
    db.select({ id: workspaces.id }).from(workspaces).where(and(eq(workspaces.approvalBoardToken, token), eq(workspaces.status, 'active'))),
  ]);
  if (link) return { workspaceId: link.link.workspaceId, uid: `link:${link.link.id}`, name: link.link.name, canApprove: link.link.canApprove, aiChanges: link.link.aiChanges, statuses: SENT, until: link.link.expiresAt };
  if (ws) return { workspaceId: ws.id, uid: 'link:shared', name: 'Client', canApprove: true, aiChanges: false, statuses: ['draft', ...SENT], until: null };
  throw gone();
}

export const loginReviewer = (workspaceId: string, user: { uid: string; name: string }): Reviewer => ({ workspaceId, ...user, canApprove: true, aiChanges: true, statuses: SENT, until: null });

/** Changes with everything an approval covers, so nobody approves something other than what they saw. */
export const stampOf = (p: Pick<typeof posts.$inferSelect, 'platform' | 'caption' | 'hashtags' | 'imageId' | 'videoId' | 'scheduledFor'>) =>
  crypto.createHash('sha256').update(JSON.stringify([p.platform, p.caption, p.hashtags, p.imageId, p.videoId, p.scheduledFor])).digest('hex').slice(0, 20);

export async function getBoard(reviewer: Reviewer) {
  const { workspaceId } = reviewer;
  if (reviewer.uid.startsWith('link:') && reviewer.uid !== 'link:shared') await db.update(reviewLinks).set({ lastOpenedAt: new Date() }).where(eq(reviewLinks.id, reviewer.uid.slice(5)));
  const [[ws], rows, accounts, agency] = await Promise.all([
    db
      .select({ name: workspaces.name, businessName: customerBrandKits.businessName, color: customerBrandKits.primaryColor, logoId: customerBrandKits.logoId })
      .from(workspaces)
      .leftJoin(customerBrandKits, eq(customerBrandKits.workspaceId, workspaces.id))
      .where(eq(workspaces.id, workspaceId)),
    db
      .select({ post: posts, imageAlt: brandAssets.alt })
      .from(posts)
      .leftJoin(brandAssets, eq(brandAssets.id, posts.imageId))
      .where(and(eq(posts.workspaceId, workspaceId), inArray(posts.status, reviewer.statuses)))
      .orderBy(desc(posts.createdAt), posts.id)
      .limit(60),
    db.select({ platform: socialConnections.platform, name: socialConnections.displayName }).from(socialConnections).where(and(eq(socialConnections.workspaceId, workspaceId), inArray(socialConnections.platform, AUTO_NETWORKS.map(connectionKey)))),
    getAgencyBrand(workspaceId),
  ]);
  // In the order they go out, so a post keeps its place when it is changed.
  rows.sort((a, b) => a.post.scheduledFor.localeCompare(b.post.scheduledFor) || a.post.id.localeCompare(b.post.id));
  const ids = rows.map((r) => r.post.id);
  // Only what was meant for the client. What the team writes to each other stays with the team.
  const undo = ids.length === 0 || !reviewer.aiChanges ? [] : await db.selectDistinctOn([postVersions.postId], { postId: postVersions.postId, by: postVersions.byUid, undoneAt: postVersions.undoneAt, after: postVersions.after }).from(postVersions).where(and(inArray(postVersions.postId, ids), eq(postVersions.reason, 'client'))).orderBy(postVersions.postId, desc(postVersions.createdAt));
  const comments = ids.length === 0 ? [] : await db.select({ id: postComments.id, postId: postComments.postId, authorName: postComments.authorName, body: postComments.body, createdAt: postComments.createdAt }).from(postComments).where(and(inArray(postComments.postId, ids), eq(postComments.clientVisible, true))).orderBy(asc(postComments.createdAt));
  return {
    businessName: ws.businessName || ws.name,
    primaryColor: /^#[0-9a-fA-F]{6}$/.test(ws.color || '') ? ws.color! : '#f97316',
    logoId: ws.logoId,
    accountNames: Object.fromEntries(accounts.map((a) => [a.platform, a.name])),
    agency: agency && { name: agency.name, logoId: agency.logoId, color: agency.color },
    reviewer: { name: reviewer.uid === 'link:shared' ? null : reviewer.name, canApprove: reviewer.canApprove, aiChanges: reviewer.aiChanges, until: reviewer.until },
    posts: rows.map(({ post: p, imageAlt }) => ({
      id: p.id,
      platform: p.platform,
      handle: p.handle,
      caption: p.caption,
      hashtags: p.hashtags,
      scheduledFor: p.scheduledFor,
      status: p.status,
      imageId: p.imageId,
      imageAlt,
      hasVideo: p.videoId !== null,
      stamp: stampOf(p),
      // Their own last change by AI, as long as nobody changed the post since.
      canUndo: undo.some((u) => u.postId === p.id && u.by === reviewer.uid && !u.undoneAt && sameVersion(u.after, p)),
      comments: comments.filter((c) => c.postId === p.id).map(({ postId: _p, ...c }) => c),
    })),
  };
}

export interface Decision {
  action: 'approve' | 'request_changes' | 'comment';
  posts: Array<{ id: string; stamp?: string }>;
  comment: string;
}

export async function decide(reviewer: Reviewer, { action, posts: asked, comment }: Decision) {
  const { workspaceId } = reviewer;
  if (action === 'approve' && !reviewer.canApprove) throw new HttpError(403, 'With this link you can comment and ask for changes, but not approve.');
  const { done, changed } = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(posts)
      .where(and(eq(posts.workspaceId, workspaceId), inArray(posts.id, asked.map((p) => p.id)), inArray(posts.status, reviewer.statuses)))
      .orderBy(asc(posts.id))
      .for('update');
    const same = rows.filter((r) => { const { stamp } = asked.find((a) => a.id === r.id)!; return stamp === undefined || stamp === stampOf(r); });
    const ids = (action === 'comment' ? rows : same).map((r) => r.id);
    if (ids.length > 0) {
      if (action !== 'comment') await tx.update(posts).set({ status: action === 'approve' ? 'scheduled' : 'draft', approvedAt: action === 'approve' ? new Date() : null, publishError: null }).where(inArray(posts.id, ids));
      if (comment) await tx.insert(postComments).values(ids.map((postId) => ({ id: `cmt-${crypto.randomUUID().slice(0, 18)}`, workspaceId, postId, authorUid: reviewer.uid, authorName: reviewer.name, body: comment, clientVisible: true })));
      if (action === 'request_changes') for (const id of ids) await recordActivity(tx, { workspaceId, type: 'post.changes_requested', entityType: 'post', entityId: id });
      const what = { approve: 'Approved', request_changes: 'Asked for changes to', comment: 'Commented on' }[action];
      await tx.insert(auditLogs).values({ id: `aud-${crypto.randomUUID().slice(0, 18)}`, workspaceId, actorUid: reviewer.uid, actorName: `${reviewer.name} (client)`, action: `customer.client_${action}`, entityType: 'post', entityId: ids[0], details: `${what} ${ids.length} post(s).${comment ? ` "${comment.slice(0, 120)}"` : ''}` });
    }
    return { done: ids.length, changed: asked.length - ids.length };
  });
  if (done > 0) {
    const what = { approve: 'approved', request_changes: 'requested edits on', comment: 'commented on' }[action];
    broadcastWorkspaceEvent({ type: 'posts_client_approved', workspaceId, summary: `${reviewer.name} ${what} ${done} post(s).` });
  }
  return { ok: true, updatedCount: done, changedCount: changed, ...(action !== 'comment' && { status: action === 'approve' ? 'scheduled' : 'draft' }) };
}

// ---- personal links ----

export async function listReviewLinks(workspaceId: string) {
  return db
    .select({ id: reviewLinks.id, name: reviewLinks.name, canApprove: reviewLinks.canApprove, aiChanges: reviewLinks.aiChanges, expiresAt: reviewLinks.expiresAt, lastOpenedAt: reviewLinks.lastOpenedAt })
    .from(reviewLinks)
    .where(eq(reviewLinks.workspaceId, workspaceId))
    .orderBy(asc(reviewLinks.createdAt));
}

const MAX_LINKS = 30;
export async function addReviewLink(workspaceId: string, input: { name: string; canApprove: boolean; aiChanges: boolean; days: number }) {
  if ((await listReviewLinks(workspaceId)).length >= MAX_LINKS) throw new HttpError(409, `At most ${MAX_LINKS} links. Remove one first.`);
  const token = newToken();
  const id = `rvl-${crypto.randomUUID().slice(0, 12)}`;
  await db.insert(reviewLinks).values({ id, workspaceId, name: input.name, canApprove: input.canApprove, aiChanges: input.aiChanges, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + input.days * 86_400_000) });
  return { id, token };
}

export async function removeReviewLink(workspaceId: string, id: string): Promise<string> {
  const [link] = await db.delete(reviewLinks).where(and(eq(reviewLinks.id, id), eq(reviewLinks.workspaceId, workspaceId))).returning({ name: reviewLinks.name });
  if (!link) throw new HttpError(404, 'This link was not found.');
  return link.name;
}
