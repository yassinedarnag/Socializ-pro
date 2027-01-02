/**
 * Search engines: advice for landing pages, reading a website, and what was found on it.
 * Everything here is common guidance. Nobody can promise a place in search results, so there is no score.
 */
import type { Finding } from './businessIntelligence.ts';
import { plural } from './businessHealth.ts';
import type { PageCheck, PageContent } from './landingPage.ts';

export const TITLE_RANGE = [15, 60] as const;
export const DESCRIPTION_RANGE = [50, 160] as const;
const MIN_WORDS = 100;

const words = (text: string) => text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) ?? [];

/** Whether every word of the phrase is in the text, in any order. "Garden" also counts for "gardens". */
export function mentions(text: string, phrase: string): boolean {
  const have = words(text);
  const want = words(phrase);
  return want.length > 0 && want.every((w) => have.some((h) => h === w || (w.length > 3 && h.startsWith(w)) || (h.length > 3 && w.startsWith(h))));
}

export const searchTitle = (c: PageContent, businessName: string) => c.seoTitle || c.headline || businessName;
export const searchDescription = (c: PageContent) => c.seoDescription || c.subheadline;
const between = (text: string, [min, max]: readonly [number, number]) => text.length >= min && text.length <= max;
/** Cuts at a word, so a suggestion never ends in the middle of one. */
export const shorten = (text: string, max: number) => (text.length <= max ? text : text.slice(0, max + 1).replace(/\s+\S*$/, '').slice(0, max).replace(/[\s,;:–-]+$/, ''));

/** Advice for a landing page. Used by the editor and by the SEO section, so both always agree. */
export function checkSearch(c: PageContent, businessName: string): PageCheck[] {
  const phrase = c.searchPhrase ?? '';
  const text = [c.subheadline, ...c.benefits, c.details].join(' ');
  return [
    { key: 'title', ok: between(searchTitle(c, businessName), TITLE_RANGE), label: `A title of ${TITLE_RANGE[0]} to ${TITLE_RANGE[1]} characters. Longer ones are often cut off` },
    { key: 'description', ok: between(searchDescription(c), DESCRIPTION_RANGE), label: `A description of ${DESCRIPTION_RANGE[0]} to ${DESCRIPTION_RANGE[1]} characters` },
    { key: 'phrase', ok: phrase.length > 0, label: 'The words your customers would search for' },
    { key: 'phraseTop', ok: mentions(searchTitle(c, businessName), phrase) && mentions(c.headline, phrase), label: 'Your search words are in the title and in the headline' },
    { key: 'phraseText', ok: mentions(text, phrase), label: 'Your search words are also in the text' },
    { key: 'words', ok: words(`${c.headline} ${text}`).length >= MIN_WORDS, label: `At least ${MIN_WORDS} words that explain your offer` },
  ];
}

/** A title and description from the customer's own words, for when AI is not available. */
export function buildSearchTemplate(c: PageContent, businessName: string) {
  const full = `${c.headline} | ${businessName}`;
  return {
    searchPhrase: c.searchPhrase ?? '',
    seoTitle: c.headline ? (full.length <= TITLE_RANGE[1] ? full : shorten(c.headline, TITLE_RANGE[1])) : shorten(businessName, TITLE_RANGE[1]),
    seoDescription: shorten([c.subheadline, ...c.benefits, c.details].map((s) => s.trim()).filter(Boolean).map((s) => (/[.!?]$/.test(s) ? s : `${s}.`)).join(' ').replace(/\s+/g, ' '), DESCRIPTION_RANGE[1]),
  };
}

// ---- visits from search engines ----

const SEARCH_ENGINES = /^(google|bing|duckduckgo|ecosia|qwant|startpage|yandex|baidu|(.*\.)?search\.(yahoo|brave|naver)|seznam)/i;
/** Paid ads also come from Google, so the link's medium decides. */
export const isSearchVisit = (channel: string, medium: string) => (medium === '' || medium === 'organic') && SEARCH_ENGINES.test(channel);

