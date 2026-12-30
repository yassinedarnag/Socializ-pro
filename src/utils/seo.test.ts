import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePageContent, renderLandingPage, type PageContent } from './landingPage.ts';
import { parseVisitSource } from './attribution.ts';
import { buildSearchTemplate, checkSearch, compareChecks, findPageProblems, findSeoAdvice, groupProblems, isAllowed, isSearchVisit, markSameTitles, mentions, parseRobots, pickLinks, readPage, shorten, type SiteCheck } from './seo.ts';

const page = (over: Partial<PageContent> = {}) => parsePageContent({ headline: 'Garden care in Boston', subheadline: 'We look after gardens all year, so you can simply enjoy yours.', ctaLabel: 'Ask us', ...over });
const open = (c: PageContent) => checkSearch(c, 'Green Ltd').filter((x) => !x.ok).map((x) => x.key);

test('phrases match in any order, with accents and simple plurals', () => {
  assert.ok(mentions('Our Gardens: cáre for you', 'care garden'));
  assert.ok(mentions('Jardinería en Málaga', 'jardineria malaga'));
  assert.ok(!mentions('Garden tools', 'garden care'));
  assert.ok(!mentions('anything', ''));
  assert.ok(!mentions('category', 'cat'), 'short words must match fully');
});

test('landing page advice and the texts search engines get', () => {
  assert.deepEqual(open(page()), ['phrase', 'phraseTop', 'phraseText', 'words']);
  const good = page({ searchPhrase: 'garden care boston', seoTitle: 'Garden care in Boston | Green Ltd', details: `Garden care in Boston. ${'useful '.repeat(100)}` });
  assert.deepEqual(open(good), []);
  assert.deepEqual(open(page({ seoTitle: 'x'.repeat(61), searchPhrase: 'garden' })), ['title', 'phraseTop', 'words']);
  assert.throws(() => page({ seoTitle: 'x'.repeat(101) }), /title for search engines is too long/);
  assert.equal(page({ inSearch: 'yes' as never }).inSearch, undefined);
  assert.equal(shorten('one two three', 8), 'one two');
  assert.deepEqual(buildSearchTemplate(page(), 'Green Ltd'), { searchPhrase: '', seoTitle: 'Garden care in Boston | Green Ltd', seoDescription: 'We look after gardens all year, so you can simply enjoy yours.' });
});

test('landing page html: title, main address, and hidden only when asked', () => {
  const view = { slug: 's', url: 'https://a.test/p/s', businessName: 'Green Ltd', color: '#ffffff', nonce: 'n', visitId: 'v', query: '', countVisit: true, sent: false };
  const html = renderLandingPage(page({ seoTitle: 'A "good" <title>' }), view);
  assert.ok(html.includes('<title>A &#34;good&#34; &#60;title&#62;</title>') && html.includes('<link rel="canonical" href="https://a.test/p/s">'));
  assert.ok(!html.includes('noindex'), 'pages from before keep their behaviour');
  assert.ok(renderLandingPage(page({ inSearch: false }), view).includes('content="noindex"'));
  assert.ok(renderLandingPage(page({ inSearch: true }), { ...view, sent: true }).includes('content="noindex"'), 'the thank-you view is no page to find');
  assert.ok(!renderLandingPage(page(), { ...view, url: '' }).includes('canonical'));
});

test('visits from search engines, without ads', () => {
  const visit = (query: string, from: string) => {
    const s = parseVisitSource(query, from, 'a.test');
    return isSearchVisit(s.channel, s.medium);
  };
  assert.deepEqual(['https://www.google.com/', 'https://www.google.co.ma/', 'https://duckduckgo.com/', 'https://search.yahoo.com/', 'https://uk.search.yahoo.com/', 'https://www.bing.com/'].map((r) => visit('', r)), [true, true, true, true, true, true]);
  assert.deepEqual([visit('?gclid=1', 'https://www.google.com/'), visit('?utm_source=google&utm_medium=cpc', ''), visit('', 'https://l.instagram.com/'), visit('', ''), visit('', 'https://mail.yahoo.com')], [false, false, false, false, false]);
});

test('robots.txt: groups, wildcards and the longest rule', () => {
  const r = parseRobots('# hi\nUser-agent: *\nDisallow: /private\nAllow: /private/open\nDisallow: /*.pdf$\n\nUser-agent: Googlebot\nUser-agent: bingbot\nDisallow: /\nAllow: /$\nSitemap: https://a.test/s.xml');
  assert.deepEqual(['/', '/private/x', '/private/open/1', '/a.pdf', '/a.pdf?x', '/other'].map((p) => isAllowed(r, 'us', p)), [true, false, true, false, true, true]);
  assert.deepEqual([isAllowed(r, 'googlebot', '/'), isAllowed(r, 'googlebot', '/x'), r.sitemaps.length], [true, false, 1]);
  assert.ok(isAllowed(parseRobots('User-agent: *\nDisallow:'), 'us', '/'));
  assert.ok(isAllowed(parseRobots('<html>'), 'us', '/'));
});

