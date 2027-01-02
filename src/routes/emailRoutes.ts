import crypto from 'node:crypto';
import type { Express, Request, RequestHandler, Response } from 'express';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { emailCampaigns, emailSettings } from '../db/schema.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { HttpError, type RequestWithMeta } from '../middleware/security.ts';
import { assertFiniteNumber, assertNonEmptyString, optionalString } from '../middleware/validate.ts';
import { verifyEmailWebhook } from '../services/emailProvider.ts';
import {
  approveCampaign,
  confirmConsent,
  draftEmail,
  endConsent,
  enterConsent,
  findCampaign,
  findConfirmation,
  findUnsubscribe,
  getEmailFindings,
  getEmailOverview,
  handleEmailEvent,
  listMessages,
  previewEmail,
  previewMessage,
  saveCampaign,
  stopCampaign,
  unsubscribe,
} from '../services/emailService.ts';
import { confirmAlerts, findAlertByToken, stopAlertsByToken } from '../services/leadAlertService.ts';
import { listUndecided } from '../services/websiteService.ts';
import { isAudience, parseEmailContent, renderEmailChoicePage } from '../utils/emailContent.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

/** Links in emails, and delivery reports. Neither needs signing in. */
export function registerPublicEmailRoutes(app: Express, applyRateLimit: (bucket: string, max: number) => RequestHandler) {
  const page = (res: Response, title: string, text: string, button?: string) => {
    const nonce = crypto.randomBytes(16).toString('base64');
    res
      .status(200)
      .set({
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
      })
      .send(renderEmailChoicePage({ nonce, title, text, button }));
  };
  const route = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (err) {
      console.error('Email link failed', err);
      res.status(500).type('text/plain').send('Something went wrong. Please try again.');
    }
  };
  const gone = (res: Response) => res.status(404).type('text/plain').send('This link is no longer valid.');
  const limit = applyRateLimit('email_link', 60);

  // Mail scanners open links by themselves, so opening one changes nothing. The button does.
  app.get('/e/confirm/:token', limit, route(async (req, res) => {
    const c = await findConfirmation(String(req.params.token));
    if (!c) return gone(res);
    if (c.status === 'subscribed') return page(res, 'All set', `You get emails from ${c.businessName}. Every email has a link to stop them.`);
    if (c.status !== 'pending') return gone(res);
    return page(res, 'Please confirm', `Do you want news and offers from ${c.businessName} by email?`, 'Yes, send me emails');
  }));
  app.post('/e/confirm/:token', limit, route(async (req, res) => {
    if (!(await confirmConsent(String(req.params.token)))) return gone(res);
    return page(res, 'Thank you', 'Your address is confirmed. Every email has a link to stop them.');
  }));

  app.get('/e/stop/:id', limit, route(async (req, res) => {
    const m = await findUnsubscribe(String(req.params.id));
    if (!m) return gone(res);
    return page(res, 'Stop these emails?', `${m.businessName} will not send you marketing emails any more.`, 'Unsubscribe');
  }));
  // The unsubscribe button of mail apps posts here too, from shared addresses of the mail company.
  app.post('/e/stop/:id', applyRateLimit('email_stop', 600), route(async (req, res) => {
    const m = await findUnsubscribe(String(req.params.id));
    if (!m) return gone(res);
    await unsubscribe(String(req.params.id));
    return page(res, 'Done', `You will not get marketing emails from ${m.businessName} any more.`);
  }));

  // The same for a team member's own new-lead emails.
  app.get('/e/alerts/on/:token', limit, route(async (req, res) => {
    const a = await findAlertByToken(String(req.params.token));
    if (!a?.enabled) return gone(res);
    if (a.confirmedAt) return page(res, 'All set', 'You get an email when a new lead writes. Every email has a link to stop them.');
    return page(res, 'Please confirm', 'Do you want an email when a new lead writes?', 'Yes, email me about new leads');
  }));
  app.post('/e/alerts/on/:token', limit, route(async (req, res) => {
    if (!(await confirmAlerts(String(req.params.token)))) return gone(res);
    return page(res, 'Thank you', 'From now on you get an email when a new lead writes.');
  }));
  app.get('/e/alerts/off/:token', limit, route(async (req, res) => {
    const a = await findAlertByToken(String(req.params.token));
    if (!a) return gone(res);
    if (!a.enabled) return page(res, 'Done', 'You do not get emails about new leads. You can turn them on again in your Leads Inbox.');
    return page(res, 'Stop these emails?', 'You will not get emails about new leads any more. The leads still appear in your Leads Inbox.', 'Stop these emails');
  }));
  app.post('/e/alerts/off/:token', applyRateLimit('email_stop', 600), route(async (req, res) => {
    const token = String(req.params.token);
    if (!(await findAlertByToken(token))) return gone(res);
    await stopAlertsByToken(token);
    return page(res, 'Done', 'You do not get emails about new leads any more. You can turn them on again in your Leads Inbox.');
  }));

  app.post('/api/webhooks/email', async (req: Request, res: Response) => {
    const raw = (req as RequestWithMeta).rawBody;
    const header = (name: string) => String(req.headers[name] || '');
    const signed = { id: header('svix-id'), timestamp: header('svix-timestamp'), signature: header('svix-signature') };
    if (!raw || !verifyEmailWebhook(raw, signed, process.env.RESEND_WEBHOOK_SECRET || '')) return res.status(400).json({ error: 'Invalid signature.' });
    try {
      const known = await handleEmailEvent(req.body);
      // A report can overtake our own note that the email was sent. An error makes the service try again.
      const isFresh = Date.now() - new Date(String(req.body?.created_at)).getTime() < 10 * 60_000;
      return known || !isFresh ? res.json({ received: true }) : res.status(404).json({ error: 'Unknown email.' });
    } catch (err) {
      console.error('Email webhook failed', err);
      return res.status(500).json({ error: 'Webhook processing failed.' });
    }
  });
}

