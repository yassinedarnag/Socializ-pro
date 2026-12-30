/** Customer reviews: the form people fill in, and what the ratings say. Everyone gets the same form and the same links. */
import { readableTextOn } from './landingPage.ts';

export interface ReviewLink {
  name: string;
  url: string;
}
export const HAND_SOURCES = ['google', 'facebook', 'other'] as const;
export const SOURCE_LABELS: Record<string, string> = { form: 'Your own form', google: 'Google', facebook: 'Facebook', other: 'Another site' };
export const MAX_LINKS = 4;
export const MAX_REVIEW_LENGTH = 2000;
export const MAX_REPLY_LENGTH = 1500;
/** Ratings up to this need an answer first. */
export const LOW_RATING = 3;

const badRequest = (message: string) => Object.assign(new Error(message), { statusCode: 400 });

export function parseReviewLinks(raw: unknown): ReviewLink[] {
  const list = Array.isArray(raw) ? raw : [];
  if (list.length > MAX_LINKS) throw badRequest(`Use at most ${MAX_LINKS} links.`);
  return list.map((x) => {
    const r = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const name = String(r.name ?? '').replace(/\s+/g, ' ').trim();
    if (!name || name.length > 40) throw badRequest('Give every link a name of up to 40 characters.');
    const url = String(r.url ?? '').trim();
    if (!URL.canParse(url) || new URL(url).protocol !== 'https:' || url.length > 500) throw badRequest(`The link for "${name}" must start with https://`);
    return { name, url };
  });
}

export function parseReviewForm(body: Record<string, unknown>, today: string) {
  const text = (key: string) => (typeof body[key] === 'string' ? (body[key] as string).trim() : '');
  const rating = Number(body.rating);
  const reviewedOn = text('reviewedOn') || today;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw badRequest('Please choose 1 to 5 stars.');
  if (text('text').length > MAX_REVIEW_LENGTH) throw badRequest(`Please use at most ${MAX_REVIEW_LENGTH} characters.`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(reviewedOn) || new Date(`${reviewedOn}T00:00:00Z`).toJSON()?.slice(0, 10) !== reviewedOn || reviewedOn > today) throw badRequest('Choose a valid date that is not in the future.');
  return { rating, body: text('text').replace(/\r\n/g, '\n'), authorName: text('name').replace(/\s+/g, ' ').slice(0, 80), reviewedOn };
}

