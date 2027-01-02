import crypto from 'node:crypto';
import express, { type Express, type Request, type RequestHandler, type Response } from 'express';
import { and, eq, isNull } from 'drizzle-orm';
import { roleCan } from '../config/customerRoles.ts';
import { getPublicAppUrl } from '../config/env.ts';
import { db } from '../db/index.ts';
import { customerBrandKits, landingPages, workspaces } from '../db/schema.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { HttpError } from '../middleware/security.ts';
import { assertEnumValue, assertFiniteNumber, assertNonEmptyString, optionalString } from '../middleware/validate.ts';
import { recordActivity, requirePeriod } from '../services/businessIntelligenceService.ts';
import {
  captureFormLead,
  createPage,
  draftPage,
  findLivePage,
  getCustomerTimeline,
  getJourneys,
  listOpenFindings,
  listPages,
  newVisitId,
  recordPageVisit,
  resolvePost,
} from '../services/websiteService.ts';
import { listSearchPages, publicPageUrl } from '../services/seoService.ts';
import { assertNoRunningTest, findRunningTest, stopTests, versionForVisitor, versionOfVisit, visitIdFor } from '../services/experimentService.ts';
import { getPageImages, requirePicture } from '../services/creativeService.ts';
import { getPublicReviews } from '../services/reviewService.ts';
import { ATTRIBUTION_MODELS, parseVisitSource } from '../utils/attribution.ts';
import { sanitizeLeadCaptureInput } from '../utils/customerWorkspaceEngine.ts';
import { newsConsentText, parsePageContent, renderLandingPage, type PageView } from '../utils/landingPage.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

type LivePage = NonNullable<Awaited<ReturnType<typeof findLivePage>>>;
const BOT_RE = /bot|crawl|spider|slurp|facebookexternalhit|preview/i;

