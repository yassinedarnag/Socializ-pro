import type { Express, RequestHandler, Response } from 'express';
import { isPlatformStaffRole } from '../config/features.ts';
import { clearSessionCookie } from '../lib/localAuth.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import { HttpError } from '../middleware/security.ts';
import { deleteAccount, getAccountSummary } from '../services/accountDeletion.ts';

/** A customer's own account. It belongs to the person, so no workspace permission is involved. */
export function registerMyAccountRoutes(app: Express, applyRateLimit: (bucket: string, max: number) => RequestHandler) {
  const route = (fn: (req: AuthRequest, res: Response) => Promise<unknown>) => async (req: AuthRequest, res: Response) => {
    try {
      if (isPlatformStaffRole(req.user!.role)) throw new HttpError(403, 'The account that runs this platform cannot be deleted here.');
      await fn(req, res);
    } catch (err) {
      if (err instanceof HttpError) return void res.status(err.statusCode).json({ error: err.message });
      console.error('Account request failed', err);
      res.status(500).json({ error: 'Something went wrong. Your account was not deleted. Please try again.' });
    }
  };

  app.get('/api/customer/account', applyRateLimit('account_read', 60), route(async (req, res) => res.json(await getAccountSummary(req.user!))));

  app.post('/api/customer/account/delete', applyRateLimit('account_delete', 5), route(async (req, res) => {
    if (req.body?.understood !== true) throw new HttpError(400, 'Please confirm that you understand this cannot be undone.');
    await deleteAccount(req.user!, typeof req.body?.password === 'string' ? req.body.password.slice(0, 200) : '');
    clearSessionCookie(res);
    res.json({ ok: true });
  }));
}