// ---- robots.txt ----

export interface RobotsRules {
  groups: Array<{ agents: string[]; rules: Array<{ allow: boolean; path: string }> }>;
  sitemaps: string[];
}

export function parseRobots(text: string): RobotsRules {
  const out: RobotsRules = { groups: [], sitemaps: [] };
  let inAgents = false;
  for (const raw of text.slice(0, 500_000).split(/\r\n?|\n/)) {
    const line = raw.split('#', 1)[0];
    const at = line.indexOf(':');
    if (at < 0) continue;
    const key = line.slice(0, at).trim().toLowerCase();
    const value = line.slice(at + 1).trim();
    if (key === 'sitemap' && value) out.sitemaps.push(value);
    if (key === 'user-agent') {
      if (!inAgents) out.groups.push({ agents: [], rules: [] });
      out.groups.at(-1)!.agents.push(value.toLowerCase());
      inAgents = true;
    } else if (key === 'allow' || key === 'disallow') {
      inAgents = false;
      if (value) out.groups.at(-1)?.rules.push({ allow: key === 'allow', path: value });
    }
  }
  return out;
}

/** The longest matching rule decides, and "allow" wins a tie, as Google does it. */
export function isAllowed(robots: RobotsRules, agent: string, path: string): boolean {
  const own = robots.groups.filter((g) => g.agents.includes(agent));
  const rules = (own.length > 0 ? own : robots.groups.filter((g) => g.agents.includes('*'))).flatMap((g) => g.rules);
  let best = { allow: true, length: -1 };
  for (const r of rules) {
    if (matchesRule(r.path, path) && (r.path.length > best.length || (r.path.length === best.length && r.allow))) best = { allow: r.allow, length: r.path.length };
  }
  return best.allow;
}

function matchesRule(rule: string, path: string): boolean {
  const toEnd = rule.endsWith('$');
  const parts = (toEnd ? rule.slice(0, -1) : rule).split('*');
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  for (let i = 1; i < parts.length; i += 1) {
    if (toEnd && i === parts.length - 1) return path.length - parts[i].length >= at && path.endsWith(parts[i]);
    const found = path.indexOf(parts[i], at);
    if (found < 0) return false;
    at = found + parts[i].length;
  }
  return !toEnd || at === path.length;
}

// ---- reading a page ----

export interface PageFacts {
  title: string;
  description: string;
  noindex: boolean;
  canonical: string;
  hasMobileView: boolean;
  h1: string[];
  words: number;
  images: number;
  imagesWithoutAlt: number;
  links: string[];
  /** The visible text, one entry per block (paragraph, list item, heading, cell). */
  lines: string[];
}

const BLOCKS = new Set('address article aside blockquote body br button dd details div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol option p pre section summary table tbody td tfoot th thead tr ul'.split(' '));
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', copy: '©', reg: '®', rsquo: '’', lsquo: '‘', laquo: '«', raquo: '»', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ouml: 'ö', uuml: 'ü', auml: 'ä', szlig: 'ß' };
export const decodeEntities = (s: string) =>
  s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (all, e: string) => {
    if (e[0] !== '#') return NAMED[e] ?? all;
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
/** "none" means noindex too, but "max-image-preview:none" does not. A name in front can limit it to one search engine. */
const saysNoindex = (value: string) => value.toLowerCase().split(',').some((t) => /^\s*(googlebot\s*:\s*)?(noindex|none)\s*$/.test(t));
const tidy = (s: string) => decodeEntities(s).replace(/\s+/g, ' ').trim();

function readAttributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.slice(0, 20_000).matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g)) out[m[1].toLowerCase()] ??= tidy(m[2] ?? m[3] ?? m[4] ?? '');
  return out;
}

/** Position after the ">" that closes the tag, ignoring any ">" inside quotes. -1 when it never closes. */
function endOfTag(html: string, from: number): number {
  let quote = '';
  for (let i = from; i < html.length; i += 1) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = '';
    } else if ((ch === '"' || ch === "'") && html[i - 1] === '=') quote = ch;
    else if (ch === '>') return i + 1;
  }
  return -1;
}