export interface ReviewStats {
  count: number;
  /** One decimal. Null without reviews, never 0. */
  average: number | null;
  /** How many reviews have 1, 2, 3, 4 and 5 stars. */
  stars: [number, number, number, number, number];
}
export function computeStats(ratings: number[]): ReviewStats {
  const stars: ReviewStats['stars'] = [0, 0, 0, 0, 0];
  for (const r of ratings) stars[r - 1]++;
  return { count: ratings.length, average: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null, stars };
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';

/** A polite start for the answer, used when no AI is available. It admits and promises nothing. */
export function buildReplyTemplate(r: { rating: number; authorName: string }, businessName: string): string {
  const hello = firstName(r.authorName) ? `Hi ${firstName(r.authorName)},` : 'Hello,';
  const text = r.rating > LOW_RATING ? 'thank you for your review. We are glad to read this and hope to see you again.' : 'thank you for telling us. We are sorry that you were not fully happy. Please contact us, so that we can look into it.';
  return `${hello}\n\n${text}\n\n${businessName}`;
}

// ---- pages people see ----

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** What a landing page shows. The average covers all reviews from the form, not only the selected ones. */
export interface PublicReviews {
  average: number;
  count: number;
  items: Array<{ rating: number; body: string; authorName: string }>;
}
export function renderPublicReviews(r: PublicReviews): string {
  return `<section class="reviews"><h2>What customers say</h2>
<p class="small">${r.average} out of 5 on average, from ${r.count === 1 ? '1 review' : `all ${r.count} reviews`} sent through our own review form. We chose which ones to show here.</p>
${r.items.map((i) => `<blockquote><span role="img" aria-label="${i.rating} out of 5 stars">${'★'.repeat(i.rating)}${'☆'.repeat(5 - i.rating)}</span>${i.body ? `<br>${esc(i.body)}` : ''}<footer>${esc(firstName(i.authorName) || 'A customer')}</footer></blockquote>`).join('\n')}</section>`;
}

export interface ReviewPageView {
  nonce: string;
  businessName: string;
  color: string;
  links: ReviewLink[];
  /** Set once the person has sent a review. */
  sent: { reply: string } | null;
  error?: string;
  values?: { rating?: string; text?: string; name?: string; publish?: boolean };
}
export function renderReviewPage(p: ReviewPageView): string {
  const color = /^#[0-9a-fA-F]{6}$/.test(p.color) ? p.color : '#f97316';
  const v = p.values ?? {};
  const content = p.sent
    ? `<h1>Thank you</h1><p>${esc(p.businessName)} received your review.</p>
${p.sent.reply ? `<h2>Answer from ${esc(p.businessName)}</h2><p class="reply">${esc(p.sent.reply)}</p>` : ''}
${p.links.length ? `<h2>Would you also like to review us publicly?</h2><p>Only if you want to, and in your own words.</p>${p.links.map((l) => `<a class="link" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.name)}</a>`).join('')}` : ''}`
    : `<h1>How was ${esc(p.businessName)}?</h1><form method="post">
${p.error ? `<p class="error" role="alert">${esc(p.error)}</p>` : ''}
<fieldset><legend>Your rating</legend>${[1, 2, 3, 4, 5].map((n) => `<label class="star"><input type="radio" name="rating" value="${n}" required${v.rating === String(n) ? ' checked' : ''}><span>${n} ★</span></label>`).join('')}<p class="small">1 is very bad, 5 is very good.</p></fieldset>
<label>Your review (optional)<textarea name="text" rows="5" maxlength="${MAX_REVIEW_LENGTH}">${esc(v.text ?? '')}</textarea></label>
<label>Your name (optional)<input name="name" maxlength="80" autocomplete="given-name" value="${esc(v.name ?? '')}"></label>
<label class="tick"><input type="checkbox" name="publish" value="yes"${v.publish ? ' checked' : ''}> ${esc(p.businessName)} may show my review with my first name on its web pages.</label>
<button type="submit">Send review</button><p class="small">${esc(p.businessName)} sees who sent this review. It is shown to others only if you tick the box.</p></form>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Your review of ${esc(p.businessName)}</title>
<style nonce="${esc(p.nonce)}">*{box-sizing:border-box}body{margin:0;background:#f8fafc;color:#0f172a;font:17px/1.5 system-ui,sans-serif}main{max-width:520px;margin:24px auto;padding:26px 22px;background:#fff;border:1px solid #e2e8f0;border-top:5px solid ${color};border-radius:14px;overflow-wrap:anywhere}h1{font-size:25px;line-height:1.2;margin:0 0 16px}h2{font-size:18px;margin:24px 0 6px}label,legend{display:block;font-size:15px;font-weight:600;margin-bottom:16px}legend{margin-bottom:6px}fieldset{border:0;margin:0 0 16px;padding:0}input,textarea{display:block;width:100%;margin-top:5px;padding:11px;font:inherit;font-weight:400;border:1px solid #94a3b8;border-radius:9px}.star{display:inline-block;margin:0 6px 6px 0}.star input{position:absolute;opacity:0;width:1px;height:1px}.star span{display:block;padding:10px 13px;border:1px solid #94a3b8;border-radius:9px;cursor:pointer}.star input:checked+span{background:${color};color:${readableTextOn(color)};border-color:${color}}input:focus-visible,textarea:focus-visible,button:focus-visible,.star input:focus-visible+span{outline:3px solid #2563eb;outline-offset:2px}.tick{display:flex;gap:9px;font-weight:400}.tick input{width:auto;flex:none;margin:4px 0 0}button{width:100%;padding:13px;font:inherit;font-weight:700;border:0;border-radius:9px;background:${color};color:${readableTextOn(color)};cursor:pointer}.small{font-size:14px;color:#475569;margin:10px 0 0;font-weight:400}.reply{white-space:pre-line}.link{display:block;margin:10px 0;padding:12px;border:1px solid #94a3b8;border-radius:9px;color:inherit;font-weight:600;text-align:center}.error{padding:10px 12px;border-radius:9px;background:#fef2f2;color:#991b1b}</style></head>
<body><main>${content}</main></body></html>`;
}
