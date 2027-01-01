import type { Express, RequestHandler, Response } from 'express';
import { isPlatformStaffRole } from '../config/features.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import { HttpError } from '../middleware/security.ts';
import { answerCustomer, countMyAnswers, countWaiting, getMySupport, getThread, listThreads, markAnswersSeen, markNoAnswerNeeded, MESSAGE_MAX, writeToOwner } from '../services/supportService.ts';
import { sendError } from './workspaceGuards.ts';

function messageText(value: unknown): string {
  const text = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replaceAll('\0', '').trim() : '';
  if (!text) throw new HttpError(400, 'Please write a message first.');
  if (text.length > MESSAGE_MAX) throw new HttpError(400, `Please keep it under ${MESSAGE_MAX.toLocaleString('en-US')} characters.`);
  return text;
}

function messageId(value: unknown): number {
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 2_147_483_647) throw new HttpError(400, 'upTo must be the number of a message.');
  return value as number;
}

/** A conversation belongs to the person who writes, so colleagues do not see it and no workspace permission is involved. */
export function registerSupportRoutes(app: Express, applyRateLimit: (bucket: string, max: number) => RequestHandler) {
  const route = (side: 'customer' | 'owner', fn: (req: AuthRequest) => Promise<unknown>) => async (req: AuthRequest, res: Response) => {
    try {
      if (isPlatformStaffRole(req.user!.role) !== (side === 'owner')) throw new HttpError(403, side === 'owner' ? 'Forbidden: platform owner role required.' : 'This is where customers write to you. Your side is under Messages.');
      res.json((await fn(req)) ?? { ok: true });
    } catch (err) {
      sendError(res, err, 'Something went wrong. Please try again.');
    }
  };
  const uid = (req: AuthRequest) => String(req.params.uid);

  app.get('/api/customer/support', route('customer', (req) => getMySupport(req.user!.uid)));
  app.get('/api/customer/support/unread', route('customer', async (req) => ({ unread: await countMyAnswers(req.user!.uid) })));
  app.post('/api/customer/support', applyRateLimit('support_write', 10), route('customer', (req) => writeToOwner(req.user!.uid, String(req.body?.workspaceId ?? ''), messageText(req.body?.text))));
  app.post('/api/customer/support/seen', route('customer', (req) => markAnswersSeen(req.user!.uid, messageId(req.body?.upTo))));

  app.get('/api/owner/messages', route('owner', async () => ({ threads: await listThreads() })));
  app.get('/api/owner/messages/waiting', route('owner', async () => ({ waiting: await countWaiting() })));
  app.get('/api/owner/messages/with/:uid', route('owner', (req) => getThread(uid(req))));
  app.post('/api/owner/messages/with/:uid', route('owner', (req) => answerCustomer(uid(req), messageText(req.body?.text), messageId(req.body?.upTo))));
  app.post('/api/owner/messages/with/:uid/done', route('owner', (req) => markNoAnswerNeeded(uid(req), messageId(req.body?.upTo))));
}
