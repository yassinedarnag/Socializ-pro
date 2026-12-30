/** Landing pages: what a page contains, the advice on it, and the HTML visitors get. */
import { PICTURE_ID_RE, pictureUrl } from './pictures.ts';
import { renderPublicReviews, type PublicReviews } from './reviews.ts';

export interface PageContent {
  headline: string;
  subheadline: string;
  benefits: string[];
  details: string;
  /** A real customer's words. Only the customer fills this in; it is never written by AI. */
  quote: string;
  quoteName: string;
  ctaLabel: string;
  thanksText: string;
  privacyUrl: string;
  askPhone: boolean;
  askMessage: boolean;
  /** Adds an unticked box to agree to marketing emails. Missing on pages from before email marketing. */
  askNews?: boolean;
  /** Adds the reviews chosen in the Reviews section. Missing on pages from before reviews. */
  showReviews?: boolean;
  /** A picture from the library, and what it shows. Missing on pages from before the library. */
  imageId?: string;
  imageAlt?: string;
  /** For search engines. Missing on pages from before the SEO section. */
  searchPhrase?: string;
  seoTitle?: string;
  seoDescription?: string;
  /** True: listed for search engines. False: they are asked not to show it. Missing: not decided, so neither. */
  inSearch?: boolean;
}

/** What a visitor agrees to. Stored word for word as proof of the consent. */
export const newsConsentText = (businessName: string) => `Yes, ${businessName} may send me news and offers by email. I can stop at any time.`;

/** Plain errors, because the browser uses this file too. The routes turn statusCode into a response. */
const badRequest = (message: string) => Object.assign(new Error(message), { statusCode: 400 });

const LIMITS = { headline: 120, subheadline: 240, details: 2000, quote: 400, quoteName: 80, ctaLabel: 40, thanksText: 240, imageAlt: 200, searchPhrase: 80, seoTitle: 100, seoDescription: 300 } as const;
const LIMIT_NAMES: Partial<Record<keyof typeof LIMITS, string>> = { ctaLabel: 'button text', imageAlt: 'description of the picture', searchPhrase: 'search phrase', seoTitle: 'title for search engines', seoDescription: 'description for search engines' };
export const MAX_BENEFITS = 6;

/** Accepts what the browser (or AI) sent and returns a complete, bounded page. */
export function parsePageContent(raw: unknown): PageContent {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const text = (key: keyof typeof LIMITS) => {
    const v = typeof r[key] === 'string' ? (r[key] as string).trim() : '';
    if (v.length > LIMITS[key]) throw badRequest(`The ${LIMIT_NAMES[key] ?? key} is too long (${LIMITS[key]} characters at most).`);
    return v;
  };
  const benefits = (Array.isArray(r.benefits) ? r.benefits : []).map((b) => String(b).trim()).filter(Boolean);
  if (benefits.length > MAX_BENEFITS || benefits.some((b) => b.length > 160)) throw badRequest(`Use at most ${MAX_BENEFITS} benefits of up to 160 characters.`);
  const privacyUrl = typeof r.privacyUrl === 'string' ? r.privacyUrl.trim() : '';
  if (privacyUrl && !isWebUrl(privacyUrl)) throw badRequest('The privacy policy link must start with https://.');
  return {
    headline: text('headline'),
    subheadline: text('subheadline'),
    benefits,
    details: text('details'),
    quote: text('quote'),
    quoteName: text('quoteName'),
    ctaLabel: text('ctaLabel'),
    thanksText: text('thanksText'),
    privacyUrl,
    askPhone: r.askPhone === true,
    askMessage: r.askMessage === true,
    askNews: r.askNews === true,
    showReviews: r.showReviews === true,
    ...(typeof r.imageId === 'string' && PICTURE_ID_RE.test(r.imageId) ? { imageId: r.imageId, imageAlt: text('imageAlt') } : {}),
    searchPhrase: text('searchPhrase'),
    seoTitle: text('seoTitle'),
    seoDescription: text('seoDescription'),
    ...(typeof r.inSearch === 'boolean' ? { inSearch: r.inSearch } : {}),
  };
}

