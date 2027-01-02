import { askModel, isServerSet, SERVER_KINDS, serverSetting, type ServerKind } from '../lib/mediaServer.ts';
import { canMakeReels } from '../lib/reelRenderer.ts';
import { getPublicAppUrl } from '../config/env.ts';
import { isPrivateOrUnsafeHost } from '../utils/ragEngine.ts';
import { getSharedGeminiClient } from '../lib/agentPlatform.ts';
import { pickGeminiModelForTier } from '../utils/aiGuardrails.ts';
import { getEmailMode } from './emailProvider.ts';
import { isLinkedInConfigured } from './linkedin.ts';
import { checkMetaApp, isMetaConfigured, isMetaInboxOn } from './meta.ts';
import { checkStripeSetup, isStripeConfigured } from './stripeBilling.ts';

/**
 * ready:   the setting is in place. It does not say that the outside service accepts it.
 * look:    works, but the owner has to decide or compare something
 * missing: customers cannot use this yet
 */
export type LaunchStatus = 'ready' | 'look' | 'missing';
export interface LaunchItem { key: string; label: string; status: LaunchStatus; note: string }
export interface LiveResult { key: string; label: string; ok: boolean; note: string }

const MEDIA_LABELS: Record<ServerKind, string> = { picture: 'AI pictures', edit: 'Changing pictures with words', cutout: 'Removing backgrounds', video: 'AI video clips', speech: 'Voice for videos' };

/** What the settings say. Values of secrets are never part of the answer. */
export function launchItems(env: NodeJS.ProcessEnv, visitor: { ip: string; forwarded: boolean }): LaunchItem[] {
  const has = (name: string) => Boolean(env[name]?.trim());
  const items: LaunchItem[] = [];
  const add = (key: string, label: string, status: LaunchStatus, note: string) => items.push({ key, label, status, note });

  const production = env.NODE_ENV === 'production';
  add('mode', 'Production mode', production ? 'ready' : 'missing', production ? 'On.' : 'Set NODE_ENV to production.');

  const appUrl = getPublicAppUrl(env);
  if (!appUrl) add('address', 'Public address', 'missing', 'Set APP_URL to the address of this app, for example https://app.example.com.');
  else if (!appUrl.startsWith('https://')) add('address', 'Public address', 'missing', `APP_URL is ${appUrl}. It must start with https://.`);
  else add('address', 'Public address', 'ready', appUrl);

  const hops = Number.parseInt(env.TRUST_PROXY_HOPS || '0', 10) || 0;
  if (visitor.forwarded && hops === 0) add('visitors', 'Telling visitors apart', 'missing', 'Set TRUST_PROXY_HOPS, starting with 1. Until then all visitors share one limit.');
  else if (isPrivateOrUnsafeHost(visitor.ip)) add('visitors', 'Telling visitors apart', 'look', `The app sees you as ${visitor.ip}, which is an internal address. On a real server, raise TRUST_PROXY_HOPS by 1.`);
  else add('visitors', 'Telling visitors apart', 'look', `The app sees you as ${visitor.ip}. Search the web for "what is my IP". If it shows another address, change TRUST_PROXY_HOPS by 1.`);

  add('ai', 'AI writing', has('GEMINI_API_KEY') ? 'ready' : 'missing', has('GEMINI_API_KEY') ? 'A Gemini key is set.' : 'Set GEMINI_API_KEY. Until then customers get simple templates.');

  const reels = canMakeReels();
  add('reels', 'Videos from own pictures', reels ? 'ready' : 'look', reels ? 'FFmpeg is installed. Customers can make videos now.' : 'FFmpeg with libx264 was not found on this server. Install it, or use the Dockerfile. Customers see "not available yet" until then.');
  const unset = SERVER_KINDS.filter((kind) => !isServerSet(kind, env));
  add('media', 'AI pictures, voice and video', unset.length === 0 ? 'ready' : 'look', unset.length === 0 ? 'All servers are set.' : `Optional. Not set up: ${unset.map((kind) => `${MEDIA_LABELS[kind].toLowerCase()} (${serverSetting(kind)})`).join(', ')}. Customers see "not available yet" for these.`);

  const stripeKey = env.STRIPE_SECRET_KEY?.trim() ?? '';
  if (!isStripeConfigured(env)) add('payments', 'Card payments', 'missing', 'Set STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and APP_URL.');
  else if (/^(sk|rk)_live_/.test(stripeKey)) add('payments', 'Card payments', 'ready', 'Live mode: real cards are charged.');
  else add('payments', 'Card payments', 'look', 'Test mode: nobody is really charged. Switch to live keys when your own test is done.');

  const linkedin = isLinkedInConfigured(env);
  add('linkedin', 'LinkedIn publishing', linkedin ? 'ready' : 'missing', linkedin ? 'The app details are set.' : 'Set LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET and SOCIAL_TOKEN_KEY. Until then customers copy and paste.');

  const meta = isMetaConfigured(env);
  add('meta', 'Facebook and Instagram publishing', meta ? 'look' : 'missing', meta
    ? `The app details are set. Only people with a role in your Meta app can connect until Meta approved its permissions. Comments and messages: ${isMetaInboxOn(env) ? 'on' : 'off (META_INBOX and META_VERIFY_TOKEN)'}.`
    : 'Set META_APP_ID, META_APP_SECRET and SOCIAL_TOKEN_KEY. Until then customers copy and paste.');

  const email = getEmailMode(env);
  if (email === 'live') add('email', 'Sending email', 'ready', 'Emails are really sent.');
  else if (email === 'test') add('email', 'Sending email', 'look', 'Test mode: nothing is sent. New-lead alerts and "Forgot password" do not work.');
  else add('email', 'Sending email', 'missing', 'Set RESEND_API_KEY, RESEND_WEBHOOK_SECRET, EMAIL_FROM_ADDRESS and APP_URL. Until then nobody can use "Forgot password".');

  if (has('OWNER_SETUP_TOKEN')) add('token', 'Owner setup code', 'look', 'Your owner account exists. Remove OWNER_SETUP_TOKEN from the server settings.');
  return items;
}

