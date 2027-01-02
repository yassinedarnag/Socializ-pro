import type { Express, Request, RequestHandler, Response } from 'express';
import { roleCan } from '../config/customerRoles.ts';
import { HttpError } from '../middleware/security.ts';
import { assertEnumValue, assertNonEmptyString, assertStringArray, optionalString } from '../middleware/validate.ts';
import { askForIdeas, deletePack, dismissIdea, getAutopilot, moveDrafts, planDrafts, recyclePost, saveAutopilot, savePack, startPack, useIdea } from '../services/autopilotService.ts';
import { addPasted, AUTO_NOTE, deleteMessage, getInbox, makeAddress, makeLead, receiveFromTool, removeAddress, saveInboxSettings, sendReply, updateMessage } from '../services/inboxService.ts';
import { checkPostQuality } from '../services/qualityService.ts';
import { MAX_DAILY_IDEAS, MAX_RULES } from '../utils/autopilot.ts';
import { MAX_FEEDS, MAX_KEYWORDS } from '../utils/feeds.ts';
import { INTENTS, MAX_REPLY } from '../utils/inbox.ts';
import { isContentLanguage } from '../utils/languages.ts';
import { NETWORKS } from '../utils/postPreview.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

const readPlatforms = (value: unknown, min: number) => {
  const list = [...new Set(assertStringArray(value, 'platforms', { maxItems: NETWORKS.length, maxItemLen: 40 }))].map((p) => assertEnumValue(p, 'platforms', [...NETWORKS]) as string);
  if (list.length < min) throw new HttpError(400, 'Choose at least one network.');
  return list;
};
const readList = (value: unknown, name: string, maxItems: number, maxItemLen: number) => [...new Set(assertStringArray(value, name, { maxItems, maxItemLen }).map((x) => x.trim()).filter(Boolean))];
const readInt = (value: unknown, min: number, max: number, name: string) => {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) throw new HttpError(400, `${name} has to be between ${min} and ${max}.`);
  return value as number;
};

