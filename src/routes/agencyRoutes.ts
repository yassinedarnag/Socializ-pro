import type { Express, Request, Response } from 'express';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { posts } from '../db/schema.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import { HttpError } from '../middleware/security.ts';
import { assertEnumValue, assertNonEmptyString, optionalString } from '../middleware/validate.ts';
import {
  acceptIntake,
  addIntakeLink,
  addIntakes,
  crossPost,
  deleteClient,
  findBrandByHost,
  findIntakeForm,
  getAgency,
  getAgencyBrand,
  getBrandSettings,
  getClientLimit,
  readIntake,
  removeIntake,
  requireAgency,
  saveAgencyBrand,
  sendIntakeForm,
  setDomain,
  verifyDomain,
} from '../services/agencyService.ts';
import { addReviewLink, decide, findReviewer, getBoard, listReviewLinks, loginReviewer, removeReviewLink, REVIEW_TOKEN_RE, type Decision, type Reviewer } from '../services/reviewBoardService.ts';
import { ensureWorkspaceSubscription } from '../services/saasPlatformService.ts';
import { loadBoardVideo } from '../services/videoService.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { parseClientLines } from '../utils/brandVoice.ts';
import { rulesOf } from '../utils/postPreview.ts';
import { isSchedule } from '../utils/postTime.ts';
import { evaluateEntitlement, validatePublicWebsiteUrl } from '../utils/saasGrowthEngine.ts';
import { sendFile } from './mediaJobRoutes.ts';
import { sendError, workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

type Limit = (bucket: string, maxRequests: number) => any;
const PLATFORMS = ['Instagram', 'LinkedIn', 'TikTok', 'X', 'Facebook', 'YouTube'];

/** An empty website is fine. Anything else has to be a public address. */
function readWebsite(raw: unknown): string {
  const typed = optionalString(raw, 'websiteUrl', { maxLen: 300 });
  if (!typed) return '';
  const check = validatePublicWebsiteUrl(/^https?:/i.test(typed) ? typed : `https://${typed}`);
  if (!check.ok) throw new HttpError(400, check.error);
  return check.url;
}

function readDecision(body: any): Decision {
  const action = assertEnumValue(body?.action, 'action', ['approve', 'request_changes', 'comment']);
  const valid = (id: unknown): id is string => typeof id === 'string' && /^pst-[a-zA-Z0-9_-]{3,40}$/.test(id);
  const asked: Decision['posts'] = Array.isArray(body.posts)
    ? body.posts.filter((p: any) => valid(p?.id)).map((p: any) => ({ id: p.id, stamp: String(p.stamp ?? '') }))
    : Array.isArray(body.postIds) ? body.postIds.filter(valid).map((id: string) => ({ id })) : [];
  const posts = [...new Map(asked.map((p) => [p.id, p])).values()].slice(0, 60);
  if (posts.length === 0) throw new HttpError(400, 'Choose at least one post.');
  const comment = optionalString(body.comment, 'comment', { maxLen: 1000 }) ?? '';
  if (action === 'comment' && !comment) throw new HttpError(400, 'Write your comment first.');
  return { action, posts, comment };
}

/** Pages for people without an account: the review page, the intake form, and whose brand an address shows. */
export function registerPublicAgencyRoutes(app: Express, limit: Limit) {
  const open = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await fn(req, res);
    } catch (err) {
      sendError(res, err, 'Something went wrong. Please try again.');
    }
  };
  const tokenOf = (req: Request) => {
    const token = String(req.params.token ?? '');
    if (!REVIEW_TOKEN_RE.test(token)) throw new HttpError(404, 'This link does not work any more. Ask for a new one.');
    return token;
  };
  const board = '/api/public/approval-board/:token';
  app.get(board, limit('public_approval_read', 60), open(async (req, res) => res.json(await getBoard(await findReviewer(tokenOf(req))))));
  app.get(`${board}/posts/:id/video`, limit('public_approval_read', 60), open(async (req, res) => sendFile(res, await videoFor(await findReviewer(tokenOf(req)), String(req.params.id)))));
  app.post(`${board}/approve`, limit('public_approval_write', 20), open(async (req, res) => answer(res, await findReviewer(tokenOf(req)), req.body)));

  const intake = '/api/public/intake/:token';
  app.get(intake, limit('public_intake_read', 60), open(async (req, res) => {
    const form = await findIntakeForm(tokenOf(req));
    const brand = await getAgencyBrand(form.agencyId);
    res.json({ name: form.name, agency: brand && { name: brand.name, logoId: brand.logoId, color: brand.color } });
  }));
  app.post(intake, limit('public_intake_write', 10), open(async (req, res) => {
    const b = req.body ?? {};
    const sent = await sendIntakeForm(tokenOf(req), {
      name: assertNonEmptyString(b.name, 'name', { maxLen: 80 }),
      websiteUrl: readWebsite(b.websiteUrl),
      answers: {
        contactName: optionalString(b.contactName, 'contactName', { maxLen: 100 }) ?? '',
        offer: optionalString(b.offer, 'offer', { maxLen: 400 }) ?? '',
        audience: optionalString(b.audience, 'audience', { maxLen: 400 }) ?? '',
        avoid: optionalString(b.avoid, 'avoid', { maxLen: 300 }) ?? '',
      },
    });
    res.status(201).json({ ok: true });
    // The client does not wait for this. If it fails, the agency can start it again.
    if (evaluateEntitlement(await ensureWorkspaceSubscription(sent.agencyId)).ok) void readIntake(sent.agencyId, sent.id).catch((err) => console.error('Reading a new client failed', err));
  }));

  app.get('/api/public/brand', limit('public_brand', 120), open(async (req, res) => {
    const brand = await findBrandByHost(req.hostname.toLowerCase());
    res.json({ brand });
  }));
  // The web server asks here before it gets a certificate for an address. Only proven addresses get one.
  app.get('/api/public/domain-check', limit('public_domain_check', 120), open(async (req, res) => {
    const known = await findBrandByHost(String(req.query.domain ?? '').toLowerCase());
    res.status(known ? 200 : 404).json({ ok: Boolean(known) });
  }));
}

