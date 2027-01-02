import crypto from 'node:crypto';
import type { Express, Request, RequestHandler, Response } from 'express';
import { HttpError } from '../middleware/security.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { assertFiniteNumber, assertNonEmptyString } from '../middleware/validate.ts';
import { adjustPoints, explainLoyalty, findCard, getCardToken, getLoyalty, getLoyaltyFindings, listEntries, redeemReward, saveProgram } from '../services/loyaltyService.ts';
import { listUndecided } from '../services/websiteService.ts';
import { parseProgram, renderLoyaltyCard } from '../utils/loyalty.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

/** The page where someone sees their own points. The link is the key, so it shows a first name and nothing else personal. */
export function registerPublicLoyaltyRoutes(app: Express, applyRateLimit: (bucket: string, max: number) => RequestHandler) {
  app.get('/l/:token', applyRateLimit('loyalty_card', 60), async (req: Request, res: Response) => {
    try {
      const card = await findCard(String(req.params.token));
      if (!card) return res.status(404).type('text/plain').send('This card is not available.');
      const nonce = crypto.randomBytes(16).toString('base64');
      return res
        .set({
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'X-Frame-Options': 'DENY',
          'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
        })
        .send(renderLoyaltyCard({ nonce, ...card }));
    } catch (err) {
      console.error('Loyalty card failed', err);
      return res.status(500).type('text/plain').send('Something went wrong. Please try again.');
    }
  });
}

/** Loyalty and retention for customers. */
export function registerLoyaltyRoutes(app: Express, helpers: RouteHelpers) {
  const readRequestId = (value: unknown) => {
    const id = String(value ?? '');
    if (!/^[a-zA-Z0-9-]{16,64}$/.test(id)) throw new HttpError(400, 'Invalid request.');
    return id;
  };

  app.get(
    '/api/customer/loyalty',
    workspaceRoute('business', async (_req, res, workspaceId) => {
      const data = await getLoyalty(workspaceId);
      const suggestions = await listUndecided(workspaceId, await getLoyaltyFindings(workspaceId, data));
      res.json({ ...data, members: data.members.slice(0, 500), totalMembers: data.members.length, suggestions });
    }),
  );
  app.post(
    '/api/customer/loyalty/explain',
    workspaceRoute('results', async (_req, res, workspaceId) => {
      res.json(await explainLoyalty(workspaceId));
    }, { paid: true }),
  );
  app.put(
    '/api/customer/loyalty/program',
    workspaceRoute('settings', async (req, res, workspaceId) => {
      const program = await saveProgram(workspaceId, parseProgram(req.body, new Date().toISOString().slice(0, 10)));
      await helpers.writeAudit(workspaceId, req, 'customer.loyalty_program', 'loyalty_program', workspaceId, `${program.enabled ? 'Saved' : 'Turned off'} the points program: ${program.pointsPerUsd} points per dollar, ${program.rewards.length} rewards, sales from ${program.startedOn}.`);
      broadcastWorkspaceEvent({ type: 'loyalty_updated', workspaceId, entityId: workspaceId, summary: 'The points program was changed.' });
      res.json({ ok: true });
    }, { paid: true }),
  );
  app.get(
    '/api/customer/loyalty/members/:id',
    workspaceRoute('business', async (req, res, workspaceId) => {
      res.json({ entries: await listEntries(workspaceId, String(req.params.id)) });
    }),
  );
  app.post(
    '/api/customer/loyalty/members/:id/redeem',
    workspaceRoute('leads', async (req, res, workspaceId) => {
      const r = await redeemReward(workspaceId, String(req.params.id), {
        rewardId: assertNonEmptyString(req.body.rewardId, 'reward', { maxLen: 60 }),
        points: assertFiniteNumber(req.body.points, 'points', { min: 1, max: 10_000_000, integer: true }),
        requestId: readRequestId(req.body.requestId),
      });
      if (!r.repeated) await helpers.writeAudit(workspaceId, req, 'customer.reward_given', 'client', String(req.params.id), `Gave ${r.clientName} the reward "${r.entry.label}" for ${-r.entry.points} points.`);
      res.status(r.repeated ? 200 : 201).json({ balance: r.balance });
    }),
  );
  app.post(
    '/api/customer/loyalty/members/:id/adjust',
    workspaceRoute('leads', async (req, res, workspaceId) => {
      const points = assertFiniteNumber(req.body.points, 'Points', { min: -10_000_000, max: 10_000_000, integer: true });
      if (points === 0) throw new HttpError(400, 'Enter how many points to add or take away.');
      const r = await adjustPoints(workspaceId, String(req.params.id), { points, note: assertNonEmptyString(req.body.note, 'Reason', { maxLen: 200 }), requestId: readRequestId(req.body.requestId) });
      if (!r.repeated) await helpers.writeAudit(workspaceId, req, 'customer.points_adjusted', 'client', String(req.params.id), `Changed the points of ${r.clientName} by ${points}: ${r.entry.label}`);
      res.status(r.repeated ? 200 : 201).json({ balance: r.balance });
    }),
  );
  app.post(
    '/api/customer/loyalty/members/:id/card',
    workspaceRoute('leads', async (req, res, workspaceId) => {
      const renew = req.body.renew === true;
      const token = await getCardToken(workspaceId, String(req.params.id), renew);
      if (renew) await helpers.writeAudit(workspaceId, req, 'customer.loyalty_card_renewed', 'client', String(req.params.id), 'Made a new points card link. The old one stopped working.');
      res.json({ path: `/l/${token}` });
    }),
  );
}
