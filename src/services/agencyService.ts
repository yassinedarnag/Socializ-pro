import crypto from 'node:crypto';
import dns from 'node:dns';
import { readLinks } from '../utils/socialAccounts.ts';
import { and, asc, count, desc, eq, gt, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import { roleCan } from '../config/customerRoles.ts';
import { getPublicAppUrl } from '../config/env.ts';
import { db } from '../db/index.ts';
import { agencyBrands, clientIntakes, customerBrandKits, posts, postComments, saasPlans, socialConnections, users, workspaces } from '../db/schema.ts';
import { seedWorkspaceIfNeeded } from '../db/seed.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { HttpError } from '../middleware/security.ts';
import { findAvoided, parseProposal, parseVoice, type BrandProposal, type ClientLine, type IntakeAnswers } from '../utils/brandVoice.ts';
import { checkPost } from '../utils/postPreview.ts';
import { writePost } from './postWriter.ts';
import { requirePicture } from './creativeService.ts';
import { ensureWorkspaceSubscription, getCustomerPortalOverview, getPayer, recordWorkspaceUsageDelta, scanWebsiteForBrandKit } from './saasPlatformService.ts';
import { getWorkspaceRole } from './teamService.ts';

/**
 * An agency is a workspace whose plan also covers other workspaces: its clients. Each client keeps everything
 * of its own (brand, voice, pictures, accounts, posts, leads), because all of that hangs on its workspace.
 * Only the plan, its limits and the seats are shared.
 */
export const NO_OWN_PLAN = 'This client is part of the plan of your agency. Open your agency to change the plan.';
const INTAKE_DAYS = 30;
const MAX_INTAKES = 60;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const newId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
export const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');
export const newToken = () => crypto.randomBytes(24).toString('base64url');

export async function countClients(agencyId: string, executor: Pick<typeof db, 'select'> = db): Promise<number> {
  const [row] = await executor.select({ n: count() }).from(workspaces).where(eq(workspaces.billingWorkspaceId, agencyId));
  return row.n;
}

/** The pages for agencies work in the agency itself, not inside one of its clients. */
export async function requireAgency(workspaceId: string): Promise<void> {
  if ((await getPayer(workspaceId)) !== workspaceId) throw new HttpError(409, 'Open your agency first. You are in the workspace of one client.');
}

// ---- clients ----

export async function getClientLimit(agencyId: string) {
  const sub = await ensureWorkspaceSubscription(agencyId);
  const [[plan], used] = await Promise.all([db.select({ name: saasPlans.name, limit: saasPlans.maxClients }).from(saasPlans).where(eq(saasPlans.id, sub.planId)), countClients(agencyId)]);
  const limit = plan?.limit ?? 0;
  return { plan: plan?.name ?? '', used, limit, remaining: Math.max(0, limit - used) };
}

export async function getAgency(agencyId: string, now = new Date()) {
  const rows = await db
    .select({ id: workspaces.id, name: workspaces.name, createdAt: workspaces.createdAt, businessName: customerBrandKits.businessName, logoId: customerBrandKits.logoId, color: customerBrandKits.primaryColor, websiteUrl: customerBrandKits.websiteUrl })
    .from(workspaces)
    .leftJoin(customerBrandKits, eq(customerBrandKits.workspaceId, workspaces.id))
    .where(eq(workspaces.billingWorkspaceId, agencyId))
    .orderBy(asc(workspaces.name));
  const ids = rows.map((r) => r.id);
  const returned = sql`exists (select 1 from ${postComments} where ${postComments.postId} = ${posts.id} and ${postComments.clientVisible})`;
  const n = (condition: ReturnType<typeof sql>) => sql<number>`(count(*) filter (where ${condition}))::int`;
  const [work, links, intakes, limits] = await Promise.all([
    ids.length === 0
      ? []
      : db
          .select({
            workspaceId: posts.workspaceId,
            drafts: n(sql`${posts.status} = 'draft'`),
            waiting: n(sql`${posts.status} = 'pending_review'`),
            sentBack: n(sql`${posts.status} = 'draft' and ${returned}`),
            approved: n(sql`${posts.status} in ('scheduled', 'publishing')`),
            failed: n(sql`${posts.status} = 'failed'`),
            published: n(sql`${posts.status} = 'published' and ${posts.publishedAt} >= ${new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()}::timestamp`),
          })
          .from(posts)
          .where(inArray(posts.workspaceId, ids))
          .groupBy(posts.workspaceId),
    ids.length === 0 ? [] : db.select({ workspaceId: socialConnections.workspaceId, platform: socialConnections.platform, expiresAt: socialConnections.expiresAt }).from(socialConnections).where(inArray(socialConnections.workspaceId, ids)),
    db
      .select({ id: clientIntakes.id, name: clientIntakes.name, websiteUrl: clientIntakes.websiteUrl, status: clientIntakes.status, expiresAt: clientIntakes.expiresAt, answers: clientIntakes.answers, proposal: clientIntakes.proposal, note: clientIntakes.note, createdAt: clientIntakes.createdAt })
      .from(clientIntakes)
      .where(eq(clientIntakes.workspaceId, agencyId))
      .orderBy(desc(clientIntakes.createdAt)),
    getClientLimit(agencyId),
  ]);
  return {
    limits,
    clients: rows.map((r) => {
      const { workspaceId: _ws, ...posts } = work.find((w) => w.workspaceId === r.id) ?? { workspaceId: r.id, drafts: 0, waiting: 0, sentBack: 0, approved: 0, failed: 0, published: 0 };
      return { ...r, businessName: r.businessName || r.name, posts, links: readLinks(links.filter((l) => l.workspaceId === r.id), now) };
    }),
    intakes: intakes.map((i) => ({ ...i, expired: i.status === 'waiting' && (!i.expiresAt || i.expiresAt <= now) })),
  };
}

/** A new workspace of its own, on the plan of the agency. */
async function createClient(tx: Tx, agencyId: string, planId: string, kit: BrandProposal, websiteUrl: string) {
  const [agency] = await tx.select({ ownerUid: workspaces.ownerUid, currency: workspaces.currency, timezone: workspaces.timezone }).from(workspaces).where(eq(workspaces.id, agencyId)).for('update');
  const [plan] = await tx.select({ name: saasPlans.name, limit: saasPlans.maxClients }).from(saasPlans).where(eq(saasPlans.id, planId));
  const limit = plan?.limit ?? 0;
  if ((await countClients(agencyId, tx)) >= limit) throw new HttpError(402, `Your plan ${plan?.name ?? ''} includes ${limit} clients. Choose a bigger plan to add more.`);
  const id = `ws-${crypto.randomUUID().slice(0, 12)}`;
  const name = kit.businessName;
  await tx.insert(workspaces).values({
    id,
    ownerUid: agency.ownerUid,
    billingWorkspaceId: agencyId,
    name,
    slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'client',
    type: 'customer_workspace',
    industry: kit.industry || 'Digital Marketing',
    plan: 'client',
    monthlyFee: 0,
    currency: agency.currency,
    timezone: agency.timezone,
    status: 'active',
  });
  await tx.insert(customerBrandKits).values({
    id: newId('brk'),
    workspaceId: id,
    ...kit,
    websiteUrl,
    brandVoice: kit.brandVoice || 'Clear, friendly and helpful',
    contentPillars: kit.contentPillars.length > 0 ? kit.contentPillars : ['Problem & Pain Point', 'How-To Tips', 'Customer Proof', 'Direct Offer'],
    preferredPlatforms: kit.preferredPlatforms.length > 0 ? kit.preferredPlatforms : ['Instagram', 'LinkedIn', 'TikTok'],
    onboardingCompleted: true,
    guideClosedAt: new Date(),
  });
  return { id, ownerUid: agency.ownerUid, name };
}

/** Everything of this client is deleted for good. The name has to be typed, as for an account. */
export async function deleteClient(agencyId: string, clientId: string, confirmName: string): Promise<string> {
  const mine = and(eq(workspaces.id, clientId), eq(workspaces.billingWorkspaceId, agencyId));
  const [client] = await db.select({ name: workspaces.name }).from(workspaces).where(mine);
  if (!client) throw new HttpError(404, 'Client not found.');
  if (confirmName.trim() !== client.name) throw new HttpError(400, 'Type the name of the client exactly as it is shown.');
  await db.delete(workspaces).where(mine);
  return client.name;
}

// ---- new clients: from a form, a website, or a list ----

const mineIntake = (agencyId: string, id: string) => and(eq(clientIntakes.id, id), eq(clientIntakes.workspaceId, agencyId));

async function requireRoom(tx: Tx, agencyId: string, more: number) {
  await tx.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, agencyId)).for('update');
  const [open] = await tx.select({ n: count() }).from(clientIntakes).where(eq(clientIntakes.workspaceId, agencyId));
  if (open.n + more > MAX_INTAKES) throw new HttpError(409, `At most ${MAX_INTAKES} new clients can wait here. Finish or remove some first.`);
}