/** Pages visitors open without signing in. Plain HTML: fast, readable by search engines, works without scripts. */
export function registerPublicPageRoutes(app: Express, applyRateLimit: (bucket: string, max: number) => RequestHandler) {
  const send = async (res: Response, status: number, page: LivePage, slug: string, view: Partial<PageView>) => {
    const { req } = res;
    const test = await findRunningTest(page.id);
    let { content } = page;
    let visitId = view.visitId || newVisitId();
    if (test) {
      // After a mistake in the form, people get the version they were filling in. ?nocount=1&version=b is for the owner.
      const version = view.visitId ? versionOfVisit(test.id, view.visitId) : req.query.nocount === '1' ? (req.query.version === 'b' ? 'b' : 'a') : versionForVisitor(test.id, req.ip ?? '', req.get('user-agent') ?? '');
      content = version === 'b' ? test.variant : test.control;
      visitId = view.visitId || visitIdFor(test.id, version);
    }
    const [reviews, images] = await Promise.all([content.showReviews ? getPublicReviews(page.workspaceId) : null, getPageImages(page.workspaceId, content.imageId)]);
    const nonce = crypto.randomBytes(16).toString('base64');
    res
      .status(status)
      .set({
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store', // each view has its own visit id
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
      })
      .send(renderLandingPage(content, { slug, url: publicPageUrl(slug), businessName: page.businessName, color: page.color, nonce, query: '', countVisit: false, sent: false, reviews, ...images, ...view, visitId }));
  };
  const shownVersion = async (pageId: string, visitId: string) => {
    const test = await findRunningTest(pageId);
    return test && { experimentId: test.id, pageVersion: versionOfVisit(test.id, visitId) };
  };
  const notFound = (res: Response) => res.status(404).type('text/plain').send('This page is not available.');
  const route = (fn: (req: Request, res: Response, page: LivePage, slug: string) => Promise<unknown>) => async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug || '');
      const page = await findLivePage(slug);
      if (!page) return notFound(res);
      return await fn(req, res, page, slug);
    } catch (err) {
      console.error('Landing page failed', err);
      return res.status(500).type('text/plain').send('Something went wrong. Please try again.');
    }
  };

  app.get(
    '/p/:slug',
    applyRateLimit('public_page', 120),
    route(async (req, res, page, slug) => {
      const at = req.originalUrl.indexOf('?');
      const query = at < 0 ? '' : req.originalUrl.slice(at, at + 1000);
      await send(res, 200, page, slug, { query, sent: req.query.sent === '1', countVisit: req.query.nocount !== '1' });
    }),
  );

  app.post(
    '/p/:slug',
    applyRateLimit('public_page_form', 20),
    express.urlencoded({ extended: false, limit: '20kb' }),
    route(async (req, res, page, slug) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const text = (key: string) => (typeof body[key] === 'string' ? (body[key] as string).slice(0, 1000) : '');
      const input = sanitizeLeadCaptureInput(body);
      if (input.ok === false) {
        const values = { name: text('name'), email: text('email'), phone: text('phone'), message: text('message'), news: text('news') };
        return send(res, 400, page, slug, { error: input.error, values, query: text('query'), visitId: text('visitId') });
      }
      if (!input.isBotTrap) {
        const from = parseVisitSource(text('query'), text('referrer'), req.hostname);
        const post = await resolvePost(page.workspaceId, from.postId);
        const { name, email, phone, message } = input.data;
        await captureFormLead(
          page.workspaceId,
          { name, email, phone, message },
          { kind: 'page', pageId: page.id, visitId: text('visitId'), campaign: from.campaign, channel: post?.platform ?? from.channel, medium: post ? 'social' : from.medium, postId: post?.id, shown: await shownVersion(page.id, text('visitId')) },
          page.content.askNews && body.news === 'yes' ? newsConsentText(page.businessName) : undefined,
        );
      }
      return res.redirect(303, `/p/${slug}?sent=1`); // so that reloading does not send the form again
    }),
  );

  // Every page a customer chose to list. Search engines find this list through robots.txt.
  app.get('/robots.txt', (_req, res) => {
    const site = getPublicAppUrl();
    res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send(`User-agent: *\nDisallow: /api/\n${site ? `Sitemap: ${site}/sitemap.xml\n` : ''}`);
  });
  app.get('/sitemap.xml', applyRateLimit('sitemap', 30), async (_req, res) => {
    try {
      if (!getPublicAppUrl()) return notFound(res);
      const pages = await listSearchPages();
      const urls = pages.map((p) => `<url><loc>${publicPageUrl(p.slug)}</loc><lastmod>${p.on}</lastmod></url>`).join('\n');
      return res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
    } catch (err) {
      console.error('Sitemap failed', err);
      return res.status(500).type('text/plain').send('Something went wrong. Please try again.');
    }
  });

  app.post('/api/public/visits', applyRateLimit('public_visit', 120), async (req: Request, res: Response) => {
    try {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const page = await findLivePage(String(b.slug || ''));
      if (page && !BOT_RE.test(req.get('user-agent') ?? '')) {
        const from = parseVisitSource(String(b.query || ''), String(b.referrer || ''), req.hostname);
        const post = await resolvePost(page.workspaceId, from.postId);
        await recordPageVisit({
          id: String(b.visitId || ''),
          workspaceId: page.workspaceId,
          pageId: page.id,
          postId: post?.id ?? null,
          channel: post?.platform ?? from.channel,
          medium: post ? 'social' : from.medium,
          campaign: from.campaign,
          ...(await shownVersion(page.id, String(b.visitId || ''))),
        });
      }
      return res.status(204).end();
    } catch (err) {
      return res.status(err instanceof HttpError ? err.statusCode : 500).end();
    }
  });
}

