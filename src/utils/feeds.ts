/** News for the daily ideas: answers of the open news index GDELT, and the RSS or Atom feeds a customer chose. */
import { decodeEntities } from './seo.ts';

export interface NewsItem {
  title: string;
  url: string;
  publisher: string;
  publishedAt: Date | null;
}
export const MAX_KEYWORDS = 8;
export const MAX_FEEDS = 5;

/** `content` is the text inside the element; markup in a title is removed. */
function inside(block: string, names: string[]): string {
  for (const name of names) {
    const start = block.search(new RegExp(`<${name}(\\s[^>]*)?>`, 'i'));
    if (start === -1) continue;
    const from = block.indexOf('>', start) + 1;
    const end = block.toLowerCase().indexOf(`</${name.toLowerCase()}>`, from);
    if (end === -1) continue;
    const raw = block.slice(from, end).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
    return decodeEntities(decodeEntities(raw).replace(/<[^<>]{0,500}>/g, ' ')).replace(/\s+/g, ' ').trim();
  }
  return '';
}

const readDate = (value: string) => {
  const date = new Date(value);
  return value && !Number.isNaN(date.getTime()) ? date : null;
};
function webAddress(value: string): string {
  try {
    const url = new URL(value.trim());
    return ['http:', 'https:'].includes(url.protocol) && !url.username ? url.href : '';
  } catch {
    return '';
  }
}

/** The newest entries of an RSS or Atom feed. Null when it is not a feed. */
export function parseFeed(xml: string, max = 30): { title: string; items: NewsItem[] } | null {
  const isAtom = /<feed[\s>]/i.test(xml.slice(0, 3000));
  if (!isAtom && !/<(rss|rdf:RDF)[\s>]/i.test(xml.slice(0, 3000))) return null;
  const tag = isAtom ? 'entry' : 'item';
  const blocks = xml.split(new RegExp(`<${tag}(?=[\\s>])`, 'i'));
  const title = inside(blocks[0], ['title']).slice(0, 120);
  const items = blocks.slice(1, max + 1).flatMap((rest): NewsItem[] => {
    const block = rest.slice(0, 50_000);
    const link = isAtom ? decodeEntities(/<link(?![^>]*rel=["'](?!alternate))[^>]*href=["']([^"']+)["']/i.exec(block)?.[1] ?? '') : inside(block, ['link', 'guid']);
    const url = webAddress(link);
    const text = inside(block, ['title']).slice(0, 300);
    return url && text ? [{ title: text, url, publisher: title, publishedAt: readDate(inside(block, isAtom ? ['published', 'updated'] : ['pubDate', 'dc:date'])) }] : [];
  });
  return { title, items };
}

/** GDELT searches news of the last days in many languages, with English words. */
export function newsSearchUrl(keywords: readonly string[], days = 3): string | null {
  const words = keywords.map((k) => k.replace(/["()]/g, ' ').replace(/\s+/g, ' ').trim()).filter((k) => k.length >= 3);
  if (words.length === 0) return null;
  const query = words.map((w) => (/[\s-]/.test(w) ? `"${w}"` : w)).join(' OR ');
  const url = new URL('https://api.gdeltproject.org/api/v2/doc/doc');
  url.search = new URLSearchParams({ query: words.length > 1 ? `(${query})` : query, mode: 'artlist', format: 'json', maxrecords: '40', timespan: `${days}d`, sort: 'hybridrel' }).toString();
  return url.href;
}

/** Null when the answer is not a list: GDELT explains its errors in plain text. */
export function parseNewsSearch(body: string): NewsItem[] | null {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  const list = (data as { articles?: unknown } | null)?.articles;
  if (!Array.isArray(list)) return data && typeof data === 'object' ? [] : null;
  return list.flatMap((a: Record<string, unknown>): NewsItem[] => {
    const url = webAddress(String(a?.url ?? ''));
    const title = decodeEntities(String(a?.title ?? '')).replace(/\s+/g, ' ').replace(/ ([,.:;!?%])/g, '$1').trim().slice(0, 300);
    const seen = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)/.exec(String(a?.seendate ?? ''));
    return url && title ? [{ title, url, publisher: String(a.domain ?? '').slice(0, 120), publishedAt: seen ? readDate(`${seen[1]}-${seen[2]}-${seen[3]}T${seen[4]}:${seen[5]}:00Z`) : null }] : [];
  });
}

const words = (s: string) => new Set(s.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3));
/** The same story from several newspapers counts once. */
export function withoutRepeats<T extends { title: string; url: string }>(items: T[]): T[] {
  const kept: Array<{ item: T; words: Set<string> }> = [];
  for (const item of items) {
    const mine = words(item.title);
    const same = kept.some((k) => k.item.url === item.url || (mine.size > 0 && [...mine].filter((w) => k.words.has(w)).length / Math.max(mine.size, k.words.size) > 0.6));
    if (!same) kept.push({ item, words: mine });
  }
  return kept.map((k) => k.item);
}

/** News a shop should not use to sell something: deaths, disasters, war, crime. */
const SENSITIVE = /\b(dead|dies|died|death|deaths|killed|killing|murder|shooting|war|attack|attacks|bomb|terror\w*|earthquake|crash|rape|suicide|victims?|hostages?|mort|morts|tué\w*|guerre|attentat|séisme|meurtre|viol|victimes?)\b|قتل|مقتل|وفاة|حرب|زلزال|هجوم|ضحايا/iu;
export const isSensitive = (title: string) => SENSITIVE.test(title);
