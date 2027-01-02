import crypto from 'node:crypto';
import express, { type Express, type Request, type RequestHandler, type Response } from 'express';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { HttpError } from '../middleware/security.ts';
import { assertBoolean, assertEnumValue, optionalString } from '../middleware/validate.ts';
import { answerReview, deleteEnteredReview, draftReply, enterReview, explainReviews, findReviewPage, getRequestLink, getReviewFindings, getReviews, saveReviewLinks, setShown, submitReview } from '../services/reviewService.ts';
import { listUndecided } from '../services/websiteService.ts';
import { HAND_SOURCES, MAX_REPLY_LENGTH, parseReviewForm, parseReviewLinks, renderReviewPage, SOURCE_LABELS, type ReviewPageView } from '../utils/reviews.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

type Page = NonNullable<Awaited<ReturnType<typeof findReviewPage>>>;
const today = () => new Date().toISOString().slice(0, 10);

/** The form behind a private review link. Works without scripts and without signing in. */
export function registerPublicReviewRoutes(app: Express, applyRateLimit: (bucket: string, max: number) => RequestHandler) {
  const send = (res: Response, status: number, page: Page, view: Partial<ReviewPageView> = {}) => {
    const nonce = crypto.randomBytes(16).toString('base64');
    res
      .status(status)
      .set({
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
      })
      .send(renderReviewPage({ nonce, businessName: page.businessName, color: page.color, links: page.links, sent: page.sent, ...view }));
  };
  const route = (fn: (req: Request, res: Response, page: Page) => Promise<unknown>) => async (req: Request, res: Response) => {
    try {
      const page = await findReviewPage(String(req.params.token));
      if (!page) return res.status(404).type('text/plain').send('This link is no longer valid.');
      return await fn(req, res, page);
    } catch (err) {
      console.error('Review page failed', err);
      return res.status(500).type('text/plain').send('Something went wrong. Please try again.');
    }
  };

  app.get('/r/:token', applyRateLimit('review_page', 60), route(async (_req, res, page) => send(res, 200, page)));
  app.post(
    '/r/:token',
    applyRateLimit('review_form', 20),
    express.urlencoded({ extended: false, limit: '20kb' }),
    route(async (req, res, page) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!page.sent) {
        let input: ReturnType<typeof parseReviewForm>;
        try {
          input = parseReviewForm({ ...body, reviewedOn: '' }, today());
        } catch (err) {
          const text = (key: string) => (typeof body[key] === 'string' ? (body[key] as string).slice(0, 5000) : '');
          return send(res, 400, page, { error: (err as Error).message, values: { rating: text('rating'), text: text('text'), name: text('name'), publish: body.publish === 'yes' } });
        }
        await submitReview(page, input, body.publish === 'yes');
      }
      return res.redirect(303, `/r/${req.params.token}`);
    }),
  );
}

/** Reputation and reviews for customers. */
export function registerReviewRoutes(app: Express, helpers: RouteHelpers) {
  const changed = (workspaceId: string, entityId: string, summary: string) => broadcastWorkspaceEvent({ type: 'review_updated', workspaceId, entityId, summary });

  app.get(
    '/api/customer/reviews',
    workspaceRoute('business', async (_req, res, workspaceId) => {
      const data = await getReviews(workspaceId);
      const suggestions = await listUndecided(workspaceId, await getReviewFindings(workspaceId, data));
      res.json({ ...data, reviews: data.reviews.slice(0, 300), people: data.people.slice(0, 500), totalPeople: data.people.length, suggestions });
    }),
  );
  app.post(
    '/api/customer/reviews/explain',
    workspaceRoute('results', async (_req, res, workspaceId) => {
      res.json(await explainReviews(workspaceId));
    }, { paid: true }),
  );
  app.put(
    '/api/customer/reviews/links',
    workspaceRoute('settings', async (req, res, workspaceId) => {
      const links = parseReviewLinks(req.body.links);
      await saveReviewLinks(workspaceId, links);
      await helpers.writeAudit(workspaceId, req, 'customer.review_links', 'review_settings', workspaceId, `Saved the public review links: ${links.map((l) => l.name).join(', ') || 'none'}.`);
      changed(workspaceId, workspaceId, 'The public review links were changed.');
      res.json({ links });
    }, { paid: true }),
  );
  app.post(
    '/api/customer/reviews/requests',
    workspaceRoute('leads', async (req, res, workspaceId) => {
      const clientId = String(req.body.clientId ?? '');
      const { path, first, clientName } = await getRequestLink(workspaceId, clientId);
      if (first) await helpers.writeAudit(workspaceId, req, 'customer.review_asked', 'client', clientId, `Copied the review link for ${clientName}.`);
      res.json({ path });
    }, { paid: true }),
  );
  app.post(
    '/api/customer/reviews',
    workspaceRoute('leads', async (req, res, workspaceId) => {
      const review = await enterReview(workspaceId, assertEnumValue(req.body.source, 'source', HAND_SOURCES), parseReviewForm(req.body, today()));
      await helpers.writeAudit(workspaceId, req, 'customer.review_entered', 'review', review.id, `Entered a review from ${SOURCE_LABELS[review.source]}: ${review.rating} stars, ${review.reviewedOn}.`);
      changed(workspaceId, review.id, 'A review was entered.');
      res.status(201).json({ id: review.id });
    }),
  );
  app.delete(
    '/api/customer/reviews/:id',
    workspaceRoute('leads', async (req, res, workspaceId) => {
      const review = await deleteEnteredReview(workspaceId, String(req.params.id));
      await helpers.writeAudit(workspaceId, req, 'customer.review_deleted', 'review', review.id, `Removed an entered review from ${SOURCE_LABELS[review.source]}: ${review.rating} stars, ${review.reviewedOn}.`);
      changed(workspaceId, review.id, 'An entered review was removed.');
      res.json({ ok: true });
    }),
  );
  app.post(
    '/api/customer/reviews/:id/draft-reply',
    workspaceRoute('leads', async (req, res, workspaceId) => {
      res.json(await draftReply(workspaceId, String(req.params.id)));
    }, { paid: true }),
  );
  app.put(
    '/api/customer/reviews/:id/reply',
    workspaceRoute('leads', async (req, res, workspaceId) => {
      const reply = optionalString(req.body.reply, 'Answer', { maxLen: MAX_REPLY_LENGTH }) ?? '';
      if (!reply && req.body.handled !== true) throw new HttpError(400, 'Write an answer first.');
      const review = await answerReview(workspaceId, String(req.params.id), reply);
      await helpers.writeAudit(workspaceId, req, 'customer.review_answered', 'review', review.id, reply ? `Saved an answer to a ${review.rating}-star review.` : `Marked a ${review.rating}-star review as handled.`);
      changed(workspaceId, review.id, 'A review was answered.');
      res.json({ ok: true });
    }),
  );
  // This changes pages that are already online, so it needs the same permission as publishing one.
  app.put(
    '/api/customer/reviews/:id/shown',
    workspaceRoute('approve', async (req, res, workspaceId) => {
      const show = assertBoolean(req.body.show, 'show');
      const review = await setShown(workspaceId, String(req.params.id), show);
      await helpers.writeAudit(workspaceId, req, 'customer.review_shown', 'review', review.id, `${show ? 'Shows' : 'No longer shows'} a ${review.rating}-star review on landing pages.`);
      changed(workspaceId, review.id, 'The reviews on landing pages were changed.');
      res.json({ ok: true });
    }),
  );
}
