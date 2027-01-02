/**
 * Competitors: what their public pages say, and what changed between two visits.
 * Only the words on the page are known. Sales, visitors and ad budgets of others are not, and are never guessed.
 */
import type { Finding } from './businessIntelligence.ts';
import type { PageFacts } from './seo.ts';

export const MAX_COMPETITORS = 10;
export const MAX_PAGES = 5;
const MAX_LINES = 400;
const MAX_LISTED = 40;
/** Fewer words than this is no page: it is built by scripts, or it asks if we are a robot. */
export const MIN_PAGE_WORDS = 20;

export interface PageText {
  title: string;
  description: string;
  headings: string[];
  /** Each block of text on the page once, in order. */
  lines: string[];
}
export interface PriceChange {
  text: string;
  from: string;
  to: string;
}
export interface PageChanges {
  prices: PriceChange[];
  added: string[];
  removed: string[];
}

const NUMBER = String.raw`(?:\d{1,3}(?:[ .,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?!\d)`;
const CODES = 'USD|EUR|GBP|MAD|CHF|CAD|AUD';
const MONEY = new RegExp(String.raw`(?<![\d.,])(?:(?:[$€£]|\b(?:${CODES}))\s?${NUMBER}|${NUMBER}\s?(?:[$€£]|درهم|د\.م|(?:${CODES}|DHS?|euros?|dollars?)\b))`, 'giu');
const OFFER =
  /\d\s?%\s?(off|discount|de r[ée]duction|de remise|rabatt|de descuento|di sconto)|(^|\s)[-–−]\s?\d{1,2}\s?%|\b(free (trial|shipping|delivery|consultation|month|gift|sample)|special offer|limited offer|(summer|winter|spring|autumn|flash|clearance) sale|on sale|discount|black friday|soldes|remise|offre sp[ée]ciale|promotion|rabatt|angebot|descuento|oferta|sconto|essai gratuit|livraison gratuite)\b/iu;

export const findMoney = (line: string) => line.match(MONEY) ?? [];
export const isOffer = (line: string) => OFFER.test(line);
const countWords = (s: string) => (s.match(/[\p{L}\p{N}]+/gu) ?? []).length;

export function readText(facts: PageFacts): PageText {
  const lines: string[] = [];
  const seen = new Set<string>();
  let before = '';
  for (const raw of facts.lines) {
    if (lines.length >= MAX_LINES) break;
    let line = raw.slice(0, 300);
    // "$10 / month" alone says little, so it is kept with the line above it, usually the name of the product.
    const isPriceOnly = findMoney(line).length > 0 && countWords(line.replace(MONEY, '')) <= 3;
    if (isPriceOnly && before) line = `${before}: ${line}`.slice(0, 300);
    before = isPriceOnly ? '' : raw.slice(0, 150);
    if (!seen.has(line.toLowerCase())) lines.push(line);
    seen.add(line.toLowerCase());
  }
  return { title: facts.title.slice(0, 200), description: facts.description.slice(0, 400), headings: facts.h1.slice(0, 5), lines };
}

/** Numbers that are not a price or a percentage change by themselves: dates, counters, "3 people are looking". */
const keyOf = (line: string) => (findMoney(line).length > 0 || line.includes('%') ? line : line.replace(/\d+/g, '#')).toLowerCase();
const withoutPrices = (line: string) => line.replace(MONEY, '¤').toLowerCase();
const matters = (line: string) => countWords(line) >= 3 || findMoney(line).length > 0 || line.includes('%');

/** What is new and what is gone. Null when nothing that matters changed. The order on the page does not count. */
export function compareText(before: PageText, after: PageText): PageChanges | null {
  const all = (t: PageText) => [t.title, t.description, ...t.lines].filter(Boolean);
  const missingIn = (a: string[], b: string[]) => {
    const keys = new Set(b.map(keyOf));
    return [...new Map(a.filter((l) => matters(l) && !keys.has(keyOf(l))).map((l) => [keyOf(l), l])).values()];
  };
  let added = missingIn(all(after), all(before));
  let removed = missingIn(all(before), all(after));
  // The same words with another price, once before and once after: a changed price.
  const prices: PriceChange[] = [];
  for (const now of added.filter((l) => findMoney(l).length > 0)) {
    const same = (l: string) => withoutPrices(l) === withoutPrices(now);
    const old = removed.filter(same);
    if (old.length !== 1 || added.filter(same).length !== 1) continue;
    prices.push({ text: now, from: findMoney(old[0]).join(', '), to: findMoney(now).join(', ') });
    added = added.filter((l) => l !== now);
    removed = removed.filter((l) => l !== old[0]);
  }
  return prices.length + added.length + removed.length > 0 ? { prices: prices.slice(0, MAX_LISTED), added: added.slice(0, MAX_LISTED), removed: removed.slice(0, MAX_LISTED) } : null;
}

/** Lines worth showing first: prices and offers. */
export const pickOffers = (lines: string[], max = 8) => lines.filter((l) => findMoney(l).length > 0 || isOffer(l)).slice(0, max);

/** Pages of the same website that probably show prices or offers. */
export function suggestPages(links: string[], home: string, known: string[]): string[] {
  const host = (u: string) => new URL(u).hostname.replace(/^www\./, '');
  const key = (u: string) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  const have = new Set(known.map(key));
  return links
    .filter((l) => {
      const url = new URL(l);
      return host(l) === host(home) && !url.port && !url.search && l.length <= 300 && !have.has(key(l)) && /pric|tarif|preis|precio|prezzi|\bplans?\b|offer|offre|angebot|oferta|services?\b|menu/i.test(url.pathname) && !/\.(?!html?$|php$)[a-z0-9]{2,5}$/i.test(url.pathname);
    })
    .slice(0, 3);
}

export interface ChangeRecord {
  id: string;
  competitor: string;
  /** Day we noticed it. */
  on: string;
  changes: PageChanges;
}

const quote = (s: string) => `"${s.length > 120 ? `${s.slice(0, 117)}…` : s}"`;

/** Advice from changes of the last 30 days, newest first. */
export function findCompetitorAdvice(records: ChangeRecord[], today: string): Finding[] {
  const from = new Date(Date.parse(today) - 30 * 86_400_000).toISOString().slice(0, 10);
  const out: Finding[] = [];
  for (const r of records.filter((x) => x.on >= from).sort((a, b) => b.on.localeCompare(a.on))) {
    const [price] = r.changes.prices;
    const offer = r.changes.added.find(isOffer);
    if (price) {
      out.push({ key: `competitor:price:${r.id}`, goalMetric: 'revenue', title: `Compare your prices: ${r.competitor} changed one`, detail: `${price.from} became ${price.to}: ${quote(price.text)}. Noticed on ${r.on}.`, section: 'competitors' });
    }
    if (offer) {
      out.push({ key: `competitor:offer:${r.id}`, goalMetric: 'new_leads', title: `Show why people should choose you: ${r.competitor} has a new offer`, detail: `New on their page: ${quote(offer)}. Noticed on ${r.on}.`, section: 'studio' });
    }
  }
  return out.slice(0, 5);
}