async function checkAi(): Promise<LiveResult> {
  const result = { key: 'ai', label: 'AI writing' };
  const ai = getSharedGeminiClient();
  if (!ai) return { ...result, ok: false, note: 'No Gemini key is set.' };
  // The models that write most customer texts. A key can be allowed to use one and not the other.
  const models = [...new Set([pickGeminiModelForTier('fast'), pickGeminiModelForTier('balanced')])];
  const failed: string[] = [];
  await Promise.all(models.map(async (model) => {
    try {
      const answer = await ai.interactions.create({ model, input: 'Reply with the word OK.', store: false }, { timeout: 20_000, maxRetries: 0 });
      if (!answer.output_text?.trim()) failed.push(model);
    } catch (err) {
      console.error('Launch check: AI model failed', { model, message: err instanceof Error ? err.message : String(err) });
      failed.push(model);
    }
  }));
  if (failed.length) return { ...result, ok: false, note: `No answer from ${failed.join(' and ')}. Check the key, its billing and the server log.` };
  return { ...result, ok: true, note: `${models.join(' and ')} answered.` };
}

async function checkMedia(): Promise<LiveResult[]> {
  return Promise.all(
    SERVER_KINDS.filter((kind) => isServerSet(kind)).map(async (kind) => {
      const result = { key: `media_${kind}`, label: MEDIA_LABELS[kind] };
      try {
        const model = await askModel(kind);
        return { ...result, ok: true, note: model ? `The server answered. It runs ${model}.` : 'The server answered.' };
      } catch (err) {
        return { ...result, ok: false, note: `The server did not answer as expected. ${err instanceof Error ? err.message.slice(0, 120) : ''}` };
      }
    }),
  );
}

/** Asks the outside services. Reads only, apart from two one-word AI requests. */
export async function runLiveChecks(): Promise<LiveResult[]> {
  const stripe = checkStripeSetup().then((r) => ({ key: 'payments', label: 'Card payments', ...r }));
  const meta = isMetaConfigured() ? checkMetaApp().then((r) => [{ key: 'meta', label: 'Facebook and Instagram', ...r }]) : [];
  const [ai, payments, media, social] = await Promise.all([checkAi(), stripe, checkMedia(), meta]);
  return [ai, payments, ...social, ...media];
}