/**
 * Reads what search engines look at. It walks through the page once and never searches the same part
 * twice, because the page comes from outside and could be built to keep the server busy.
 */
export function readPage(html: string, pageUrl: string): PageFacts {
  const facts: PageFacts = { title: '', description: '', noindex: false, canonical: '', hasMobileView: false, h1: [], words: 0, images: 0, imagesWithoutAlt: 0, links: [], lines: [] };
  const links = new Set<string>();
  let base = pageUrl;
  const absolute = (href: string) => {
    try {
      return new URL(href, base).href;
    } catch {
      return '';
    }
  };
  let heading: string | null = null;
  let block: string[] = [];
  const endBlock = () => {
    const line = tidy(block.join(''));
    if (line) facts.lines.push(line);
    block = [];
  };
  let seenTitle = false;
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    const text = html.slice(i, lt < 0 ? undefined : lt);
    if (text) block.push(text);
    if (text.trim()) {
      facts.words += words(decodeEntities(text)).length;
      if (heading !== null) heading += text;
    }
    if (lt < 0) break;
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      if (end < 0) break;
      i = end + 3;
      continue;
    }
    const name = /^<(\/?)([a-z][a-z0-9]*)/i.exec(html.slice(lt, lt + 30));
    if (!name && !html.startsWith('<!', lt) && !html.startsWith('<?', lt)) {
      i = lt + 1;
      continue;
    }
    const end = endOfTag(html, lt + 1);
    if (end < 0) break;
    i = end;
    if (!name) continue;
    const tag = name[2].toLowerCase();
    if (BLOCKS.has(tag)) endBlock();
    if (name[1]) {
      if (tag === 'h1' && heading !== null) {
        if (tidy(heading)) facts.h1.push(tidy(heading).slice(0, 300));
        heading = null;
      } else if (heading !== null) heading += ' ';
      continue;
    }
    // What is inside these is not text of the page.
    if (['script', 'style', 'noscript', 'template', 'title', 'textarea', 'svg'].includes(tag) && !html.slice(lt, end).endsWith('/>')) {
      const close = new RegExp(`</${tag}`, 'gi');
      close.lastIndex = end;
      const found = close.exec(html);
      if (tag === 'title' && !seenTitle) {
        facts.title = tidy(html.slice(end, found?.index ?? end)).slice(0, 500);
        seenTitle = true;
      }
      if (!found) break;
      i = found.index;
      continue;
    }
    if (tag === 'h1') heading = '';
    if (!['base', 'meta', 'link', 'img', 'a'].includes(tag)) continue;
    const a = readAttributes(html.slice(lt + name[0].length, end - 1));
    if (tag === 'base' && a.href) base = absolute(a.href) || base;
    if (tag === 'meta') {
      const key = (a.name ?? '').toLowerCase();
      if (key === 'description' && !facts.description) facts.description = (a.content ?? '').slice(0, 1000);
      if ((key === 'robots' || key === 'googlebot') && saysNoindex(a.content ?? '')) facts.noindex = true;
      if (key === 'viewport') facts.hasMobileView = true;
    }
    if (tag === 'link' && /(^|\s)canonical(\s|$)/i.test(a.rel ?? '') && a.href && !facts.canonical) facts.canonical = absolute(a.href);
    if (tag === 'img') {
      facts.images += 1;
      if (heading !== null && a.alt) heading += ` ${a.alt} `; // a logo can be the heading
      if (a.alt === undefined) facts.imagesWithoutAlt += 1; // an empty alt is right for decoration
    }
    if (tag === 'a' && a.href && links.size < 2000) {
      const href = absolute(a.href).split('#', 1)[0];
      if (/^https?:/.test(href)) links.add(href);
    }
  }
  endBlock();
  facts.links = [...links];
  return facts;
}

// ---- the check of a website ----