/** Landing pages, marketing attribution and customer journeys. */
export function registerWebsiteRoutes(app: Express, helpers: RouteHelpers) {
  const thisMonth = () => requirePeriod(new Date().toISOString().slice(0, 7));
  const byId = (workspaceId: string, id: unknown) => and(eq(landingPages.id, String(id)), eq(landingPages.workspaceId, workspaceId));
  const findPage = async (workspaceId: string, id: unknown) => {
    const [page] = await db.select().from(landingPages).where(byId(workspaceId, id)).limit(1);
    if (!page) throw new HttpError(404, 'Page not found.');
    return page;
  };
  const loadBrand = async (workspaceId: string) => {
    const [kit] = await db
      .select({ name: workspaces.name, businessName: customerBrandKits.businessName, color: customerBrandKits.primaryColor })
      .from(workspaces)
      .leftJoin(customerBrandKits, eq(customerBrandKits.workspaceId, workspaces.id))
      .where(eq(workspaces.id, workspaceId));
    return { businessName: kit.businessName || kit.name, color: kit.color ?? '' };
  };
  const readVersion = (value: unknown) => assertFiniteNumber(value, 'version', { min: 1, max: 1_000_000, integer: true });
  const stale = () => new HttpError(409, 'Someone else changed this page. Reload it to see the latest version.');
  const changed = (workspaceId: string, entityId: string, summary: string) => broadcastWorkspaceEvent({ type: 'page_updated', workspaceId, entityId, summary });

  app.get(
    '/api/customer/pages',
    workspaceRoute('view', async (_req, res, workspaceId) => {
      const period = thisMonth();
      const [pages, suggestions, brand] = await Promise.all([listPages(workspaceId, period), listOpenFindings(workspaceId, ['page:']), loadBrand(workspaceId)]);
      res.json({ period: period.ym, businessName: brand.businessName, pages, suggestions });
    }),
  );

  // Writes a first version. Nothing is saved until the customer does so.
  app.post(
    '/api/customer/pages/draft',
    workspaceRoute('content', async (req, res, workspaceId) => {
      res.json(await draftPage(workspaceId, optionalString(req.body.offer, 'offer', { maxLen: 300 }) ?? ''));
    }, { paid: true }),
  );

  // Shown in a locked frame, where no script runs and no visit is counted.
  app.post(
    '/api/customer/pages/preview',
    workspaceRoute('view', async (req, res, workspaceId) => {
      const brand = await loadBrand(workspaceId);
      const content = parsePageContent(req.body.content);
      const html = renderLandingPage(content, {
        reviews: content.showReviews ? await getPublicReviews(workspaceId) : null,
        ...(await getPageImages(workspaceId, content.imageId)),
        slug: 'preview', url: '', ...brand, nonce: 'preview', visitId: '', query: '', countVisit: false, sent: req.body.sent === true,
      });
      res.json({ html });
    }),
  );

  app.post(
    '/api/customer/pages',
    workspaceRoute('content', async (req, res, workspaceId) => {
      const name = assertNonEmptyString(req.body.name, 'Page name', { maxLen: 80 });
      const content = parsePageContent(req.body.content);
      await requirePicture(workspaceId, content.imageId);
      const page = await createPage(workspaceId, name, content);
      await helpers.writeAudit(workspaceId, req, 'customer.page_created', 'landing_page', page.id, `Created the landing page "${page.name}".`);
      changed(workspaceId, page.id, `New landing page: ${page.name}`);
      res.status(201).json({ page });
    }, { paid: true }),
  );

  // Saves the draft only. Visitors keep seeing the published version.
  app.put(
    '/api/customer/pages/:id',
    workspaceRoute('content', async (req, res, workspaceId) => {
      const version = readVersion(req.body.version);
      const name = assertNonEmptyString(req.body.name, 'Page name', { maxLen: 80 });
      const draft = parsePageContent(req.body.content);
      await requirePicture(workspaceId, draft.imageId);
      await findPage(workspaceId, req.params.id);
      const [page] = await db
        .update(landingPages)
        .set({ name, draft, version: version + 1, updatedAt: new Date() })
        .where(and(byId(workspaceId, req.params.id), eq(landingPages.version, version)))
        .returning();
      if (!page) throw stale();
      await helpers.writeAudit(workspaceId, req, 'customer.page_saved', 'landing_page', page.id, `Changed the landing page "${page.name}".`);
      changed(workspaceId, page.id, `Changed: ${page.name}`);
      res.json({ page });
    }),
  );

  // Publishes exactly the version the person was looking at.
  app.post(
    '/api/customer/pages/:id/publish',
    workspaceRoute('approve', async (req, res, workspaceId) => {
      const version = readVersion(req.body.version);
      const { draft } = await findPage(workspaceId, req.params.id);
      if (!draft.headline || !draft.ctaLabel) throw new HttpError(409, 'Add a headline and a button text before publishing.');
      await requirePicture(workspaceId, draft.imageId);
      const page = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(landingPages)
          .set({ live: draft, liveVersion: version, publishedAt: new Date() })
          .where(and(byId(workspaceId, req.params.id), eq(landingPages.version, version)))
          .returning();
        if (!row) throw stale();
        await assertNoRunningTest(tx, row.id);
        await recordActivity(tx, { workspaceId, type: 'page.published', entityType: 'landing_page', entityId: row.id, properties: { version } });
        return row;
      });
      await helpers.writeAudit(workspaceId, req, 'customer.page_published', 'landing_page', page.id, `Published the landing page "${page.name}".`);
      changed(workspaceId, page.id, `Published: ${page.name}`);
      res.json({ page });
    }, { paid: true }),
  );

  app.post(
    '/api/customer/pages/:id/unpublish',
    workspaceRoute('approve', async (req, res, workspaceId) => {
      const { name, id } = await findPage(workspaceId, req.params.id);
      await db.transaction(async (tx) => {
        await tx.update(landingPages).set({ live: null, liveVersion: null, publishedAt: null }).where(byId(workspaceId, id));
        await stopTests(tx, { pageId: id }, workspaceId);
      });
      await helpers.writeAudit(workspaceId, req, 'customer.page_unpublished', 'landing_page', id, `Took the landing page "${name}" offline.`);
      changed(workspaceId, id, `Offline: ${name}`);
      res.json({ ok: true });
    }),
  );

  app.delete(
    '/api/customer/pages/:id',
    workspaceRoute('content', async (req, res, workspaceId, role) => {
      const { name, id } = await findPage(workspaceId, req.params.id);
      const mayDeleteLive = roleCan(role, 'approve');
      const [gone] = await db
        .delete(landingPages)
        .where(and(byId(workspaceId, id), mayDeleteLive ? undefined : isNull(landingPages.live)))
        .returning({ id: landingPages.id });
      if (!gone) throw new HttpError(403, `Your role (${role}) cannot delete a page that is online.`);
      await helpers.writeAudit(workspaceId, req, 'customer.page_deleted', 'landing_page', id, `Deleted the landing page "${name}".`);
      changed(workspaceId, id, `Deleted: ${name}`);
      res.json({ ok: true });
    }),
  );

  app.get(
    '/api/customer/journeys',
    workspaceRoute('business', async (req, res, workspaceId) => {
      const period = requirePeriod(String(req.query.period || ''));
      const model = assertEnumValue(req.query.model, 'model', ATTRIBUTION_MODELS, 'first');
      const [data, suggestions] = await Promise.all([
        getJourneys(workspaceId, period, model),
        period.isClosed ? [] : listOpenFindings(workspaceId, ['journey:', 'attribution:']),
      ]);
      res.json({ ...data, suggestions });
    }),
  );

  app.get(
    '/api/customer/leads/:id/journey',
    workspaceRoute('business', async (req, res, workspaceId) => {
      res.json(await getCustomerTimeline(workspaceId, String(req.params.id)));
    }),
  );
}