export async function addIntakes(agencyId: string, lines: ClientLine[]) {
  return db.transaction(async (tx) => {
    await requireRoom(tx, agencyId, lines.length);
    return tx.insert(clientIntakes).values(lines.map((l) => ({ id: newId('int'), workspaceId: agencyId, name: l.name, websiteUrl: l.websiteUrl }))).returning({ id: clientIntakes.id, name: clientIntakes.name });
  });
}

/** A form for one new client. The link works for 30 days, until the client has sent it. */
export async function addIntakeLink(agencyId: string, name: string, autoStart: '' | 'team' | 'client' = '') {
  const token = newToken();
  const id = newId('int');
  await db.transaction(async (tx) => {
    await requireRoom(tx, agencyId, 1);
    await tx.insert(clientIntakes).values({ id, workspaceId: agencyId, name, autoStart, status: 'waiting', tokenHash: hashToken(token), expiresAt: new Date(Date.now() + INTAKE_DAYS * 86_400_000) });
  });
  return { id, token };
}

export async function findIntakeForm(token: string) {
  const [row] = await db
    .select({ id: clientIntakes.id, name: clientIntakes.name, agencyId: clientIntakes.workspaceId, autoStart: clientIntakes.autoStart })
    .from(clientIntakes)
    .innerJoin(workspaces, eq(workspaces.id, clientIntakes.workspaceId))
    .where(and(eq(clientIntakes.tokenHash, hashToken(token)), eq(clientIntakes.status, 'waiting'), gt(clientIntakes.expiresAt, new Date()), eq(workspaces.status, 'active')));
  if (!row) throw new HttpError(404, 'This form was already sent, or the link has expired. Ask for a new one.');
  return row;
}

