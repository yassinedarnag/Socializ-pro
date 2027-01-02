import express, { type Express, type Request, type RequestHandler, type Response } from 'express';
import { getPublicAppUrl } from '../config/env.ts';
import { isValidState } from '../lib/socialTokens.ts';
import type { RequestWithMeta } from '../middleware/security.ts';
import { HttpError } from '../middleware/security.ts';
import { assertNonEmptyString } from '../middleware/validate.ts';
import { receiveFromNetwork } from '../services/inboxService.ts';
import { buildMetaAuthUrl, isFromMeta, isVerifyToken, readSignedRequest } from '../services/meta.ts';
import { chooseMetaPage, disconnectMeta, finishMetaSignIn, forgetMetaPerson, type MetaConnected } from '../services/metaAccounts.ts';
import { loadFileForInstagram } from '../services/postPublisher.ts';
import { readMetaEvents } from '../utils/metaEvents.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

type Limit = (name: string, max: number) => RequestHandler;

/** Called by Meta, not by people. Every request is checked with the secret of the app. */
export function registerMetaPublicRoutes(app: Express, applyRateLimit: Limit) {
  app.get('/api/webhooks/meta', applyRateLimit('meta_verify', 60), (req: Request, res: Response) => {
    if (req.query['hub.mode'] !== 'subscribe' || !isVerifyToken(String(req.query['hub.verify_token'] ?? ''))) return res.sendStatus(403);
    return res.type('text/plain').send(String(req.query['hub.challenge'] ?? '').slice(0, 200));
  });
  app.post('/api/webhooks/meta', async (req: Request, res: Response) => {
    if (!isFromMeta((req as RequestWithMeta).rawBody, String(req.headers['x-hub-signature-256'] ?? ''))) return res.status(400).json({ error: 'Invalid signature.' });
    try {
      await receiveFromNetwork(readMetaEvents(req.body));
      return res.json({ received: true });
    } catch (err) {
      console.error('Messages from Meta could not be saved', err);
      return res.status(500).json({ error: 'Could not be saved.' }); // Meta sends them again
    }
  });

  const signed = [applyRateLimit('meta_signed', 60), express.urlencoded({ extended: false, limit: '20kb' })];
  const person = (req: Request) => readSignedRequest(String((req.body as Record<string, unknown> | undefined)?.signed_request ?? ''));
  app.post('/api/webhooks/meta/removed', ...signed, async (req: Request, res: Response) => {
    const userRef = person(req);
    if (!userRef) return res.status(400).json({ error: 'Invalid signature.' });
    try {
      await forgetMetaPerson(userRef, false);
      return res.json({ ok: true });
    } catch (err) {
      console.error('A Facebook connection could not be removed', err);
      return res.status(500).json({ error: 'Try again.' });
    }
  });
  app.post('/api/webhooks/meta/delete-data', ...signed, async (req: Request, res: Response) => {
    const userRef = person(req);
    if (!userRef) return res.status(400).json({ error: 'Invalid signature.' });
    try {
      await forgetMetaPerson(userRef, true);
      // Everything is already gone when this is answered, so the page only has to say that.
      return res.json({ url: `${getPublicAppUrl()}/return/facebook-data`, confirmation_code: `done-${Date.now().toString(36)}` });
    } catch (err) {
      console.error('Facebook data could not be deleted', err);
      return res.status(500).json({ error: 'Try again.' });
    }
  });

  app.get('/post-file/:ticket', applyRateLimit('post_file', 240), async (req: Request, res: Response) => {
    try {
      const file = await loadFileForInstagram(String(req.params.ticket));
      if (!file) return res.status(404).set('Cache-Control', 'no-store').type('text/plain').send('Not available.');
      return res.set({ 'Content-Type': file.type, 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; sandbox", 'X-Robots-Tag': 'noindex' }).send(file.data);
    } catch (err) {
      console.error('The file of a post could not be read', err);
      return res.status(500).type('text/plain').send('Something went wrong.');
    }
  });
}

export function registerMetaRoutes(app: Express, helpers: RouteHelpers) {
  const base = '/api/customer/meta';
  const noteConnected = async (req: Request, workspaceId: string, { connected }: MetaConnected) => {
    const names = [connected.facebook && 'Facebook', connected.instagram && 'Instagram'].filter(Boolean).join(' and ');
    await helpers.writeAudit(workspaceId, req, 'customer.meta_connected', 'social_connection', 'facebook', `Connected ${names}.`);
  };
  app.post(`${base}/start`, workspaceRoute('settings', async (req, res, workspaceId) => res.json({ url: buildMetaAuthUrl(req.user!.uid, workspaceId) })));
  app.post(`${base}/complete`, workspaceRoute('settings', async (req, res, workspaceId) => {
    const code = assertNonEmptyString(req.body?.code, 'code', { maxLen: 4000 });
    const state = assertNonEmptyString(req.body?.state, 'state', { maxLen: 2000 });
    if (!isValidState('meta', state, req.user!.uid, workspaceId)) throw new HttpError(400, 'This Facebook sign-in has expired. Please connect again.');
    const result = await finishMetaSignIn(workspaceId, code);
    if ('connected' in result) await noteConnected(req, workspaceId, result);
    res.json(result);
  }));
  app.post(`${base}/choose`, workspaceRoute('settings', async (req, res, workspaceId) => {
    const result = await chooseMetaPage(workspaceId, assertNonEmptyString(req.body?.pageId, 'pageId', { maxLen: 60 }));
    await noteConnected(req, workspaceId, result);
    res.json(result);
  }));
  app.delete(base, workspaceRoute('settings', async (req, res, workspaceId) => {
    await disconnectMeta(workspaceId);
    await helpers.writeAudit(workspaceId, req, 'customer.meta_disconnected', 'social_connection', 'facebook', 'Disconnected Facebook and Instagram.');
    res.json({ ok: true });
  }));
}
