/** Marketing emails: what they contain, advice on them, and the HTML and text people receive. */
import { readableTextOn } from './landingPage.ts';

export interface EmailContent {
  subject: string;
  /** Shown after the subject in most inboxes. */
  preheader: string;
  /** Plain text. An empty line starts a new paragraph; {name} becomes the first name. */
  body: string;
  ctaLabel: string;
  /** Landing page behind the button, or REVIEW_BUTTON for each person's own review form. */
  pageId: string | null;
}

export const REVIEW_BUTTON = 'review';

export const AUDIENCES = ['all', 'open', 'customers', 'quiet', 'reward', 'review'] as const;
type FixedAudience = (typeof AUDIENCES)[number];
/** Buyers of one product, from imported orders. The product stands after the colon. */
export type Audience = FixedAudience | `bought:${string}`;
export const isAudience = (v: unknown): v is Audience => typeof v === 'string' && ((AUDIENCES as readonly string[]).includes(v) || /^bought:.{1,200}$/.test(v));
export const QUIET_DAYS = 60;
export const AUDIENCE_LABELS: Record<FixedAudience, string> = {
  all: 'Everyone who agreed',
  open: 'Leads that are still open',
  customers: 'Customers',
  quiet: `Customers whose last recorded sale was over ${QUIET_DAYS} days ago`,
  reward: 'Customers with enough points for a reward',
  review: 'Customers who were never asked for a review',
};

export const audienceLabel = (a: Audience) => (a.startsWith('bought:') ? `Customers who bought "${a.slice(7)}"` : AUDIENCE_LABELS[a as FixedAudience]);

export interface AudienceContact {
  id: string;
  name: string;
  email: string;
  stage: string;
  /** Date of the last recorded sale (YYYY-MM-DD). */
  lastSaleOn: string | null;
  points: number;
  askedForReview: boolean;
  /** Lower-case names of what they bought in an online shop. */
  bought: string[];
}

/** Who gets the email: one entry per address, even when the same person is in the inbox twice. */
export function pickAudience(contacts: AudienceContact[], audience: Audience, now: Date, cheapestReward: number | null = null): AudienceContact[] {
  const cutoff = new Date(now.getTime() - QUIET_DAYS * 86_400_000).toISOString().slice(0, 10);
  const byEmail = new Map<string, AudienceContact[]>();
  for (const c of contacts) byEmail.set(c.email.toLowerCase(), [...(byEmail.get(c.email.toLowerCase()) ?? []), c]);
  const out: AudienceContact[] = [];
  for (const [email, same] of byEmail) {
    const person = same.reduce((a, b) => (b.points > a.points ? b : a));
    const isCustomer = same.some((c) => c.stage === 'won');
    const lastSaleOn = same.map((c) => c.lastSaleOn).filter(Boolean).sort().at(-1) ?? null;
    const groups: Record<FixedAudience, boolean> = {
      all: true,
      open: !isCustomer && same.some((c) => c.stage !== 'lost'),
      customers: isCustomer,
      quiet: isCustomer && lastSaleOn !== null && lastSaleOn < cutoff,
      reward: cheapestReward !== null && person.points >= cheapestReward,
      review: (isCustomer || lastSaleOn !== null) && !same.some((c) => c.askedForReview),
    };
    const fits = audience.startsWith('bought:') ? same.some((c) => c.bought.includes(audience.slice(7).toLowerCase())) : groups[audience as FixedAudience];
    if (fits) out.push({ ...person, email });
  }
  return out;
}

/** Too many bounces or complaints make inboxes block everyone who sends from the same address. */
export function shouldStopSending(s: { sent: number; bounced: number; complained: number }): boolean {
  return (s.bounced >= 5 && s.bounced / s.sent > 0.05) || (s.complained >= 2 && s.complained / s.sent > 0.003);
}

/** What still has to be fixed before this can be sent. */
export function findBlockers(c: EmailContent): string[] {
  return [
    !c.subject && 'Write a subject.',
    !c.body && 'Write a message.',
    /https?:\/\/|www\./i.test(`${c.subject} ${c.body}`) && 'Remove links from the text. Use the button instead: it leads to your landing page or review form.',
    c.pageId && !c.ctaLabel && 'Write a text for the button.',
  ].filter((x): x is string => Boolean(x));
}

const LIMITS = { subject: 150, preheader: 150, body: 5000, ctaLabel: 40 } as const;
const badRequest = (message: string) => Object.assign(new Error(message), { statusCode: 400 });

