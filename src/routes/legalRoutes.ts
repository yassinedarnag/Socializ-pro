import crypto from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import type { Express, Request, RequestHandler, Response } from 'express';
import { isPlatformStaffRole } from '../config/features.ts';
import { db } from '../db/index.ts';
import { legalTexts } from '../db/schema.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import { isLegalKind, LEGAL_KINDS, MAX_LEGAL_LENGTH, parseLegalText, renderLegalPage, type LegalKind } from '../utils/legalText.ts';
import type { LaunchItem } from '../services/launchCheck.ts';

const latest = async (kind: LegalKind) => (await db.select().from(legalTexts).where(eq(legalTexts.kind, kind)).orderBy(desc(legalTexts.id)).limit(1))[0];

/** Which pages are online. Links to the others stay hidden. */
export async function getLegalStatus(): Promise<Record<LegalKind, boolean>> {
  const [terms, privacy] = await Promise.all(LEGAL_KINDS.map(latest));
  return { terms: Boolean(terms?.text), privacy: Boolean(privacy?.text) };
}

export async function legalLaunchItem(): Promise<LaunchItem> {
  const status = await getLegalStatus();
  const missing = [!status.terms && 'terms', !status.privacy && 'privacy policy'].filter(Boolean).join(' and ');
  return { key: 'legal', label: 'Terms and privacy', status: missing ? 'missing' : 'ready', note: missing ? `Add your ${missing} under "Legal pages".` : 'Both pages are online and linked at sign-up.' };
}

export function registerPublicLegalRoutes(app: Express, applyRateLimit: (bucket: string, max: number) => RequestHandler) {
  app.get('/legal/:kind', applyRateLimit('legal', 120), async (req: Request, res: Response) => {
    try {
      const { kind } = req.params;
      const row = isLegalKind(kind) ? await latest(kind) : undefined;
      if (!isLegalKind(kind) || !row?.text) return void res.status(404).type('text/plain').send('This page is not available.');
      const other = kind === 'terms' ? 'privacy' : 'terms';
      const nonce = crypto.randomBytes(16).toString('base64');
      res
        .set({
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
          'X-Frame-Options': 'DENY',
          'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
        })
        .send(renderLegalPage({ kind, text: row.text, date: row.createdAt, nonce, other: (await getLegalStatus())[other] ? other : null }));
    } catch (err) {
      console.error('Legal page failed', err);
      res.status(500).type('text/plain').send('Something went wrong. Please try again.');
    }
  });
}

/** For the owner of the platform only. */
export function registerOwnerLegalRoutes(app: Express) {
  const allowed = (req: AuthRequest, res: Response) => {
    if (isPlatformStaffRole(req.user?.role)) return true;
    res.status(403).json({ error: 'Forbidden: platform owner role required.' });
    return false;
  };
  const list = async () => ({
    pages: await Promise.all(
      LEGAL_KINDS.map(async (kind) => {
        const versions = await db.select().from(legalTexts).where(eq(legalTexts.kind, kind)).orderBy(desc(legalTexts.id)).limit(50);
        return { kind, text: versions[0]?.text ?? '', online: Boolean(versions[0]?.text), versions: versions.map((v) => ({ id: v.id, at: v.createdAt, by: v.publishedBy, text: v.text })) };
      }),
    ),
  });
  const route = (fn: (req: AuthRequest, res: Response) => Promise<unknown>) => async (req: AuthRequest, res: Response) => {
    if (!allowed(req, res)) return;
    try {
      await fn(req, res);
    } catch (err) {
      console.error('Legal pages failed', err);
      res.status(500).json({ error: 'Could not load or save the legal pages.' });
    }
  };

  app.get('/api/owner/legal', route(async (_req, res) => res.json(await list())));

  app.post('/api/owner/legal/:kind', route(async (req, res) => {
    const { kind } = req.params;
    const text = typeof req.body?.text === 'string' ? req.body.text.replace(/\u0000/g, '').trim() : null;
    if (!isLegalKind(kind) || text === null) return res.status(400).json({ error: 'Choose a page and give its text.' });
    if (text.length > MAX_LEGAL_LENGTH) return res.status(400).json({ error: `The text may have ${MAX_LEGAL_LENGTH.toLocaleString('en-US')} characters at most.` });
    // Empty takes the page offline, which is only meant when asked for.
    if (!parseLegalText(text).length && req.body?.offline !== true) return res.status(400).json({ error: 'The text is empty.' });
    if (((await latest(kind))?.text ?? '') !== text) await db.insert(legalTexts).values({ kind, text, publishedBy: req.user!.email || req.user!.uid, createdAt: new Date() });
    return res.json(await list());
  }));
}