/** Email marketing for customers. */
export function registerEmailRoutes(app: Express, helpers: RouteHelpers) {
  const readVersion = (value: unknown) => assertFiniteNumber(value, 'version', { min: 1, max: 1_000_000, integer: true });
  const changed = (workspaceId: string, entityId: string, summary: string) => broadcastWorkspaceEvent({ type: 'email_updated', workspaceId, entityId, summary });
  const readCampaign = (body: Record<string, unknown>) => {
    const audience = body.audience || 'all';
    if (!isAudience(audience)) throw new HttpError(400, 'Choose who gets the email.');
    return { name: assertNonEmptyString(body.name, 'Name', { maxLen: 60 }), audience, content: parseEmailContent(body.content) };
  };
  const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

  app.get(
    '/api/customer/email',
    workspaceRoute('business', async (_req, res, workspaceId) => {
      const [data, findings] = await Promise.all([getEmailOverview(workspaceId), getEmailFindings(workspaceId)]);
      res.json({ ...data, suggestions: await listUndecided(workspaceId, findings) });
    }),
  );

  app.put(
    '/api/customer/email/settings',
    workspaceRoute('settings', async (req, res, workspaceId) => {
      const values = {
        senderName: assertNonEmptyString(req.body.senderName, 'Sender name', { maxLen: 60 }),
        replyTo: assertNonEmptyString(req.body.replyTo, 'Reply address', { maxLen: 160 }).toLowerCase(),
        postalAddress: assertNonEmptyString(req.body.postalAddress, 'Postal address', { maxLen: 300 }),
        updatedAt: new Date(),
      };
      if (!EMAIL_RE.test(values.replyTo)) throw new HttpError(400, 'Enter a valid reply address.');
      if (values.postalAddress.length < 10) throw new HttpError(400, 'Enter your full postal address.');
      await db.insert(emailSettings).values({ workspaceId, ...values }).onConflictDoUpdate({ target: emailSettings.workspaceId, set: values });
      await helpers.writeAudit(workspaceId, req, 'customer.email_settings', 'email_settings', workspaceId, `Changed the email sender details (${values.senderName}).`);
      res.json({ ok: true });
    }),
  );

  // The person who enters a consent states how it was given. It is stored with their name in the history.
  app.post(
    '/api/customer/email/contacts',
    workspaceRoute('leads', async (req, res, workspaceId) => {
      const evidence = assertNonEmptyString(req.body.evidence, 'How they agreed', { maxLen: 300 });
      if (evidence.length < 10) throw new HttpError(400, 'Describe when and how this person agreed.');
      const lead = await enterConsent(workspaceId, String(req.body.clientId || ''), evidence);
      await helpers.writeAudit(workspaceId, req, 'customer.email_consent_entered', 'client', lead.id, `Entered that ${lead.name} agreed to marketing emails: ${evidence}`);
      changed(workspaceId, lead.id, `${lead.name} is on your email list.`);
      res.status(201).json({ ok: true });
    }),
  );
  app.post(
    '/api/customer/email/contacts/stop',
    workspaceRoute('leads', async (req, res, workspaceId) => {
      const email = assertNonEmptyString(req.body.email, 'email', { maxLen: 160 }).toLowerCase();
      if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address.');
      await endConsent(workspaceId, email, 'unsubscribed');
      await helpers.writeAudit(workspaceId, req, 'customer.email_consent_ended', 'contact_consent', workspaceId, 'Took someone off the email list.');
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/customer/email/draft',
    workspaceRoute('content', async (req, res, workspaceId) => {
      res.json(await draftEmail(workspaceId, optionalString(req.body.offer, 'offer', { maxLen: 300 }) ?? ''));
    }, { paid: true }),
  );
  app.post(
    '/api/customer/email/preview',
    workspaceRoute('view', async (req, res, workspaceId) => {
      res.json(await previewEmail(workspaceId, parseEmailContent(req.body.content), 'Anna Example', 120));
    }),
  );

  app.post(
    '/api/customer/email/campaigns',
    workspaceRoute('content', async (req, res, workspaceId) => {
      const campaign = await saveCampaign(workspaceId, { id: null, version: 1, ...readCampaign(req.body) });
      await helpers.writeAudit(workspaceId, req, 'customer.email_created', 'email_campaign', campaign.id, `Created the email "${campaign.name}".`);
      changed(workspaceId, campaign.id, `New email: ${campaign.name}`);
      res.status(201).json({ campaign });
    }, { paid: true }),
  );
  app.put(
    '/api/customer/email/campaigns/:id',
    workspaceRoute('content', async (req, res, workspaceId) => {
      const campaign = await saveCampaign(workspaceId, { id: String(req.params.id), version: readVersion(req.body.version), ...readCampaign(req.body) });
      await helpers.writeAudit(workspaceId, req, 'customer.email_saved', 'email_campaign', campaign.id, `Changed the email "${campaign.name}".`);
      changed(workspaceId, campaign.id, `Changed: ${campaign.name}`);
      res.json({ campaign });
    }),
  );
  app.post(
    '/api/customer/email/campaigns/:id/send',
    workspaceRoute('approve', async (req, res, workspaceId) => {
      const now = Date.now();
      const sendAt = req.body.sendAt ? new Date(String(req.body.sendAt)) : new Date(now);
      const wait = sendAt.getTime() - now;
      if (!(wait > -5 * 60_000 && wait < 90 * 86_400_000)) throw new HttpError(400, 'Choose a time in the next 90 days.');
      const campaign = await approveCampaign(workspaceId, String(req.params.id), readVersion(req.body.version), sendAt);
      await helpers.writeAudit(workspaceId, req, 'customer.email_approved', 'email_campaign', campaign.id, `Approved the email "${campaign.name}" for ${sendAt.toISOString()}${campaign.testMode ? ' (test: nothing is sent)' : ''}.`);
      changed(workspaceId, campaign.id, `Approved: ${campaign.name}`);
      res.json({ campaign });
    }, { paid: true }),
  );
  app.post(
    '/api/customer/email/campaigns/:id/stop',
    workspaceRoute('approve', async (req, res, workspaceId) => {
      const campaign = await stopCampaign(workspaceId, String(req.params.id));
      await helpers.writeAudit(workspaceId, req, 'customer.email_stopped', 'email_campaign', campaign.id, `Stopped the email "${campaign.name}".`);
      changed(workspaceId, campaign.id, `Stopped: ${campaign.name}`);
      res.json({ campaign });
    }),
  );
  // Only drafts. An email that went out stays, because its unsubscribe links must keep working.
  app.delete(
    '/api/customer/email/campaigns/:id',
    workspaceRoute('content', async (req, res, workspaceId) => {
      const { id, name } = await findCampaign(workspaceId, String(req.params.id));
      const [gone] = await db.delete(emailCampaigns).where(and(eq(emailCampaigns.id, id), eq(emailCampaigns.workspaceId, workspaceId), eq(emailCampaigns.status, 'draft'))).returning({ id: emailCampaigns.id });
      if (!gone) throw new HttpError(409, 'Only drafts can be deleted.');
      await helpers.writeAudit(workspaceId, req, 'customer.email_deleted', 'email_campaign', id, `Deleted the email draft "${name}".`);
      changed(workspaceId, id, `Deleted: ${name}`);
      res.json({ ok: true });
    }),
  );

  app.get(
    '/api/customer/email/campaigns/:id/messages',
    workspaceRoute('business', async (req, res, workspaceId) => {
      res.json({ messages: await listMessages(workspaceId, String(req.params.id)) });
    }),
  );
  app.get(
    '/api/customer/email/messages/:id',
    workspaceRoute('business', async (req, res, workspaceId) => {
      res.json(await previewMessage(workspaceId, String(req.params.id)));
    }),
  );
}
