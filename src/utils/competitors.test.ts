import assert from 'node:assert/strict';
import test from 'node:test';
import { compareText, findCompetitorAdvice, findMoney, isOffer, pickOffers, readText, suggestPages, type PageText } from './competitors.ts';
import { readPage } from './seo.ts';

const page = (...lines: string[]): PageText => ({ title: 'T', description: '', headings: [], lines });

test('prices in different currencies and ways of writing', () => {
  const cases: Array<[string, string[]]> = [
    ['Now $1,299.00!', ['$1,299.00']], ['1 200,50 € par an', ['1 200,50 €']], ['from 99 DH to 150 MAD', ['99 DH', '150 MAD']], ['USD 20 or £15', ['USD 20', '£15']],
    ['Call 555 1234', []], ['since 1999', []], ['20 euros', ['20 euros']], ['5 dhows', []], ['Room 12.', []], ['$5.', ['$5']],
  ];
  for (const [text, money] of cases) assert.deepEqual(findMoney(text).map((m) => m.trim()), money, text);
  assert.deepEqual(['20% off today', '100% natural', 'Livraison gratuite', 'We offer great service', '-15 % sur tout', 'Free trial'].map(isOffer), [true, false, true, false, true, true]);
});

test('text is read per block, and a lone price keeps the name above it', () => {
  const html = '<title>Shop</title><h1>Our <b>plans</b></h1><ul><li>Basic<br>$<span>10</span>/month</li><li>Pro</li><li>$20</li></ul><script>var x="$99"</script><p>Hello   there</p><p>Hello there</p>';
  assert.deepEqual(readText(readPage(html, 'https://a.test')).lines, ['Our plans', 'Basic', 'Basic: $10/month', 'Pro', 'Pro: $20', 'Hello there']);
});

test('changes: prices are paired, counters and the order are ignored', () => {
  const before = page('Basic: $10 a month', 'Pro: $20 a month', 'Open every single day', '12 people are looking', 'Home');
  assert.equal(compareText(before, page('Home', '99 people are looking', 'Open every single day', 'Pro: $20 a month', 'Basic: $10 a month')), null);
  assert.equal(compareText(before, page('Start', ...before.lines)), null, 'one or two words are menus, not news');
  assert.deepEqual(compareText(before, page('Basic: $12 a month', 'Pro: $20 a month', '12 people are looking', 'Free shipping this week')), {
    prices: [{ text: 'Basic: $12 a month', from: '$10', to: '$12' }], added: ['Free shipping this week'], removed: ['Open every single day'],
  });
  // Two prices with the same words cannot be told apart, so they are shown as new and gone.
  const two = compareText(page('Only $1', 'Only $2'), page('Only $3', 'Only $4'))!;
  assert.deepEqual([two.prices.length, two.added.length, two.removed.length], [0, 2, 2]);
  assert.equal(compareText(page(), page(...Array.from({ length: 100 }, (_, i) => `Offer ${i}% for you`)))!.added.length, 40);
  assert.deepEqual(compareText({ ...page(), title: 'Old shop title' }, { ...page(), title: 'New shop title' }), { prices: [], added: ['New shop title'], removed: ['Old shop title'] });
});

test('pages that may show prices', () => {
  const links = ['https://a.test/pricing', 'https://www.a.test/', 'https://a.test/tarifs.html', 'https://b.test/prices', 'https://a.test/prices.pdf', 'https://a.test/prices?x=1', 'https://a.test/airplanes', 'https://a.test/services'];
  assert.deepEqual(suggestPages(links, 'https://www.a.test/', ['https://a.test/services/']), ['https://a.test/pricing', 'https://a.test/tarifs.html']);
  assert.deepEqual(pickOffers(['a', 'b $5', 'free trial']), ['b $5', 'free trial']);
});

test('advice comes from recent changes only', () => {
  const change = (id: string, on: string) => ({ id, competitor: 'Rival', on, changes: { prices: [{ text: 'Basic: $12', from: '$10', to: '$12' }], added: ['Free trial for all'], removed: [] } });
  assert.deepEqual(findCompetitorAdvice([change('old', '2026-04-01'), change('a', '2026-06-01'), change('b', '2026-06-10')], '2026-06-20').map((f) => f.key), ['competitor:price:b', 'competitor:offer:b', 'competitor:price:a', 'competitor:offer:a']);
});
