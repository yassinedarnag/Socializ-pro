/** What the orders of an online shop say. Only counts and sums of real orders. */
import { shiftPeriod, type Finding } from './businessIntelligence.ts';
import { plural } from './businessHealth.ts';
import type { OrderItem } from './orderFile.ts';

export interface OrderRow {
  orderedOn: string;
  totalUsd: number;
  refundedUsd: number;
  clientId: string | null;
  items: OrderItem[];
}
export interface ProductRow {
  product: string;
  orders: number;
  units: number;
  /** Quantity times price, before order discounts and refunds. Null when the file has no prices. */
  salesUsd: number | null;
  previousUnits: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
/** One product may be written with different capitals. */
export const productKey = (name: string) => name.trim().toLowerCase();

function countProducts(orders: OrderRow[]) {
  const out = new Map<string, { product: string; orders: number; units: number; salesUsd: number | null }>();
  for (const o of orders) {
    const seen = new Set<string>();
    for (const i of o.items) {
      const key = productKey(i.product);
      const row = out.get(key) ?? { product: i.product, orders: 0, units: 0, salesUsd: 0 };
      if (!seen.has(key)) row.orders += 1;
      seen.add(key);
      row.units = round2(row.units + i.quantity);
      row.salesUsd = i.priceUsd === null || row.salesUsd === null ? null : round2(row.salesUsd + i.quantity * i.priceUsd);
      out.set(key, row);
    }
  }
  return out;
}

export function computeShopMonth(orders: OrderRow[], ym: string) {
  const own = orders.filter((o) => o.orderedOn.startsWith(ym));
  const products = countProducts(own);
  const before = countProducts(orders.filter((o) => o.orderedOn.startsWith(shiftPeriod(ym, -1))));
  const first = new Map<string, string>();
  for (const o of orders) if (o.clientId && o.orderedOn < (first.get(o.clientId) ?? '9')) first.set(o.clientId, o.orderedOn);
  const gross = own.reduce((n, o) => n + o.totalUsd, 0);
  return {
    orders: own.length,
    revenueUsd: own.length ? round2(gross - own.reduce((n, o) => n + o.refundedUsd, 0)) : null,
    refundedUsd: own.length ? round2(own.reduce((n, o) => n + o.refundedUsd, 0)) : null,
    averageOrderUsd: own.length ? round2(gross / own.length) : null,
    returningOrders: own.filter((o) => o.clientId && first.get(o.clientId)! < o.orderedOn).length,
    ordersWithoutBuyer: own.filter((o) => !o.clientId).length,
    products: [...products].map(([key, p]): ProductRow => ({ ...p, previousUnits: before.get(key)?.units ?? 0 })).sort((a, b) => (b.salesUsd ?? 0) - (a.salesUsd ?? 0) || b.units - a.units),
  };
}

export interface ProductPair {
  a: string;
  b: string;
  /** Orders with both, and orders with the first one. */
  together: number;
  withA: number;
}
const PAIR_MIN_ORDERS = 3;
const PAIR_MIN_SHARE = 0.2;

/** Products often bought in the same order. A pair is reported from the side where it is most typical. */
export function findPairs(orders: OrderRow[]): ProductPair[] {
  const names = new Map<string, string>();
  const single = new Map<string, number>();
  const pairs = new Map<string, number>();
  for (const o of orders) {
    for (const i of o.items) if (!names.has(productKey(i.product))) names.set(productKey(i.product), i.product);
    const keys = [...new Set(o.items.map((i) => productKey(i.product)))].sort().slice(0, 30);
    keys.forEach((a, n) => {
      single.set(a, (single.get(a) ?? 0) + 1);
      for (const b of keys.slice(n + 1)) pairs.set(JSON.stringify([a, b]), (pairs.get(JSON.stringify([a, b])) ?? 0) + 1);
    });
  }
  return [...pairs]
    .map(([key, together]) => {
      const [x, y] = JSON.parse(key) as [string, string];
      const [a, b] = single.get(x)! <= single.get(y)! ? [x, y] : [y, x];
      return { a: names.get(a)!, b: names.get(b)!, together, withA: single.get(a)! };
    })
    .filter((p) => p.together >= PAIR_MIN_ORDERS && p.together / p.withA >= PAIR_MIN_SHARE)
    .sort((p, q) => q.together - p.together || q.together / q.withA - p.together / p.withA)
    .slice(0, 5);
}

const WINDOW_DAYS = 30;
const FALLING_MIN_ORDERS = 5;
const STALE_DAYS = 30;
const dayBefore = (ymd: string, days: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

/** Advice from the orders. Everything is measured up to the newest order, because a file can be old. */
export function findShopAdvice(orders: OrderRow[], today: string): Finding[] {
  if (orders.length === 0) return [];
  const days = orders.map((o) => o.orderedOn).sort();
  const newest = days.at(-1)!;
  const findings: Finding[] = [];
  const age = Math.round((Date.parse(today) - Date.parse(newest)) / 86_400_000);
  if (age > STALE_DAYS) {
    findings.push({ key: 'shop:stale', goalMetric: 'revenue', title: 'Import your latest orders', detail: `Your newest order here is from ${newest}, ${age} days ago. Later sales may be missing in every report.`, section: 'shop' });
  }
  const from = dayBefore(newest, WINDOW_DAYS);
  const recent = countProducts(orders.filter((o) => o.orderedOn > from));
  // Without a full window before, a drop could only mean that the file starts there.
  if (days[0] <= dayBefore(from, WINDOW_DAYS)) {
    const before = countProducts(orders.filter((o) => o.orderedOn <= from && o.orderedOn > dayBefore(from, WINDOW_DAYS)));
    const drop = [...before]
      .map(([key, p]) => ({ ...p, now: recent.get(key)?.orders ?? 0 }))
      .filter((p) => p.orders >= FALLING_MIN_ORDERS && p.now <= p.orders / 2)
      .sort((a, b) => b.orders - b.now - (a.orders - a.now))[0];
    if (drop) {
      findings.push({ key: `shop:falling:${productKey(drop.product).slice(0, 150)}`, goalMetric: 'revenue', title: `Check "${drop.product}": it sells less`, detail: `In ${plural(drop.now, 'order')} during the 30 days up to ${newest}, against ${drop.orders} in the 30 days before.`, section: 'shop' });
    }
  }
  const [pair] = findPairs(orders.filter((o) => o.orderedOn > dayBefore(newest, 365)));
  if (pair) {
    findings.push({ key: `shop:pair:${`${productKey(pair.a).slice(0, 80)}+${productKey(pair.b).slice(0, 80)}`}`, goalMetric: 'revenue', title: `Offer "${pair.b}" to people who buy "${pair.a}"`, detail: `${pair.together} of ${pair.withA} orders with "${pair.a}" also had "${pair.b}". In Email Marketing, you can write to everyone who bought "${pair.a}".`, section: 'email' });
  }
  const best = [...recent.values()].sort((a, b) => b.orders - a.orders)[0];
  if (best && best.orders >= FALLING_MIN_ORDERS) {
    findings.push({ key: `shop:best:${productKey(best.product).slice(0, 150)}`, goalMetric: 'revenue', title: `Write a post about "${best.product}"`, detail: `It was in ${best.orders} orders during the 30 days up to ${newest}, more than any other product.`, section: 'studio' });
  }
  return findings;
}