function isWebUrl(value: string): boolean {
  try {
    return value.length <= 300 && ['https:', 'http:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

/** A starting point built from what the customer already told us. It promises nothing on their behalf. */
export function buildPageTemplate(kit: { businessName: string; primaryOffer: string; targetAudience: string }, offer: string): PageContent {
  const what = offer || kit.primaryOffer || kit.businessName;
  return {
    headline: what.slice(0, 120),
    subheadline: `${kit.businessName}${kit.targetAudience ? ` for ${kit.targetAudience}` : ''}. Leave your details and we will contact you.`.slice(0, 240),
    benefits: [],
    details: '',
    quote: '',
    quoteName: '',
    ctaLabel: 'Get in touch',
    thanksText: 'Thank you. We received your request and will contact you.',
    privacyUrl: '',
    askPhone: true,
    askMessage: true,
  };
}

export interface PageCheck {
  key: string;
  ok: boolean;
  label: string;
}

/** Common advice for pages with a form. This is guidance, not a measurement or a prediction. */
export function checkPage(c: PageContent): PageCheck[] {
  return [
    { key: 'headline', ok: c.headline.length > 0 && c.headline.length <= 80, label: 'The headline says what you offer in 80 characters or less' },
    { key: 'benefits', ok: c.benefits.length >= 3, label: 'At least 3 benefits for the customer' },
    { key: 'cta', ok: c.ctaLabel.length > 0 && !/^(submit|send|click here|ok)$/i.test(c.ctaLabel), label: 'The button says what happens next, not just "Submit"' },
    { key: 'quote', ok: c.showReviews === true || (c.quote.length > 0 && c.quoteName.length > 0), label: 'Words from a real customer with their name, or your reviews' },
    { key: 'picture', ok: Boolean(c.imageId && c.imageAlt), label: 'A picture of what you offer, with a description for people who cannot see it' },
    { key: 'privacy', ok: c.privacyUrl.length > 0, label: 'A link to your privacy policy, because the form collects personal details' },
  ];
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** Black or white, whichever is easier to read on this background (WCAG relative luminance). */
export function readableTextOn(hex: string): '#000000' | '#ffffff' {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff';
}

interface PageImage {
  id: string;
  width: number;
  height: number;
}

export interface PageView {
  slug: string;
  /** The full public address, or empty when the server does not know its own address. */
  url: string;
  businessName: string;
  color: string;
  /** Random value for the Content-Security-Policy, so only our own style and script run. */
  nonce: string;
  visitId: string;
  /** Address after the "?", kept so a sent form still knows where the visitor came from. */
  query: string;
  countVisit: boolean;
  sent: boolean;
  reviews?: PublicReviews | null;
  logo?: PageImage | null;
  image?: PageImage | null;
  error?: string;
  values?: Partial<Record<'name' | 'email' | 'phone' | 'message' | 'news', string>>;
}

export function renderLandingPage(c: PageContent, v: PageView): string {
  const color = /^#[0-9a-fA-F]{6}$/.test(v.color) ? v.color : '#f97316';
  const title = c.seoTitle || c.headline || v.businessName;
  const description = c.seoDescription || c.subheadline;
  const img = (i: PageImage, alt: string, extra: string) => `<img src="${pictureUrl(i.id)}" alt="${esc(alt)}" width="${i.width}" height="${i.height}" ${extra}>`;
  const val = (k: 'name' | 'email' | 'phone' | 'message') => esc(v.values?.[k] ?? '');
  const form = v.sent
    ? `<div class="card" role="status"><h2>${esc(c.thanksText || 'Thank you. We received your request.')}</h2></div>`
    : `<form class="card" method="post" action="/p/${esc(v.slug)}">
${v.error ? `<p class="error" role="alert">${esc(v.error)}</p>` : ''}
<label>Name<input name="name" required minlength="2" maxlength="120" autocomplete="name" value="${val('name')}"></label>
<label>Email<input name="email" type="email" required maxlength="160" autocomplete="email" value="${val('email')}"></label>
${c.askPhone ? `<label>Phone (optional)<input name="phone" type="tel" maxlength="40" autocomplete="tel" value="${val('phone')}"></label>` : ''}
${c.askMessage ? `<label>Message (optional)<textarea name="message" rows="3" maxlength="800">${val('message')}</textarea></label>` : ''}
${c.askNews ? `<label class="tick"><input type="checkbox" name="news" value="yes"${v.values?.news ? ' checked' : ''}> ${esc(newsConsentText(v.businessName))}</label>` : ''}
<input class="trap" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
<input type="hidden" name="visitId" value="${esc(v.visitId)}"><input type="hidden" name="query" value="${esc(v.query)}"><input type="hidden" name="referrer" id="referrer">
<button type="submit">${esc(c.ctaLabel || 'Send')}</button>
<p class="small">${esc(v.businessName)} uses your details to answer your request.${c.privacyUrl ? ` <a href="${esc(c.privacyUrl)}" rel="noopener" target="_blank">Privacy policy</a>` : ''}</p>
</form>`;
  const script = v.sent
    ? ''
    : `<script nonce="${esc(v.nonce)}">document.getElementById('referrer').value=document.referrer;${
        v.countVisit
          ? `fetch('/api/public/visits',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({slug:${JSON.stringify(v.slug)},visitId:${JSON.stringify(v.visitId)},query:location.search,referrer:document.referrer})}).catch(function(){});`
          : ''
      }</script>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}">${v.sent || c.inSearch === false ? '<meta name="robots" content="noindex">' : ''}${v.url ? `<link rel="canonical" href="${esc(v.url)}"><meta property="og:url" content="${esc(v.url)}">` : ''}
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:site_name" content="${esc(v.businessName)}">${v.image && v.url ? `<meta property="og:image" content="${esc(new URL(pictureUrl(v.image.id), v.url).href)}">` : ''}
<style nonce="${esc(v.nonce)}">
*{box-sizing:border-box}body{margin:0;font:17px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0f172a;background:#f8fafc}
main{max-width:1040px;margin:0 auto;padding:40px 20px;display:grid;gap:40px}@media(min-width:820px){main{grid-template-columns:1.2fr 1fr;align-items:start;padding-top:72px}}
.logo{display:block;width:auto;height:auto;max-width:220px;max-height:72px;margin:0 0 20px}.photo{display:block;width:100%;height:auto;max-height:460px;object-fit:cover;border-radius:16px;margin:0 0 24px}.brand{font-weight:600;border-left:4px solid ${color};padding-left:10px;margin:0 0 20px}h1{font-size:clamp(30px,5vw,46px);line-height:1.12;margin:0 0 14px;overflow-wrap:anywhere}
.lead{font-size:19px;color:#475569;margin:0 0 24px}ul{padding-left:22px;margin:0 0 24px}li{margin:8px 0}li::marker{color:${color}}.details{white-space:pre-line}
blockquote{margin:28px 0 0;padding:16px 20px;background:#fff;border-radius:12px;border:1px solid #e2e8f0}blockquote footer{margin-top:8px;color:#475569;font-size:15px}
.reviews h2{font-size:22px;margin:36px 0 0}.reviews blockquote{margin-top:14px;overflow-wrap:anywhere;white-space:pre-line}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;box-shadow:0 8px 30px rgb(15 23 42/.06)}.card h2{margin:0;font-size:20px}
label{display:block;font-size:14px;font-weight:600;margin-bottom:14px}input,textarea{display:block;width:100%;margin-top:5px;padding:11px 12px;font:inherit;font-weight:400;border:1px solid #94a3b8;border-radius:9px;background:#fff;color:inherit}
input:focus,textarea:focus,button:focus-visible{outline:3px solid ${color}66;outline-offset:1px}button{width:100%;padding:13px;font:inherit;font-weight:700;border:0;border-radius:9px;background:${color};color:${readableTextOn(color)};cursor:pointer}
.tick{display:flex;gap:9px;align-items:flex-start;font-weight:400}.tick input{width:auto;margin:4px 0 0}
.small{font-size:13px;color:#475569;margin:12px 0 0}.small a{color:inherit}.error{margin:0 0 14px;padding:10px 12px;border-radius:9px;background:#fef2f2;color:#991b1b;font-size:15px}.trap{position:absolute;left:-9999px;height:1px;width:1px}
</style></head><body><main><section>
${v.logo ? img(v.logo, v.businessName, 'class="logo"') : `<p class="brand">${esc(v.businessName)}</p>`}<h1>${esc(c.headline)}</h1>${c.subheadline ? `<p class="lead">${esc(c.subheadline)}</p>` : ''}
${v.image ? img(v.image, c.imageAlt ?? '', 'class="photo"') : ''}${c.benefits.length > 0 ? `<ul>${c.benefits.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}${c.details ? `<p class="details">${esc(c.details)}</p>` : ''}
${c.quote ? `<blockquote>${esc(c.quote)}${c.quoteName ? `<footer>${esc(c.quoteName)}</footer>` : ''}</blockquote>` : ''}
${c.showReviews && v.reviews ? renderPublicReviews(v.reviews) : ''}</section>${form}</main>${script}</body></html>`;
}