/** What the client typed is kept first. Reading the website comes after, and can be repeated by the agency. */
export async function sendIntakeForm(token: string, input: { name: string; websiteUrl: string; answers: IntakeAnswers }) {
  const form = await findIntakeForm(token);
  const [saved] = await db
    .update(clientIntakes)
    .set({ name: input.name, websiteUrl: input.websiteUrl, answers: input.answers, status: 'received', tokenHash: null, expiresAt: null })
    .where(and(eq(clientIntakes.id, form.id), eq(clientIntakes.status, 'waiting')))
    .returning();
  if (!saved) throw new HttpError(404, 'This form was already sent, or the link has expired. Ask for a new one.');
  broadcastWorkspaceEvent({ type: 'clients_updated', workspaceId: form.agencyId, entityId: saved.id, summary: `${saved.name} sent the form for new clients.` });
  return { id: saved.id, agencyId: form.agencyId, name: saved.name, autoStart: saved.autoStart };
}

export async function readIntake(agencyId: string, id: string) {
  const [intake] = await db.select().from(clientIntakes).where(mineIntake(agencyId, id));
  if (!intake) throw new HttpError(404, 'This new client was not found.');
  if (intake.status === 'waiting') throw new HttpError(409, 'This client has not sent the form yet.');
  const a = intake.answers;
  const known = a ? [`Name: ${intake.name}`, a.offer && `Offer: ${a.offer}`, a.audience && `Customers: ${a.audience}`, a.avoid && `Must not appear in texts: ${a.avoid}`].filter(Boolean).join('\n') : '';
  const scan = intake.websiteUrl ? await scanWebsiteForBrandKit(agencyId, intake.websiteUrl, known) : null;
  const s = scan?.suggested ?? {};
  const voice = parseVoice(s.voiceProfile);
  // The client's own words count more than what AI made of the website.
  const proposal = parseProposal({
    ...s,
    businessName: intake.name,
    primaryOffer: a?.offer || s.primaryOffer,
    targetAudience: a?.audience || s.targetAudience,
    voiceProfile: { ...voice, avoid: [...(a?.avoid ? a.avoid.split(/[,;\n]/) : []), ...voice.avoid] },
  });
  const note = scan?.note ?? 'No website was given. Fill in the fields yourself.';
  const [saved] = await db.update(clientIntakes).set({ proposal, note, status: 'ready' }).where(mineIntake(agencyId, id)).returning({ id: clientIntakes.id });
  if (!saved) throw new HttpError(404, 'This new client was not found.');
  broadcastWorkspaceEvent({ type: 'clients_updated', workspaceId: agencyId, entityId: id, summary: `The proposal for ${intake.name} is ready.` });
  return { proposal, note, byAi: scan?.byAi ?? false, contactName: a?.contactName ?? '' };
}