const videoFor = async (reviewer: Reviewer, postId: string) => loadBoardVideo(reviewer.workspaceId, postId, reviewer.statuses);
async function answer(res: Response, reviewer: Reviewer, body: unknown) {
  const decision = readDecision(body);
  const result = await decide(reviewer, decision);
  if (result.updatedCount === 0) throw new HttpError(409, 'This changed while you were looking at it. The page shows the new version now, please look again.');
  res.json(result);
}

export function registerAgencyRoutes(app: Express, helpers: RouteHelpers) {
  const nameOf = (req: AuthRequest) => (req.user as { name?: string }).name || req.user?.email || 'Client';
  const me = (req: AuthRequest, workspaceId: string) => loginReviewer(workspaceId, { uid: req.user!.uid, name: nameOf(req) });

  // ---- the review page for a client with a login ----
  app.get('/api/customer/review-board', workspaceRoute('review', async (req, res, workspaceId) => res.json(await getBoard(me(req, workspaceId)))));
  app.get('/api/customer/review-board/posts/:id/video', workspaceRoute('review', async (req, res, workspaceId) => void sendFile(res, await videoFor(me(req, workspaceId), String(req.params.id)))));
  app.post('/api/customer/review-board', workspaceRoute('review', async (req, res, workspaceId) => answer(res, me(req, workspaceId), req.body)));

  // Drafts stay with the team until someone sends them. Then the client sees them on the review page.
  app.post('/api/customer/posts/send-to-client', workspaceRoute('content', async (req, res, workspaceId) => {
    const ids: string[] = Array.isArray(req.body.postIds) ? req.body.postIds.filter((x: unknown): x is string => typeof x === 'string').slice(0, 60) : [];
    if (ids.length === 0) throw new HttpError(400, 'Choose at least one post.');
    const sent = await db.update(posts).set({ status: 'pending_review' }).where(and(eq(posts.workspaceId, workspaceId), inArray(posts.id, ids), eq(posts.status, 'draft'))).returning({ id: posts.id });
    if (sent.length > 0) {
      await helpers.writeAudit(workspaceId, req, 'customer.sent_to_client', 'post', sent[0].id, `Sent ${sent.length} post(s) to the client.`);
      broadcastWorkspaceEvent({ type: 'post_updated', workspaceId, summary: `Sent ${sent.length} post(s) to the client.` });
    }
    res.json({ sent: sent.length });
  }));

  // ---- personal review links ----
  app.get('/api/customer/review-links', workspaceRoute('approve', async (_req, res, workspaceId) => res.json({ links: await listReviewLinks(workspaceId) })));
  app.post('/api/customer/review-links', workspaceRoute('approve', async (req, res, workspaceId) => {
    const name = assertNonEmptyString(req.body.name, 'name', { maxLen: 80 });
    const days = Number(req.body.days);
    if (![7, 30, 90].includes(days)) throw new HttpError(400, 'Choose how long the link works.');
    const canApprove = req.body.canApprove !== false;
    const link = await addReviewLink(workspaceId, { name, canApprove, days });
    await helpers.writeAudit(workspaceId, req, 'customer.review_link_created', 'review_link', link.id, `Made a review link for ${name}, for ${days} days.`);
    res.status(201).json(link);
  }));
  app.delete('/api/customer/review-links/:id', workspaceRoute('approve', async (req, res, workspaceId) => {
    const id = String(req.params.id);
    const name = await removeReviewLink(workspaceId, id);
    await helpers.writeAudit(workspaceId, req, 'customer.review_link_removed', 'review_link', id, `Stopped the review link of ${name}.`);
    res.json({ ok: true });
  }));

  // ---- the agency ----
  const agency = (fn: Parameters<typeof workspaceRoute>[1], opts: { paid?: boolean } = {}) =>
    workspaceRoute('clients', async (req, res, workspaceId, role) => {
      await requireAgency(workspaceId);
      await fn(req, res, workspaceId, role);
    }, opts);
  const base = '/api/customer/agency';
  const changed = (workspaceId: string) => broadcastWorkspaceEvent({ type: 'clients_updated', workspaceId, summary: 'Your clients changed.' });

  app.get(base, agency(async (_req, res, workspaceId) => res.json({ ...(await getAgency(workspaceId)), brand: await getBrandSettings(workspaceId) })));
  app.delete(`${base}/clients/:id`, agency(async (req, res, workspaceId, role) => {
    if (role !== 'owner') throw new HttpError(403, 'Only the owner can delete a client.');
    const id = String(req.params.id);
    const name = await deleteClient(workspaceId, id, String(req.body?.confirmName ?? ''));
    await helpers.writeAudit(workspaceId, req, 'customer.client_deleted', 'workspace', id, `Deleted the client ${name} and everything in it.`);
    changed(workspaceId);
    res.json({ ok: true });
  }));

  app.post(`${base}/intakes`, agency(async (req, res, workspaceId) => {
    const { clients, problems } = parseClientLines(assertNonEmptyString(req.body.lines, 'lines', { maxLen: 6000 }));
    if (clients.length === 0) throw new HttpError(400, 'Write a name, a website, or both with a comma between them. One client on each line.');
    const checked = clients.flatMap((c) => {
      try {
        return [{ ...c, websiteUrl: readWebsite(c.websiteUrl) }];
      } catch {
        problems.push(c.name);
        return [];
      }
    });
    if (checked.length === 0) throw new HttpError(400, 'These websites cannot be opened from the internet.');
    res.status(201).json({ intakes: await addIntakes(workspaceId, checked), problems });
  }, { paid: true }));
  app.post(`${base}/intake-link`, agency(async (req, res, workspaceId) => res.status(201).json(await addIntakeLink(workspaceId, assertNonEmptyString(req.body.name, 'name', { maxLen: 80 }))), { paid: true }));
  app.post(`${base}/intakes/:id/read`, agency(async (req, res, workspaceId) => res.json(await readIntake(workspaceId, String(req.params.id))), { paid: true }));
  app.post(`${base}/intakes/:id/accept`, agency(async (req, res, workspaceId) => {
    const client = await acceptIntake(workspaceId, String(req.params.id), req.body.proposal);
    await helpers.writeAudit(workspaceId, req, 'customer.client_added', 'workspace', client.id, `Added the client ${client.name}.`);
    changed(workspaceId);
    res.status(201).json({ client: { id: client.id, name: client.name }, limits: await getClientLimit(workspaceId) });
  }, { paid: true }));
  app.delete(`${base}/intakes/:id`, agency(async (req, res, workspaceId) => {
    await removeIntake(workspaceId, String(req.params.id));
    res.json({ ok: true });
  }));

  app.post(`${base}/cross-post`, agency(async (req, res, workspaceId) => {
    const b = req.body;
    const texts = (raw: unknown, max: number) => (Array.isArray(raw) ? [...new Set(raw.filter((x): x is string => typeof x === 'string'))].slice(0, max) : []);
    const clientIds = texts(b.clientIds, 25);
    const platforms = texts(b.platforms, 6).filter((p) => PLATFORMS.includes(p) && rulesOf(p));
    if (clientIds.length === 0 || platforms.length === 0) throw new HttpError(400, 'Choose at least one client and one network.');
    const scheduledFor = optionalString(b.scheduledFor, 'scheduledFor', { maxLen: 60 }) ?? '';
    if (!isSchedule(scheduledFor)) throw new HttpError(400, 'Choose a day.');
    const mode = assertEnumValue(b.mode, 'mode', ['same', 'adapt']);
    const result = await crossPost(workspaceId, req.user!.uid, {
      clientIds,
      platforms,
      mode,
      text: assertNonEmptyString(b.text, 'text', { maxLen: mode === 'adapt' ? 400 : 5000 }),
      hashtags: optionalString(b.hashtags, 'hashtags', { maxLen: 400 }) ?? '',
      scheduledFor,
      toClient: b.toClient === true,
    });
    await helpers.writeAudit(workspaceId, req, 'customer.cross_posted', 'post', workspaceId, `Made ${result.saved} post(s) for ${result.clients.length} client(s).`);
    res.status(201).json(result);
  }, { paid: true }));

  app.patch(`${base}/brand`, agency(async (req, res, workspaceId) => {
    const b = req.body;
    const color = String(b.color ?? '');
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new HttpError(400, 'Choose a color.');
    await saveAgencyBrand(workspaceId, { name: optionalString(b.name, 'name', { maxLen: 60 }) ?? '', color, logoId: typeof b.logoId === 'string' && b.logoId ? b.logoId : null });
    await helpers.writeAudit(workspaceId, req, 'customer.agency_brand_saved', 'workspace', workspaceId, 'Changed the brand that clients see.');
    res.json({ brand: await getBrandSettings(workspaceId) });
  }));
  app.post(`${base}/domain`, agency(async (req, res, workspaceId) => {
    await setDomain(workspaceId, optionalString(req.body.domain, 'domain', { maxLen: 260 }) ?? '');
    res.json({ brand: await getBrandSettings(workspaceId) });
  }));
  app.post(`${base}/domain/verify`, agency(async (req, res, workspaceId) => {
    const result = await verifyDomain(workspaceId);
    if (result.ok) await helpers.writeAudit(workspaceId, req, 'customer.agency_domain_verified', 'workspace', workspaceId, 'Proved that the web address for clients is theirs.');
    res.json({ ...result, brand: await getBrandSettings(workspaceId) });
  }));
}