/** For tools such as Zapier and Make: the secret address is the key, so there is no sign-in. */
export function registerInboxReceiverRoute(app: Express, applyRateLimit: (name: string, max: number) => RequestHandler) {
  app.post('/api/inbox/:token', applyRateLimit('inbox_receiver', 240), async (req: Request, res: Response) => {
    try {
      const answer = await receiveFromTool(String(req.params.token), (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>);
      res.status(answer.status).json(answer.body);
    } catch (err) {
      console.error('A message from a tool could not be saved', err);
      res.status(500).json({ error: 'The message could not be saved. Send it again.' });
    }
  });
}

/** What AI prepares by itself: ideas, content from one prompt or link, checks, times, and answers to messages. */
export function registerAutopilotRoutes(app: Express, helpers: RouteHelpers) {
  const base = '/api/customer/autopilot';
  app.get(base, workspaceRoute('view', async (_req, res, workspaceId, role) => res.json(await getAutopilot(workspaceId, roleCan(role, 'business')))));
  app.put(
    `${base}/settings`,
    workspaceRoute('settings', async (req, res, workspaceId) => {
      const b = req.body as Record<string, unknown>;
      const dailyIdeas = readInt(b.dailyIdeas, 0, MAX_DAILY_IDEAS, 'Ideas per day');
      await saveAutopilot(workspaceId, {
        timeZone: assertNonEmptyString(b.timeZone, 'Time zone', { maxLen: 60 }),
        keywords: readList(b.keywords, 'Topics', MAX_KEYWORDS, 60),
        feeds: readList(b.feeds, 'News feeds', MAX_FEEDS, 300),
        platforms: readPlatforms(b.platforms, 0),
        dailyIdeas,
        toCalendar: b.toCalendar === true,
        autoCheck: b.autoCheck === true,
        passMark: readInt(b.passMark, 40, 95, 'The score'),
        rules: readList(b.rules, 'Rules', MAX_RULES, 200),
        requiredText: optionalString(b.requiredText, 'Text in every post', { maxLen: 120 }) ?? '',
        autoRecycle: b.autoRecycle === true,
      });
      await helpers.writeAudit(workspaceId, req, 'customer.autopilot_settings', 'autopilot', workspaceId, `AI autopilot: ${dailyIdeas} ideas a day, checks ${b.autoCheck === true ? 'on' : 'off'}, repeating posts ${b.autoRecycle === true ? 'on' : 'off'}.`);
      res.json({ ok: true });
    }, { paid: true }),
  );
  app.post(`${base}/ideas`, workspaceRoute('content', async (_req, res, workspaceId) => {
    await askForIdeas(workspaceId);
    res.status(202).json({ ok: true });
  }, { paid: true }));
  app.post(`${base}/ideas/:id/use`, workspaceRoute('content', async (req, res, workspaceId) => {
    const postId = await useIdea(workspaceId, String(req.params.id));
    await helpers.writeAudit(workspaceId, req, 'customer.idea_used', 'post', postId, 'Put an idea of AI into the calendar as a draft.');
    res.status(201).json({ postId });
  }, { paid: true }));
  app.delete(`${base}/ideas/:id`, workspaceRoute('content', async (req, res, workspaceId) => {
    await dismissIdea(workspaceId, String(req.params.id));
    res.json({ ok: true });
  }));
  app.post(`${base}/packs`, workspaceRoute('content', async (req, res, workspaceId) => {
    const b = req.body as Record<string, unknown>;
    const prompt = optionalString(b.prompt, 'Idea', { maxLen: 1000 }) ?? '';
    const url = optionalString(b.url, 'Link', { maxLen: 500 }) ?? '';
    if (!prompt && !url) throw new HttpError(400, 'Write an idea or add a link.');
    if (!isContentLanguage(b.language)) throw new HttpError(400, 'Choose a language.');
    const id = await startPack(workspaceId, { prompt, url, platforms: readPlatforms(b.platforms, 1), language: b.language });
    await helpers.writeAudit(workspaceId, req, 'customer.pack_requested', 'content_pack', id, `Asked AI for content${url ? ` from ${url.slice(0, 150)}` : ''}: "${prompt.slice(0, 150)}"`);
    res.status(202).json({ id });
  }, { paid: true }));
  app.post(`${base}/packs/:id/save`, workspaceRoute('content', async (req, res, workspaceId) => {
    const saved = await savePack(workspaceId, String(req.params.id), readPlatforms((req.body as Record<string, unknown>).platforms, 1));
    await helpers.writeAudit(workspaceId, req, 'customer.pack_saved', 'content_pack', String(req.params.id), `Put ${saved} texts of AI into the calendar as drafts.`);
    res.status(201).json({ saved });
  }, { paid: true }));
  app.delete(`${base}/packs/:id`, workspaceRoute('content', async (req, res, workspaceId) => {
    await deletePack(workspaceId, String(req.params.id));
    res.json({ ok: true });
  }));
  app.post(`${base}/check/:postId`, workspaceRoute('content', async (req, res, workspaceId) => res.json({ quality: await checkPostQuality(workspaceId, String(req.params.postId)) }), { paid: true }));
  app.get(`${base}/plan`, workspaceRoute('content', async (_req, res, workspaceId) => res.json({ plan: await planDrafts(workspaceId) })));
  app.post(`${base}/plan`, workspaceRoute('content', async (req, res, workspaceId) => {
    const raw = (req.body as Record<string, unknown>).moves;
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 60) throw new HttpError(400, 'Nothing to change.');
    const moves = raw.map((m: Record<string, unknown> | null) => ({ id: String(m?.id ?? ''), from: String(m?.from ?? ''), to: String(m?.to ?? '') }));
    if (moves.some((m) => !/^\d{4}-\d\d-\d\dT\d\d:00:00[+-]\d\d:\d\d$/.test(m.to) || !(Date.parse(m.to) > Date.now()))) throw new HttpError(400, 'These times are in the past. Please look for new ones.');
    const moved = await moveDrafts(workspaceId, moves);
    if (moved > 0) await helpers.writeAudit(workspaceId, req, 'customer.posts_moved', 'post', workspaceId, `Moved ${moved} drafts to better times.`);
    res.json({ moved });
  }));
  app.post(`${base}/recycle/:postId`, workspaceRoute('content', async (req, res, workspaceId) => {
    const made = await recyclePost(workspaceId, String(req.params.postId));
    await helpers.writeAudit(workspaceId, req, 'customer.post_recycled', 'post', made.postId, 'Made a new draft from an earlier post.');
    res.status(201).json(made);
  }, { paid: true }));

  const inbox = '/api/customer/inbox';
  app.get(inbox, workspaceRoute('business', async (_req, res, workspaceId) => res.json(await getInbox(workspaceId))));
  app.post(inbox, workspaceRoute('leads', async (req, res, workspaceId) => {
    const b = req.body as Record<string, unknown>;
    res.status(201).json({ added: await addPasted(workspaceId, String(b.channel ?? ''), assertNonEmptyString(b.text, 'Messages', { maxLen: 20_000 })) });
  }, { paid: true }));
  app.patch(`${inbox}/settings`, workspaceRoute('settings', async (req, res, workspaceId) => {
    const b = req.body as Record<string, unknown>;
    const note = optionalString(b.autoReplyNote, 'Note', { maxLen: 200 }) || AUTO_NOTE;
    await saveInboxSettings(workspaceId, { autoReply: b.autoReply === true, autoReplyNote: note, replyUrl: optionalString(b.replyUrl, 'Address for answers', { maxLen: 500 }) ?? '' });
    await helpers.writeAudit(workspaceId, req, 'customer.inbox_settings', 'inbox', workspaceId, `Automatic answers ${b.autoReply === true ? 'on' : 'off'}.`);
    res.json({ ok: true });
  }, { paid: true }));
  app.post(`${inbox}/address`, workspaceRoute('settings', async (req, res, workspaceId) => {
    const token = await makeAddress(workspaceId);
    await helpers.writeAudit(workspaceId, req, 'customer.inbox_address', 'inbox', workspaceId, 'Made a new secret address for incoming messages.');
    res.status(201).json({ path: `/api/inbox/${token}` });
  }, { paid: true }));
  app.delete(`${inbox}/address`, workspaceRoute('settings', async (req, res, workspaceId) => {
    await removeAddress(workspaceId);
    await helpers.writeAudit(workspaceId, req, 'customer.inbox_address_removed', 'inbox', workspaceId, 'Switched off the secret address for incoming messages.');
    res.json({ ok: true });
  }));
  app.patch(`${inbox}/:id`, workspaceRoute('leads', async (req, res, workspaceId) => {
    const b = req.body as Record<string, unknown>;
    const patch = {
      ...(b.intent !== undefined && { intent: assertEnumValue(b.intent, 'intent', [...INTENTS]) }),
      ...(typeof b.urgent === 'boolean' && { urgent: b.urgent }),
      ...(b.status !== undefined && { status: assertEnumValue(b.status, 'status', ['open', 'answered', 'closed']) }),
      ...(b.reply !== undefined && { reply: optionalString(b.reply, 'Answer', { maxLen: MAX_REPLY }) ?? '' }),
    };
    if (Object.keys(patch).length === 0) throw new HttpError(400, 'Nothing to change.');
    await updateMessage(workspaceId, String(req.params.id), patch);
    res.json({ ok: true });
  }));
  app.delete(`${inbox}/:id`, workspaceRoute('leads', async (req, res, workspaceId) => {
    await deleteMessage(workspaceId, String(req.params.id));
    await helpers.writeAudit(workspaceId, req, 'customer.inbox_deleted', 'inbox', String(req.params.id), 'Deleted a message.');
    res.json({ ok: true });
  }));
  app.post(`${inbox}/:id/reply`, workspaceRoute('leads', async (req, res, workspaceId) => {
    const way = await sendReply(workspaceId, String(req.params.id), assertNonEmptyString((req.body as Record<string, unknown>).text, 'Answer', { maxLen: MAX_REPLY }));
    await helpers.writeAudit(workspaceId, req, 'customer.inbox_answered', 'inbox', String(req.params.id), way === 'email' ? 'Answered a message by email.' : 'Answered a message through the connected tool.');
    res.json({ way });
  }, { paid: true }));
  app.post(`${inbox}/:id/lead`, workspaceRoute('leads', async (req, res, workspaceId) => {
    const clientId = await makeLead(workspaceId, String(req.params.id));
    await helpers.writeAudit(workspaceId, req, 'customer.inbox_lead', 'client', clientId, 'Made a lead from a message.');
    res.status(201).json({ clientId });
  }));
}