/** Makes the workspace from the proposal as the agency checked and changed it. */
export async function acceptIntake(agencyId: string, id: string, raw: unknown) {
  const kit = parseProposal(raw);
  if (!kit.businessName) throw new HttpError(400, 'Give the client a name.');
  const { planId } = await ensureWorkspaceSubscription(agencyId);
  const client = await db.transaction(async (tx) => {
    const [intake] = await tx.delete(clientIntakes).where(and(mineIntake(agencyId, id), ne(clientIntakes.status, 'waiting'))).returning();
    if (!intake) throw new HttpError(404, 'This new client was not found. It may have been added already.');
    return createClient(tx, agencyId, planId, kit, intake.websiteUrl);
  });
  const [owner] = await db.select({ email: users.email, displayName: users.displayName }).from(users).where(eq(users.uid, client.ownerUid));
  await seedWorkspaceIfNeeded(client.id, client.ownerUid, owner.email, owner.displayName || '', client.name, 'customer_workspace', false);
  return client;
}

export async function removeIntake(agencyId: string, id: string): Promise<void> {
  const [gone] = await db.delete(clientIntakes).where(mineIntake(agencyId, id)).returning({ id: clientIntakes.id });
  if (!gone) throw new HttpError(404, 'This new client was not found.');
}

// ---- one post for several clients ----

export interface CrossPost {
  clientIds: string[];
  platforms: string[];
  /** The same text for all, or an idea that is written again in the voice of each client. */
  mode: 'same' | 'adapt';
  text: string;
  hashtags: string;
  scheduledFor: string;
  toClient: boolean;
}

/** Saves a copy for each client. Every client approves its own, and nothing goes out before that. */
export async function crossPost(agencyId: string, uid: string, input: CrossPost) {
  const chosen = await db.select({ id: workspaces.id }).from(workspaces).where(and(inArray(workspaces.id, input.clientIds), eq(workspaces.billingWorkspaceId, agencyId)));
  if (chosen.length !== new Set(input.clientIds).size) throw new HttpError(404, 'One of these clients was not found. Load the page again.');
  for (const { id } of chosen) {
    const role = await getWorkspaceRole(id, uid);
    if (!role || !roleCan(role, 'content')) throw new HttpError(403, 'You cannot write posts for one of these clients.');
  }
  const total = chosen.length * input.platforms.length;
  const { quotas } = await getCustomerPortalOverview(agencyId);
  if (quotas.posts.remaining < total) throw new HttpError(402, `You have ${quotas.posts.remaining} posts left this month, and this needs ${total}.`);

  const written = [];
  for (const { id } of chosen) {
    const overview = await getCustomerPortalOverview(id);
    const businessName = overview.brandKit.businessName || overview.workspace.name;
    const fill = (s: string) => s.replaceAll('{business}', businessName);
    const post =
      input.mode === 'adapt'
        ? await writePost(overview, id, input.platforms[0], 'post', fill(input.text))
        : { caption: fill(input.text), hashtags: fill(input.hashtags), generatedBy: 'manual' };
    const voice = parseVoice(overview.brandKit.voiceProfile);
    written.push({
      workspaceId: id,
      name: businessName,
      ...post,
      avoided: findAvoided(`${post.caption} ${post.hashtags}`, voice.avoid),
      problems: input.platforms.flatMap((p) => checkPost(p, { caption: post.caption, hashtags: post.hashtags, imageId: null, videoId: null })).filter((c) => c.level === 'problem').map((c) => c.text),
    });
  }
  await db.insert(posts).values(
    written.flatMap((w) =>
      input.platforms.map((platform) => ({
        id: `pst-${crypto.randomUUID().slice(0, 10)}`,
        workspaceId: w.workspaceId,
        platform,
        handle: `@${w.name.toLowerCase().replace(/[^a-z0-9]/g, '') || 'brand'}`,
        caption: w.caption,
        hashtags: w.hashtags,
        // A text with a word this client never wants stays with the team.
        status: input.toClient && w.avoided.length === 0 ? 'pending_review' : 'draft',
        scheduledFor: input.scheduledFor,
        publishMode: 'manual_draft',
      })),
    ),
  );
  await recordWorkspaceUsageDelta(agencyId, { postsCreated: total });
  for (const w of written) broadcastWorkspaceEvent({ type: 'post_created', workspaceId: w.workspaceId, summary: 'Created posts for several clients.' });
  return { saved: total, clients: written.map(({ workspaceId, name, caption, generatedBy, avoided, problems }) => ({ id: workspaceId, name, caption, source: generatedBy === 'manual' ? 'same' : generatedBy === 'smart_template' ? 'template' : 'ai', avoided, problems: [...new Set(problems)] })) };
}

