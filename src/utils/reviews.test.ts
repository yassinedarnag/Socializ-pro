import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePageContent, renderLandingPage } from './landingPage.ts';
import { buildReplyTemplate, computeStats, parseReviewForm, parseReviewLinks, renderReviewPage } from './reviews.ts';

const today = '2026-06-30';
const bad = (fn: () => unknown, what: unknown) => assert.throws(fn, (e: any) => e.statusCode === 400, JSON.stringify(what));

test('the form takes 1 to 5 whole stars and a real date', () => {
  assert.deepEqual(parseReviewForm({ rating: '4', text: ' Good\r\nfood ', name: ' Ann  Lee ' }, today), { rating: 4, body: 'Good\nfood', authorName: 'Ann Lee', reviewedOn: today });
  for (const x of [{}, { rating: '0' }, { rating: 6 }, { rating: '4.5' }, { rating: 5, reviewedOn: '2026-07-01' }, { rating: 5, reviewedOn: '2026-02-30' }, { rating: 5, text: 'x'.repeat(2001) }]) bad(() => parseReviewForm(x, today), x);
});

test('public links must be safe web addresses', () => {
  assert.deepEqual(parseReviewLinks([{ name: ' Google ', url: 'https://g.page/r/x' }]), [{ name: 'Google', url: 'https://g.page/r/x' }]);
  for (const url of ['javascript:alert(1)', 'http://a.example', 'g.page', '']) bad(() => parseReviewLinks([{ name: 'G', url }]), url);
  bad(() => parseReviewLinks([{ name: '', url: 'https://a.example' }]), 'name');
  bad(() => parseReviewLinks(Array(5).fill({ name: 'G', url: 'https://a.example' })), 'five');
});

test('no reviews means no average, not zero', () => {
  assert.deepEqual(computeStats([]), { count: 0, average: null, stars: [0, 0, 0, 0, 0] });
  assert.deepEqual(computeStats([5, 4, 4]), { count: 3, average: 4.3, stars: [0, 0, 0, 2, 1] });
});

test('everyone sees the same public links, and typed text stays text', () => {
  const page = (over: object) => renderReviewPage({ nonce: 'n', businessName: '<b>Shop</b>', color: 'x', links: [{ name: '<i>G</i>', url: 'https://g.example/?a=1&b="2"' }], sent: null, ...over });
  const form = page({ error: '<u>', values: { rating: '2', text: '</textarea><script>', name: '"><img>', publish: true } });
  assert.ok(!/<b>|<u>|<script|<img|g\.example/.test(form) && form.includes('value="2" required checked') && form.includes('value="yes" checked'));
  const thanks = page({ sent: { reply: '<script>hi' } });
  assert.ok(!/<i>|<script/.test(thanks) && thanks.includes('&#38;b=&#34;2&#34;') && thanks.includes('Answer from'));
});

test('a landing page shows chosen reviews with the average of all of them', () => {
  const view = { slug: 's', url: '', businessName: 'Shop', color: '', nonce: 'n', visitId: '', query: '', countVisit: false, sent: false, reviews: { average: 3.5, count: 8, items: [{ rating: 4, body: '<b>Nice', authorName: 'Ann Lee' }] } };
  const html = renderLandingPage(parsePageContent({ showReviews: true }), view);
  assert.ok(html.includes('3.5 out of 5 on average, from all 8 reviews') && html.includes('&#60;b&#62;Nice') && html.includes('<footer>Ann</footer>') && !html.includes('Lee'));
  assert.ok(!renderLandingPage(parsePageContent({}), view).includes('What customers say'));
});

test('the ready-made answer fits the rating and promises nothing', () => {
  assert.match(buildReplyTemplate({ rating: 5, authorName: 'Ann Lee' }, 'Shop'), /^Hi Ann,[\s\S]*glad[\s\S]*Shop$/);
  assert.match(buildReplyTemplate({ rating: 3, authorName: '' }, 'Shop'), /^Hello,[\s\S]*sorry/);
});