const HTML = `<!DOCTYPE html><html><head><title> Bread &amp; more </title><title>second</title>
<!-- <meta name="robots" content="noindex"> --><meta name="viewport" content="width=device-width"><meta content='Fresh "bread"' name=Description>
<meta name="robots" content="index, max-image-preview:none"><link rel="canonical" href="/"><script>var a = "<h1>no</h1>";</script></head>
<body><h1>Fresh <b>bread</b></h1><p title="a > b">Five words are in here</p><img src=a><img src=b alt=""><a href="/shop#x">Shop</a><a href='mailto:a@b.c'>M</a><a href=about>About</a><svg><title>icon</title></svg></body></html>`;

test('reading a page', () => {
  const f = readPage(HTML, 'https://bakery.test/');
  assert.deepEqual([f.title, f.description, f.noindex, f.canonical, f.hasMobileView, f.h1, f.images, f.imagesWithoutAlt, f.links], ['Bread & more', 'Fresh "bread"', false, 'https://bakery.test/', true, ['Fresh bread'], 2, 1, ['https://bakery.test/shop', 'https://bakery.test/about']]);
  assert.equal(f.words, 10);
  assert.ok(readPage('<meta name=robots content="NOINDEX,follow">', 'https://a.test').noindex);
  assert.deepEqual(readPage('<h1><img alt="Logo Ltd"></h1>', 'https://a.test').h1, ['Logo Ltd']);
});

test('a page built to keep the server busy is read quickly', () => {
  for (const part of ['<!--', '<a ', '<script>', '<a x="', '<', '<h1>', '&', '<title>', '</', '<a href=/b>', ' ', "='", '<svg><svg/>']) {
    const started = Date.now();
    readPage(part.repeat(Math.floor(1_500_000 / part.length)), 'https://a.test/');
    assert.ok(Date.now() - started < 3000, `${part}: ${Date.now() - started} ms`);
  }
});

test('problems, same titles, links worth opening, and what changed', () => {
  const facts = readPage(HTML, 'https://bakery.test/');
  const ok = { url: 'https://bakery.test/', status: 200, ms: 100, blocked: false, robotsHeader: '', facts };
  assert.deepEqual(findPageProblems(ok), ['little_text', 'images']);
  assert.deepEqual(findPageProblems({ ...ok, url: 'https://bakery.test/shop', ms: 4000, robotsHeader: 'noindex' }), ['noindex', 'other_main', 'little_text', 'images', 'slow']);
  assert.deepEqual([findPageProblems({ ...ok, status: 404, facts: null }), findPageProblems({ ...ok, blocked: true })], [['broken'], ['blocked']]);
  const pages = markSameTitles([{ url: 'https://b.test/1', status: 200, title: 'A', problems: [] }, { url: 'https://b.test/2', status: 200, title: 'a', problems: [] }, { url: 'https://b.test/3', status: 404, title: '', problems: ['broken'] }, { url: 'https://b.test/4', status: 404, title: '', problems: ['broken'] }]);
  assert.deepEqual(pages.map((p) => p.problems), [['same_title'], ['same_title'], ['broken'], ['broken']]);
  const site: SiteCheck = { site: 'b.test', pages, problems: ['no_sitemap'] };
  assert.deepEqual(groupProblems(site).map((g) => [g.key, g.pages.length]), [['broken', 2], ['same_title', 2], ['no_sitemap', 0]]);
  assert.deepEqual(compareChecks({ ...site, problems: ['not_secure'], pages: [{ ...pages[0], problems: [] }] }, site), { solved: 2, added: 1 });
  const links = ['https://www.b.test/', 'https://b.test/a', 'http://www.b.test/a/', 'https://b.test/x.pdf', 'https://b.test/y.html', 'https://b.test/?add=1', 'https://b.test/logout', 'https://b.test/cart/', 'https://b.test/design-inspiration', 'https://other.test/a'];
  assert.deepEqual(pickLinks(links, 'https://b.test/', 9), ['https://b.test/a', 'https://b.test/y.html', 'https://b.test/design-inspiration']);
});

test('advice needs evidence', () => {
  const months = [30, 10, 0].map((n, i) => ({ ym: `2026-0${i + 4}`, visits: 100, searchVisits: n, searchRequests: 0 }));
  const row = { id: 'p1', name: 'Garden', isLive: true, inSearch: null, checks: [{ key: 'title', ok: false, label: 'A title' }] };
  const site: SiteCheck = { site: 'b.test', pages: [{ url: 'https://b.test/', status: 200, title: '', problems: ['no_title'] }], problems: [] };
  assert.deepEqual(findSeoAdvice([row, { ...row, id: 'p2', inSearch: true }, { ...row, id: 'p3', inSearch: false }, { ...row, id: 'p4', isLive: false }], months, { result: site, on: '2026-06-01' }).map((f) => f.key), ['seo:drop:2026-05', 'seo:site:no_title', 'seo:decide:p1', 'seo:page:p2']);
  assert.deepEqual(findSeoAdvice([], months.map((m) => ({ ...m, searchVisits: null })), null), []);
});