// ---- the agency's own brand ----

export interface ShownBrand {
  name: string;
  logoId: string | null;
  color: string;
}
const DEFAULT_COLOR = '#1c4b80';
const DOMAIN_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const recordName = (domain: string) => `_growth-studio.${domain}`;

/** What people see instead of our name, or null for an agency that did not set up its own. */
export async function getAgencyBrand(workspaceId: string): Promise<(ShownBrand & { linkBase: string | null }) | null> {
  const [row] = await db.select().from(agencyBrands).where(eq(agencyBrands.workspaceId, await getPayer(workspaceId)));
  if (!row?.name) return null;
  return { name: row.name, logoId: row.logoId, color: row.color, linkBase: row.domain && row.domainVerifiedAt ? `https://${row.domain}` : null };
}

export async function getBrandSettings(agencyId: string) {
  const [row] = await db.select().from(agencyBrands).where(eq(agencyBrands.workspaceId, agencyId));
  const app = getPublicAppUrl();
  return {
    name: row?.name ?? '',
    logoId: row?.logoId ?? null,
    color: row?.color ?? DEFAULT_COLOR,
    domain: row?.domain ? { name: row.domain, verifiedAt: row.domainVerifiedAt, record: { name: recordName(row.domain), value: row.domainToken ?? '' }, target: app ? new URL(app).hostname : null } : null,
  };
}

export async function saveAgencyBrand(agencyId: string, brand: ShownBrand) {
  await requirePicture(agencyId, brand.logoId);
  const set = { ...brand, updatedAt: new Date() };
  await db.insert(agencyBrands).values({ workspaceId: agencyId, ...set }).onConflictDoUpdate({ target: agencyBrands.workspaceId, set });
}

/** Nothing happens with a domain before its owner proved it with a DNS record. Empty removes it. */
export async function setDomain(agencyId: string, raw: string) {
  const domain = raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '').replace(/\.$/, '');
  if (domain && !DOMAIN_RE.test(domain)) throw new HttpError(400, 'Type an address such as clients.youragency.com.');
  const app = getPublicAppUrl();
  if (domain && app && domain === new URL(app).hostname) throw new HttpError(400, 'This is the address of the platform itself. Use one of your own.');
  const [now] = await db.select({ domain: agencyBrands.domain }).from(agencyBrands).where(eq(agencyBrands.workspaceId, agencyId));
  if (domain && now?.domain === domain) return;
  const set = { domain: domain || null, domainToken: domain ? `growth-studio-${crypto.randomBytes(16).toString('hex')}` : null, domainVerifiedAt: null, updatedAt: new Date() };
  await db.insert(agencyBrands).values({ workspaceId: agencyId, ...set }).onConflictDoUpdate({ target: agencyBrands.workspaceId, set });
}

export async function verifyDomain(agencyId: string, lookup: (name: string) => Promise<string[][]> = (name) => dns.promises.resolveTxt(name)): Promise<{ ok: boolean; note: string }> {
  const [row] = await db.select().from(agencyBrands).where(eq(agencyBrands.workspaceId, agencyId));
  if (!row?.domain || !row.domainToken) throw new HttpError(400, 'Type your address first.');
  if (row.domainVerifiedAt) return { ok: true, note: 'This address is yours.' };
  const found = await lookup(recordName(row.domain)).catch(() => []);
  if (!found.some((parts) => parts.join('').trim() === row.domainToken)) return { ok: false, note: 'The record was not found yet. It can take some hours until a new record is seen everywhere.' };
  try {
    await db.update(agencyBrands).set({ domainVerifiedAt: new Date() }).where(and(eq(agencyBrands.workspaceId, agencyId), eq(agencyBrands.domainToken, row.domainToken)));
  } catch {
    throw new HttpError(409, 'This address is already used by another agency. Please contact support.');
  }
  return { ok: true, note: 'This address is yours.' };
}

export async function findBrandByHost(host: string): Promise<ShownBrand | null> {
  if (!DOMAIN_RE.test(host)) return null;
  const [row] = await db
    .select({ name: agencyBrands.name, logoId: agencyBrands.logoId, color: agencyBrands.color })
    .from(agencyBrands)
    .innerJoin(workspaces, eq(workspaces.id, agencyBrands.workspaceId))
    .where(and(eq(agencyBrands.domain, host), isNotNull(agencyBrands.domainVerifiedAt), eq(workspaces.status, 'active')));
  return row ?? null;
}