/** Most important first. The order also decides which advice is shown first. */
export const SITE_PROBLEMS = {
  blocked: 'robots.txt keeps Google away from this page',
  noindex: 'The page tells search engines not to show it',
  broken: 'The link leads to a page that does not work',
  not_secure: 'The website does not use https, so browsers call it "not secure"',
  no_title: 'No title',
  no_mobile: 'Not prepared for phones',
  other_main: 'The page names another page as the main one, so search engines may show that one',
  no_description: 'No description',
  same_title: 'Another page has the same title',
  no_heading: 'No main heading (h1)',
  little_text: `Fewer than ${MIN_WORDS} words. Text that only appears through scripts is not counted`,
  long_title: `The title is longer than ${TITLE_RANGE[1]} characters`,
  images: 'Images without a description (alt text)',
  slow: 'Slow: over 3 seconds when we opened it once',
  no_sitemap: 'No sitemap found. It helps search engines find all pages',
  no_page_link: 'No checked page links to your landing pages here. Links help people and search engines find them',
} as const;
export type SiteProblem = keyof typeof SITE_PROBLEMS;
/** What to do about each one. */
export const SITE_FIXES: Record<SiteProblem, string> = {
  blocked: 'Let Google read your website: change robots.txt',
  noindex: 'Allow search engines to show your pages',
  broken: 'Repair broken links on your website',
  not_secure: 'Switch your website to https',
  no_title: 'Give every page a title',
  no_mobile: 'Make your website work on phones',
  other_main: 'Check which page is named as the main one',
  no_description: 'Write a description for each page',
  same_title: 'Give each page its own title',
  no_heading: 'Add a main heading to each page',
  little_text: 'Explain your offer in more words',
  long_title: 'Shorten long page titles',
  images: 'Describe your images',
  slow: 'Make slow pages faster',
  no_sitemap: 'Add a sitemap to your website',
  no_page_link: 'Link your website to your landing pages',
};

export interface CheckedPage {
  url: string;
  status: number;
  title: string;
  problems: SiteProblem[];
}
export interface SiteCheck {
  site: string;
  pages: CheckedPage[];
  /** Problems of the website as a whole. */
  problems: SiteProblem[];
}

export function findPageProblems(p: { url: string; status: number; ms: number; blocked: boolean; robotsHeader: string; facts: PageFacts | null }): SiteProblem[] {
  if (p.blocked) return ['blocked'];
  if (p.status >= 400 || !p.facts) return ['broken'];
  const f = p.facts;
  const plain = (u: string) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  const found: Array<[SiteProblem, boolean]> = [
    ['noindex', f.noindex || saysNoindex(p.robotsHeader)],
    ['no_title', !f.title],
    ['no_mobile', !f.hasMobileView],
    ['other_main', f.canonical !== '' && plain(f.canonical) !== plain(p.url)],
    ['no_description', !f.description],
    ['no_heading', f.h1.length === 0],
    ['little_text', f.words < MIN_WORDS],
    ['long_title', f.title.length > TITLE_RANGE[1]],
    ['images', f.imagesWithoutAlt > 0],
    ['slow', p.ms > 3000],
  ];
  return found.filter(([, is]) => is).map(([key]) => key);
}

export function markSameTitles(pages: CheckedPage[]): CheckedPage[] {
  const n = new Map<string, number>();
  for (const p of pages) if (p.title) n.set(p.title.toLowerCase(), (n.get(p.title.toLowerCase()) ?? 0) + 1);
  return pages.map((p) => ((n.get(p.title.toLowerCase()) ?? 0) > 1 ? { ...p, problems: [...p.problems, 'same_title'] } : p));
}

