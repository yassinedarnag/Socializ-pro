import assert from 'node:assert/strict';
import { test } from 'node:test';
import { looksBroken, oldPricesIn, withNewPrices } from './brandWatch.ts';

const cake = { text: 'Wedding cake 1,300 MAD', from: '1,200 MAD', to: '1,300 MAD' };

test('finds texts with an old price, however it is written, and only for the same thing', () => {
  assert.deepEqual(oldPricesIn('Our wedding cakes from 1200 dh!', [cake]), ['1200 dh']);
  assert.deepEqual(oldPricesIn('A wedding cake for 1 200.00 MAD', [cake]), ['1 200.00 MAD']);
  assert.deepEqual(oldPricesIn('A garden table for 1200 MAD', [cake]), [], 'another thing with the same price');
  assert.deepEqual(oldPricesIn('Wedding cake 1,300 MAD', [cake]), []);
  assert.deepEqual(oldPricesIn('كعكة الزفاف 120 درهم', [{ text: 'كعكة الزفاف 150 درهم', from: '120 درهم', to: '150 درهم' }]), ['120 درهم']);
});

test('puts a new price only where there is no doubt', () => {
  assert.equal(withNewPrices('Wedding cakes for 1200 dh, with delivery', [cake]), 'Wedding cakes for 1,300 dh, with delivery');
  assert.equal(withNewPrices('Wedding cake 1200 MAD, table 1200 MAD', [cake]), 'Wedding cake 1200 MAD, table 1200 MAD');
  assert.equal(withNewPrices('Wedding cake 1200 MAD', [cake, { text: 'Small wedding cake $5', from: '1200 MAD', to: '900 MAD' }]), 'Wedding cake 1200 MAD');
  assert.equal(withNewPrices('Bread 5 MAD, cake 90 MAD', [{ text: 'Bread 5 MAD, cake 95 MAD', from: '5 MAD, 90 MAD', to: '5 MAD, 95 MAD' }]), 'Bread 5 MAD, cake 95 MAD');
});

test('an almost empty page does not count as a change', () => {
  const lines = Array.from({ length: 12 }, (_, i) => `line ${i}`);
  assert.deepEqual([looksBroken({ lines }, { lines: ['Back soon'] }), looksBroken({ lines }, { lines: lines.slice(3) })], [true, false]);
});