export function parseEmailContent(raw: unknown): EmailContent {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const text = (key: keyof typeof LIMITS, label: string) => {
    let v = typeof r[key] === 'string' ? (r[key] as string).trim() : '';
    if (key !== 'body') v = v.replace(/\s+/g, ' '); // one line: a line break in a subject is not valid
    if (v.length > LIMITS[key]) throw badRequest(`The ${label} is too long (${LIMITS[key]} characters at most).`);
    return v;
  };
  return {
    subject: text('subject', 'subject'),
    preheader: text('preheader', 'preview text'),
    body: text('body', 'message').replace(/\r\n/g, '\n'),
    ctaLabel: text('ctaLabel', 'button text'),
    pageId: typeof r.pageId === 'string' && r.pageId ? r.pageId.slice(0, 80) : null,
  };
}

export const buildEmailTemplate = (offer: string, businessName: string): EmailContent => ({
  subject: offer.slice(0, 150) || `News from ${businessName}`,
  preheader: '',
  body: `Hi {name},\n\n${offer || 'Write your news here.'}\n\nBest regards,\n${businessName}`,
  ctaLabel: 'Read more',
  pageId: null,
});

/** Common advice, not a prediction of how many people will read it. */
export function checkEmail(c: EmailContent): Array<{ key: string; ok: boolean; label: string }> {
  return [
    { key: 'subject', ok: c.subject.length > 0 && c.subject.length <= 60, label: 'The subject fits on a phone (60 characters or less)' },
    { key: 'calm', ok: c.subject.length > 0 && !/!!|\p{Lu}{5,}/u.test(c.subject), label: 'The subject has no shouting (capitals, "!!")' },
    { key: 'body', ok: c.body.length >= 40 && c.body.length <= 1500, label: 'The message is short: 40 to 1,500 characters' },
    { key: 'link', ok: Boolean(c.pageId), label: 'A button leads to a landing page or your review form, so you see what the email brings in' },
  ];
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const fill = (s: string, f: { recipientName: string; points: number }) =>
  s.replace(/\{name\}/gi, () => f.recipientName.trim().split(/\s+/)[0] || 'there').replace(/\{points\}/gi, () => Math.max(0, f.points).toLocaleString('en-US'));
export const usesPoints = (c: EmailContent) => /\{points\}/i.test(`${c.subject} ${c.preheader} ${c.body}`);

export interface EmailFrame {
  businessName: string;
  color: string;
  postalAddress: string;
  recipientName: string;
  points: number;
  ctaUrl: string | null;
  unsubscribeUrl: string;
}

function layout(opts: { color: string; preheader: string; paragraphs: string[]; button: { label: string; url: string } | null; footer: string; title: string }): string {
  const color = /^#[0-9a-fA-F]{6}$/.test(opts.color) ? opts.color : '#f97316';
  // Tables and inline styles, because many mail apps ignore everything else.
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(opts.title)}</title></head>
<body style="margin:0;background:#f1f5f9;"><div style="display:none;max-height:0;overflow:hidden;">${esc(opts.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border-top:4px solid ${color};"><tr><td style="padding:32px 28px;font:16px/1.6 Arial,Helvetica,sans-serif;color:#0f172a;">
${opts.paragraphs.map((p) => `<p style="margin:0 0 16px;">${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n')}
${opts.button ? `<p style="margin:24px 0 8px;"><a href="${esc(opts.button.url)}" style="display:inline-block;padding:12px 22px;background:${color};color:${readableTextOn(color)};font-weight:bold;text-decoration:none;border-radius:6px;">${esc(opts.button.label)}</a></p>` : ''}
</td></tr></table>
<p style="max-width:560px;margin:16px auto 0;font:13px/1.5 Arial,Helvetica,sans-serif;color:#475569;">${opts.footer}</p>
</td></tr></table></body></html>`;
}

export function renderCampaignEmail(c: EmailContent, f: EmailFrame): { subject: string; html: string; text: string } {
  const body = fill(c.body, f);
  const button = f.ctaUrl && c.ctaLabel ? { label: c.ctaLabel, url: f.ctaUrl } : null;
  const why = `You get this because you agreed to emails from ${f.businessName}.`;
  return {
    subject: fill(c.subject, f),
    html: layout({
      title: c.subject,
      color: f.color,
      preheader: fill(c.preheader, f),
      paragraphs: body.split(/\n{2,}/),
      button,
      footer: `${esc(why)} <a href="${esc(f.unsubscribeUrl)}" style="color:#475569;">Unsubscribe</a><br>${esc(f.postalAddress).replace(/\n/g, '<br>')}`,
    }),
    text: [body, button && `${button.label}: ${button.url}`, `--\n${why}\nUnsubscribe: ${f.unsubscribeUrl}\n${f.postalAddress}`].filter(Boolean).join('\n\n'),
  };
}

export function renderConfirmEmail(f: { businessName: string; color: string; confirmUrl: string }): { subject: string; html: string; text: string } {
  const paragraphs = [`Someone entered this address to get emails from ${f.businessName}.`, 'If that was you, please confirm. If not, ignore this email and you will hear nothing more.'];
  return {
    subject: `Please confirm: emails from ${f.businessName}`.replace(/\s+/g, ' ').slice(0, 150),
    html: layout({ title: 'Please confirm', color: f.color, preheader: '', paragraphs, button: { label: 'Yes, send me emails', url: f.confirmUrl }, footer: 'This is not an advertisement. It is sent once to check your address.' }),
    text: [...paragraphs, `Confirm: ${f.confirmUrl}`].join('\n\n'),
  };
}

/** An answer to someone who wrote. It asks for nothing and advertises nothing, so there is no unsubscribe link. */
export function renderReplyEmail(f: { businessName: string; color: string; message: string; reply: string }): { subject: string; html: string; text: string } {
  const first = f.message.replace(/[\p{Cc}\s]+/gu, ' ').trim();
  const subject = `Re: ${first.length > 60 ? `${first.slice(0, 60).trimEnd()}…` : first}`;
  const quote = f.message.slice(0, 1000).split('\n').map((l) => `> ${l}`).join('\n');
  return { subject, html: layout({ title: subject, color: f.color, preheader: '', paragraphs: [...f.reply.split(/\n{2,}/), f.businessName, quote], button: null, footer: '' }), text: [f.reply, f.businessName, quote].join('\n\n') };
}

export interface AlertItem {
  isNew: boolean;
  name: string;
  email: string;
  phone: string;
  source: string;
  message: string;
}

const ALERT_SHOWN = 10;

/** Tells a team member who wrote. Everything about the person was typed by a visitor. */
export function renderLeadAlert(f: { businessName: string; color: string; items: AlertItem[]; inboxUrl: string; stopUrl: string }): { subject: string; html: string; text: string } {
  const line = (s: string) => s.replace(/[\p{Cc}\s]+/gu, ' ').trim();
  const [first] = f.items;
  const one = f.items.length === 1;
  const title = one ? `${first.isNew ? 'New lead' : 'New message'}: ${line(first.name)}` : `${f.items.length} new messages for ${line(f.businessName)}`;
  const describe = (i: AlertItem) =>
    [`${line(i.name)}${i.isNew ? '' : ' (wrote again)'}`, i.email && `Email: ${line(i.email)}`, i.phone && `Phone: ${line(i.phone)}`, i.source && `Came from: ${line(i.source)}`, i.message.trim() && `\n${i.message.trim()}`].filter(Boolean).join('\n');
  const more = f.items.length - ALERT_SHOWN;
  const paragraphs = [
    one ? `Someone filled in a form of ${line(f.businessName)}.` : `${f.items.length} forms of ${line(f.businessName)} were filled in.`,
    ...f.items.slice(0, ALERT_SHOWN).map(describe),
    ...(more > 0 ? [`And ${more} more in your Leads Inbox.`] : []),
    ...(one && first.email ? ['You can answer this email to write to them.'] : []),
  ];
  const why = 'You turned on emails for new leads. The details were typed by the visitor, so be careful with links.';
  return {
    subject: title.slice(0, 150),
    html: layout({ title, color: f.color, preheader: '', paragraphs, button: { label: 'Open Leads Inbox', url: f.inboxUrl }, footer: `${esc(why)} <a href="${esc(f.stopUrl)}" style="color:#475569;">Stop these emails</a>` }),
    text: [...paragraphs, `Open Leads Inbox: ${f.inboxUrl}`, `--\n${why}\nStop these emails: ${f.stopUrl}`].join('\n\n'),
  };
}

export function renderAlertConfirm(f: { businessName: string; color: string; confirmUrl: string }): { subject: string; html: string; text: string } {
  const paragraphs = [`Someone asked to get an email at this address when a new lead writes to ${f.businessName}.`, 'If that was you, please confirm. If not, ignore this email.'];
  return {
    subject: `Please confirm: new lead emails for ${f.businessName}`.replace(/\s+/g, ' ').slice(0, 150),
    html: layout({ title: 'Please confirm', color: f.color, preheader: '', paragraphs, button: { label: 'Yes, email me about new leads', url: f.confirmUrl }, footer: 'This is not an advertisement. It is sent to check your address.' }),
    text: [...paragraphs, `Confirm: ${f.confirmUrl}`].join('\n\n'),
  };
}

const ACCOUNT_COLOR = '#1c4b80';

export function renderPasswordReset(f: { url: string; minutes: number }): { subject: string; html: string; text: string } {
  const paragraphs = ['Someone asked for a new password for your account at MULTIVERSE ADVANCE.', `If that was you, choose a new one now. The link works once, for ${f.minutes} minutes.`, 'If it was not you, ignore this email. Your password stays the same.'];
  return {
    subject: 'Choose a new password',
    html: layout({ title: 'Choose a new password', color: ACCOUNT_COLOR, preheader: '', paragraphs, button: { label: 'Choose a new password', url: f.url }, footer: 'We never ask for your password by email.' }),
    text: [...paragraphs, `Choose a new password: ${f.url}`].join('\n\n'),
  };
}

/** Says that there is a message, not what is in it. */
export function renderSupportNotice(f: { to: 'owner' | 'customer'; business: string; url: string }): { subject: string; html: string; text: string } {
  const business = f.business.replace(/\s+/g, ' ').trim();
  const title = f.to === 'customer' ? 'You have an answer' : `New message from ${business || 'a customer'}`;
  const paragraphs = f.to === 'customer' ? ['We answered your message at MULTIVERSE ADVANCE. Sign in to read it.'] : [`${business || 'A customer'} wrote to you and waits for an answer.`, 'You get no more emails about this conversation until you have answered.'];
  const label = f.to === 'customer' ? 'Read the answer' : 'Open the message';
  return {
    subject: title.slice(0, 150),
    html: layout({ title, color: ACCOUNT_COLOR, preheader: '', paragraphs, button: { label, url: f.url }, footer: 'Please do not answer this email. Write in the app instead.' }),
    text: [...paragraphs, `${label}: ${f.url}`, 'Please do not answer this email. Write in the app instead.'].join('\n\n'),
  };
}

export function renderAccountDeleted(): { subject: string; html: string; text: string } {
  const paragraphs = ['Your account at MULTIVERSE ADVANCE was deleted, with all its data. If you had a paid plan, it has ended.', 'This is the last email about this account. If that was not you, please contact us.'];
  return {
    subject: 'Your account was deleted',
    html: layout({ title: 'Your account was deleted', color: ACCOUNT_COLOR, preheader: '', paragraphs, button: null, footer: 'You can create a new account at any time.' }),
    text: paragraphs.join('\n\n'),
  };
}

export function renderPasswordChanged(f: { appUrl: string }): { subject: string; html: string; text: string } {
  const paragraphs = ['The password of your account at MULTIVERSE ADVANCE was changed. You were signed out on all devices.', 'If that was not you, open the sign-in page and use "Forgot password?" right away.'];
  return {
    subject: 'Your password was changed',
    html: layout({ title: 'Your password was changed', color: ACCOUNT_COLOR, preheader: '', paragraphs, button: { label: 'Go to sign in', url: f.appUrl }, footer: 'We never ask for your password by email.' }),
    text: [...paragraphs, `Go to sign in: ${f.appUrl}`].join('\n\n'),
  };
}

/** Small public page for confirming and unsubscribing. Links are often opened by scanners, so the button decides. */
export function renderEmailChoicePage(p: { nonce: string; title: string; text: string; button?: string }): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(p.title)}</title>
<style nonce="${esc(p.nonce)}">body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f8fafc;color:#0f172a;font:17px/1.55 system-ui,sans-serif}main{max-width:440px;margin:20px;padding:28px;background:#fff;border:1px solid #e2e8f0;border-radius:16px}h1{font-size:24px;margin:0 0 10px}button{padding:12px 20px;font:inherit;font-weight:700;border:0;border-radius:9px;background:#0f172a;color:#fff;cursor:pointer}</style></head>
<body><main><h1>${esc(p.title)}</h1><p>${esc(p.text)}</p>${p.button ? `<form method="post"><button type="submit">${esc(p.button)}</button></form>` : ''}</main></body></html>`;
}