/** Links worth opening: same website, and nothing that could be a file or an action such as "add to cart". */
export function pickLinks(links: string[], home: string, max: number): string[] {
  const host = (u: string) => new URL(u).hostname.replace(/^www\./, '');
  const key = (u: string) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  const seen = new Set([key(home)]);
  const out: string[] = [];
  for (const l of links) {
    if (out.length >= max) break;
    const url = new URL(l);
    if (host(l) !== host(home) || url.port || url.search || seen.has(key(l))) continue;
    if (/\.(?!html?$|php$|aspx?$)[a-z0-9]{2,5}$/i.test(url.pathname) || /\/(log-?(in|out)|sign-?(in|out|up)|cart|checkout|admin|wp-[a-z-]+)(\/|\.|$)/i.test(url.pathname)) continue;
    seen.add(key(l));
    out.push(l);
  }
  return out;
}

/** Problems by kind, most important first, with the pages that have them. */
export function groupProblems(check: SiteCheck): Array<{ key: SiteProblem; pages: string[] }> {
  return (Object.keys(SITE_PROBLEMS) as SiteProblem[])
    .map((key) => ({ key, pages: check.pages.filter((p) => p.problems.includes(key)).map((p) => p.url), whole: check.problems.includes(key) }))
    .filter((g) => g.whole || g.pages.length > 0)
    .map(({ key, pages }) => ({ key, pages }));
}

/** What changed since the check before. Only pages in both checks count, so a page we did not open is not "solved". */
export function compareChecks(now: SiteCheck, before: SiteCheck): { solved: number; added: number } {
  const list = (c: SiteCheck, other: SiteCheck) => new Set([...c.problems.map((k) => `|${k}`), ...c.pages.filter((p) => other.pages.some((o) => o.url === p.url)).flatMap((p) => p.problems.map((k) => `${p.url}|${k}`))]);
  const [a, b] = [list(now, before), list(before, now)];
  return { solved: [...b].filter((k) => !a.has(k)).length, added: [...a].filter((k) => !b.has(k)).length };
}

// ---- advice ----

export interface SeoPage {
  id: string;
  name: string;
  isLive: boolean;
  inSearch: boolean | null;
  checks: PageCheck[];
}
export interface SearchMonth {
  ym: string;
  /** Null: nothing was recorded yet in that month. */
  visits: number | null;
  searchVisits: number | null;
  searchRequests: number | null;
}

const MIN_VISITS_TO_COMPARE = 20;

/** `months` is oldest first and ends with the running month. */
export function findSeoAdvice(pages: SeoPage[], months: SearchMonth[], check: { result: SiteCheck; on: string } | null): Finding[] {
  const out: Finding[] = [];
  const base = { goalMetric: 'new_leads' as const };
  const [before, last] = months.slice(-3, -1);
  if (before?.searchVisits && last?.searchVisits !== null && last && before.searchVisits >= MIN_VISITS_TO_COMPARE && last.searchVisits! <= before.searchVisits / 2) {
    out.push({ ...base, key: `seo:drop:${last.ym}`, title: 'Fewer people found your pages through search', detail: `${plural(last.searchVisits!, 'visit')} from search engines in ${last.ym}, against ${before.searchVisits} in ${before.ym}. Check that your pages are still online.`, section: 'pages' });
  }
  for (const g of check ? groupProblems(check.result).slice(0, 3) : []) {
    out.push({ ...base, key: `seo:site:${g.key}`, title: SITE_FIXES[g.key], detail: `${g.pages.length > 0 ? `Found on ${g.pages.length} of ${plural(check!.result.pages.length, 'page')}` : 'Found'} when we checked ${check!.result.site} on ${check!.on}.`, section: 'seo' });
  }
  for (const p of pages.filter((x) => x.isLive)) {
    const open = p.checks.filter((c) => !c.ok);
    if (p.inSearch === null) {
      out.push({ ...base, key: `seo:decide:${p.id}`, title: `Decide if people may find "${p.name}" through search`, detail: 'It is online, but not in the list of pages we give to search engines.', section: 'pages' });
    } else if (p.inSearch && open.length > 0) {
      out.push({ ...base, key: `seo:page:${p.id}`, title: `Improve "${p.name}" for search engines`, detail: `${plural(open.length, 'point')} open. First: ${open[0].label.toLowerCase()}.`, section: 'pages' });
    }
  }
  return out.slice(0, 6);
}
