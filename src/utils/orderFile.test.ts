import assert from 'node:assert/strict';
import test from 'node:test';
import { computeMetrics, getReportingPeriod } from './businessIntelligence.ts';
import { buildOrders, detectDayOrder, detectMapping, parseAmount, parseCsv, parseDay, parseOrders } from './orderFile.ts';
import { computeShopMonth, findPairs, findShopAdvice, type OrderRow } from './shopInsights.ts';

const now = new Date('2026-06-30T10:00:00Z');
const read = (csv: string, order: 'mdy' | 'dmy' = 'mdy') => {
  const rows = parseCsv(csv);
  return buildOrders(rows, detectMapping(rows[0]), order, now);
};

test('csv: separators, quotes, line breaks inside a field, and the Excel mark', () => {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x, ""y""","1\n2"\r\n\r\n'), [['a', 'b'], ['x, "y"', '1\n2']]);
  assert.deepEqual(parseCsv('"a;1";b,c;d\n1;2;3'), [['a;1', 'b,c', 'd'], ['1', '2', '3']]);
  assert.deepEqual(parseCsv('a\tb\n1\t"open'), [['a', 'b'], ['1', 'open']]);
});

test('amounts in American and European writing', () => {
  const cases: Array<[string, number | null]> = [['1,234.50', 1234.5], ['1.234,50', 1234.5], ['$12', 12], ['12,5', 12.5], ['1,234', 1234], ['1,234,567', 1234567], ['0.1', 0.1], ['-5.00', -5], ['USD 7', 7], ['', null], ['12a', null], ['1.2.3', null]];
  for (const [raw, value] of cases) assert.equal(parseAmount(raw), value, raw);
});

test('dates: the shop decides the day, and unclear files are asked about', () => {
  assert.equal(parseDay('2026-05-01 23:59:00 -0700', 'mdy'), '2026-05-01');
  assert.deepEqual([parseDay('3/4/2026', 'mdy'), parseDay('3/4/2026 10:00', 'dmy'), parseDay('yesterday', 'mdy')], ['2026-03-04', '2026-04-03', null]);
  assert.deepEqual([detectDayOrder(['03/04/2026']), detectDayOrder(['03/04/2026', '13.04.2026']), detectDayOrder(['03/14/2026']), detectDayOrder(['2026-01-02'])], [null, 'dmy', 'mdy', 'none']);
});

const SHOPIFY = `Name,Email,Financial Status,Paid at,Total,Lineitem quantity,Lineitem name,Lineitem price,Billing Name,Billing Address1,Cancelled at,Refunded Amount,Currency,Created at
#1002,ANN@x.io,paid,2026-06-02 10:00:00 +0000,25.00,2,Rye bread,10.00,Ann Lee,1 Road,,0.00,USD,2026-06-02 10:00:00 +0000
#1002,ANN@x.io,,,,1,Butter,5.00,,,,,,2026-06-02 10:00:00 +0000
#1001,bob@x.io,partially_refunded,2026-06-01,30.00,3,Rye bread,10.00,Bob,2 Road,,10.00,USD,2026-06-01 09:00:00 +0000
#1003,,pending,,9.00,1,Butter,9.00,,,,0.00,USD,2026-06-03
#1004,c@x.io,paid,,9.00,1,Butter,9.00,,,2026-06-04,0.00,USD,2026-06-03
#1005,c@x.io,refunded,,9.00,1,Butter,9.00,,,2026-06-04,9.00,USD,2026-06-03
#1006,c@x.io,paid,,9.00,1,Butter,9.00,,,,0.00,EUR,2026-06-03
#1007,c@x.io,paid,,0.00,1,Butter,0.00,,,,0.00,USD,2026-06-03
#1008,c@x.io,paid,,abc,1,Butter,0.00,,,,0.00,USD,2026-06-03
#1009,c@x.io,paid,,5.00,1,Butter,0.00,,,,0.00,USD,2027-06-03
`;

test('a Shopify file: one order per number, only paid sales, nothing private', () => {
  const r = read(SHOPIFY);
  assert.deepEqual(r.orders.map((o) => [o.number, o.totalUsd, o.refundedUsd]), [['#1001', 30, 10], ['#1002', 25, 0], ['#1005', 9, 9]]);
  assert.deepEqual(r.orders[1], { number: '#1002', orderedOn: '2026-06-02', totalUsd: 25, refundedUsd: 0, buyer: { email: 'ann@x.io', name: 'Ann Lee' }, items: [{ product: 'Rye bread', quantity: 2, priceUsd: 10 }, { product: 'Butter', quantity: 1, priceUsd: 5 }] });
  assert.deepEqual([r.skipped, r.problemCount, r.problems[0].line], [{ notPaid: 2, free: 1, otherCurrency: 1 }, 2, 10]);
  assert.ok(!JSON.stringify(r.orders).includes('Road'));
  assert.deepEqual(parseOrders(r.orders, 10, now), r.orders, 'the server accepts what the browser prepares');
});

test('a simple file without products or buyers works too', () => {
  const r = read('Order ID;Date;Amount\n7;15.06.2026;1.200,50\n;16.06.2026;3\n', 'dmy');
  assert.deepEqual(r.orders, [{ number: '7', orderedOn: '2026-06-15', totalUsd: 1200.5, refundedUsd: 0, buyer: null, items: [] }]);
  assert.deepEqual(r.problems, [{ line: 3, text: 'No order number.' }]);
});

test('the server refuses orders that make no sense', () => {
  const good = { number: '1', orderedOn: '2026-06-01', totalUsd: 10, refundedUsd: 0, buyer: null, items: [] };
  for (const x of [{ number: '' }, { orderedOn: '2026-02-30' }, { orderedOn: '2027-01-01' }, { totalUsd: 0 }, { totalUsd: '10' }, { totalUsd: NaN }, { refundedUsd: 11 }, { refundedUsd: -1 }, { buyer: { email: 'x' } }, { items: [{ product: '', quantity: 1 }] }, { items: [{ product: 'a', quantity: 0 }] }, { items: [{ product: 'a', quantity: 1, priceUsd: -1 }] }]) {
    assert.throws(() => parseOrders([{ ...good, ...x }], 5, now), (e: any) => e.statusCode === 400, JSON.stringify(x));
  }
  assert.throws(() => parseOrders([good, good], 5, now), /repeated/);
  assert.throws(() => parseOrders([], 5, now));
});

const order = (orderedOn: string, products: string[], over: Partial<OrderRow> = {}): OrderRow => ({ orderedOn, totalUsd: 20, refundedUsd: 0, clientId: null, items: products.map((product) => ({ product, quantity: 1, priceUsd: 10 })), ...over });

test('month numbers: refunds, returning buyers, and unknown stays unknown', () => {
  const list = [order('2026-05-01', ['Bread'], { clientId: 'a' }), order('2026-06-01', ['bread', 'Butter'], { clientId: 'a', refundedUsd: 5 }), order('2026-06-02', ['Butter'], { clientId: 'b' }), order('2026-06-02', ['Tea'], { items: [{ product: 'Tea', quantity: 2, priceUsd: null }] })];
  const m = computeShopMonth(list, '2026-06');
  assert.deepEqual([m.orders, m.revenueUsd, m.refundedUsd, m.averageOrderUsd, m.returningOrders, m.ordersWithoutBuyer], [3, 55, 5, 20, 1, 1]);
  assert.deepEqual(m.products.map((p) => [p.product, p.units, p.salesUsd, p.previousUnits]), [['Butter', 2, 20, 0], ['bread', 1, 10, 1], ['Tea', 2, null, 0]]);
  const none = computeShopMonth(list, '2026-01');
  assert.deepEqual([none.orders, none.revenueUsd, none.averageOrderUsd], [0, null, null]);
});

test('advice needs evidence, and an old file is measured up to its own end', () => {
  const many = (n: number, day: string, products: string[]) => Array.from({ length: n }, () => order(day, products));
  const list = [...many(1, '2026-01-01', ['Tea']), ...many(8, '2026-02-10', ['Cake', 'Tea']), ...many(3, '2026-03-05', ['Cake', 'Tea']), ...many(6, '2026-03-20', ['Bread'])];
  const keys = findShopAdvice(list, '2026-06-30').map((f) => f.key);
  assert.deepEqual(keys, ['shop:stale', 'shop:falling:cake', 'shop:pair:cake+tea', 'shop:best:bread']);
  assert.deepEqual(findShopAdvice([], '2026-06-30'), []);
  assert.ok(!findShopAdvice(list.slice(1), '2026-03-20').some((f) => f.key.startsWith('shop:falling')), 'the file starts too late to know');
  assert.deepEqual(findPairs(many(2, '2026-03-05', ['Cake', 'Tea'])), []);
});

test('imported buyers are new customers, but not new leads', () => {
  const at = new Date('2026-06-05T12:00:00Z');
  const lead = (id: string, fromShop: boolean) => ({ id, name: id, leadSource: 'x', pipelineStage: 'won', monthlyValueUsd: 0, createdAt: at, fromShop });
  const records = { transactions: [], leads: [lead('shop', true), lead('lead', false)], stageEvents: [{ entityId: 'shop', to: 'won', occurredAt: at }], posts: [], campaigns: [] };
  const value = (ym: string, key: string) => computeMetrics(records, getReportingPeriod(ym, now)!, null).find((m) => m.key === key)!.value;
  assert.deepEqual([value('2026-06', 'new_customers'), value('2026-06', 'new_leads')], [1, 1]);
  assert.equal(value('2026-05', 'new_customers'), null, 'still unknown before tracking began');
});
