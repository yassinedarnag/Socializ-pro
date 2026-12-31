import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { activityEvents, businessTransactions, clients, shopImports, shopOrders } from '../db/schema.ts';
import { HttpError } from '../middleware/security.ts';
import { getReportingPeriod, shiftPeriod, type Finding } from '../utils/businessIntelligence.ts';
import { plural } from '../utils/businessHealth.ts';
import type { ShopOrder } from '../utils/orderFile.ts';
import { computeShopMonth, findPairs, findShopAdvice, productKey } from '../utils/shopInsights.ts';
import { newId, phraseFacts, recordActivity } from './businessIntelligenceService.ts';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = Pick<typeof db, 'select'>;
const EXPLAIN_AI_CREDITS = 2;
const cents = (n: number) => Math.round(n * 100);
const lock = (tx: Tx, workspaceId: string) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`shop:${workspaceId}`}))`);
const live = isNull(businessTransactions.voidedAt);

const findKnown = (q: Reader, workspaceId: string, shop: string, numbers: string[]) =>
  q
    .select({ order: shopOrders, voidedAt: businessTransactions.voidedAt })
    .from(shopOrders)
    .innerJoin(businessTransactions, eq(businessTransactions.id, shopOrders.transactionId))
    .where(and(eq(shopOrders.workspaceId, workspaceId), eq(shopOrders.shop, shop), inArray(shopOrders.number, numbers)));

/** Sales typed in by hand that are not yet connected to an order. Each can match one order only. */
async function handEntered(q: Reader, workspaceId: string, days: string[]) {
  const rows = await q
    .select({ id: businessTransactions.id, clientId: businessTransactions.clientId, amountUsd: businessTransactions.amountUsd, occurredOn: businessTransactions.occurredOn })
    .from(businessTransactions)
    .where(
      and(
        eq(businessTransactions.workspaceId, workspaceId),
        eq(businessTransactions.kind, 'sale'),
        inArray(businessTransactions.source, ['manual', 'won_lead']),
        inArray(businessTransactions.occurredOn, [...new Set(days)]),
        live,
        sql`NOT EXISTS (SELECT 1 FROM ${shopOrders} o WHERE o.transaction_id = ${businessTransactions.id})`,
      ),
    );
  return {
    /** Same day, same amount, and nobody else's sale. */
    take(o: { orderedOn: string; totalUsd: number }, clientId: string | null | undefined) {
      const i = rows.findIndex((r) => r.occurredOn === o.orderedOn && cents(r.amountUsd) === cents(o.totalUsd) && (clientId === undefined || !r.clientId || r.clientId === clientId));
      return i < 0 ? null : rows.splice(i, 1)[0];
    },
  };
}

/** What an import would do. Changes nothing. */
export async function checkOrders(workspaceId: string, shop: string, orders: ShopOrder[]) {
  const known = new Map((await findKnown(db, workspaceId, shop, orders.map((o) => o.number))).map((k) => [k.order.number, k]));
  const fresh = orders.filter((o) => !known.has(o.number));
  const hand = fresh.length ? await handEntered(db, workspaceId, fresh.map((o) => o.orderedOn)) : null;
  return {
    fresh: fresh.length,
    known: known.size,
    newRefunds: orders.filter((o) => known.has(o.number) && !known.get(o.number)!.voidedAt && o.refundedUsd > known.get(o.number)!.order.refundedUsd).length,
    changedTotals: orders.filter((o) => known.has(o.number) && cents(known.get(o.number)!.order.totalUsd) !== cents(o.totalUsd)).length,
    alreadyEntered: hand ? fresh.filter((o) => hand.take(o, undefined)).length : 0,
  };
}

/** A buyer became a customer with their first order. An older file can move that day back. */
async function refreshFirstOrder(tx: Tx, workspaceId: string, clientIds: string[]): Promise<void> {
  if (clientIds.length === 0) return;
  const first = tx
    .select({ clientId: shopOrders.clientId, at: sql<string>`((min(${shopOrders.orderedOn}) || ' 12:00')::timestamp)`.as('at') })
    .from(shopOrders)
    .where(and(eq(shopOrders.workspaceId, workspaceId), inArray(shopOrders.clientId, clientIds)))
    .groupBy(shopOrders.clientId)
    .as('first');
  const at = sql`least(${first.at}, now() at time zone 'utc')`;
  await tx.update(clients).set({ createdAt: at }).from(first).where(and(eq(clients.id, first.clientId), eq(clients.fromShop, true)));
  await tx
    .update(activityEvents)
    .set({ occurredAt: at })
    .from(first)
    .where(and(eq(activityEvents.workspaceId, workspaceId), eq(activityEvents.entityId, first.clientId), eq(activityEvents.type, 'lead.stage_changed'), sql`${activityEvents.properties}->>'from' = 'shop'`));
}

/** Finds or adds the buyers. Someone who bought is a customer, so an open lead moves to Won. */
async function saveBuyers(tx: Tx, workspaceId: string, importId: string, orders: ShopOrder[]) {
  const buyers = new Map<string, { name: string; firstOn: string }>();
  for (const o of orders) {
    if (!o.buyer) continue;
    const b = buyers.get(o.buyer.email);
    buyers.set(o.buyer.email, { name: b?.name || o.buyer.name, firstOn: b && b.firstOn < o.orderedOn ? b.firstOn : o.orderedOn });
  }
  const emails = [...buyers.keys()].sort();
  const ids = new Map<string, string>();
  if (emails.length === 0) return { ids, people: [] };
  // The same lock as the public forms, so one email never becomes two people.
  for (const email of emails) await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${workspaceId}:${email}`}))`);
  const found = await tx
    .select({ id: clients.id, email: sql<string>`lower(${clients.email})`, stage: clients.pipelineStage, createdAt: clients.createdAt })
    .from(clients)
    .where(and(eq(clients.workspaceId, workspaceId), inArray(sql`lower(${clients.email})`, emails)))
    .orderBy(clients.createdAt);
  const people: Array<{ id: string; from: string | null }> = [];
  const events: Array<typeof activityEvents.$inferInsert> = [];
  const won = (id: string, from: string, at: Date) =>
    events.push({ id: newId('evt'), workspaceId, type: 'lead.stage_changed', entityType: 'client', entityId: id, properties: { from, to: 'won', importId }, occurredAt: at });

  for (const f of found) ids.set(f.email, f.id); // the newest entry wins, as with the forms
  const moved = found.filter((f) => ids.get(f.email) === f.id && f.stage !== 'won');
  for (const f of moved) {
    people.push({ id: f.id, from: f.stage });
    won(f.id, f.stage, new Date(Math.max(f.createdAt.getTime(), Date.parse(`${buyers.get(f.email)!.firstOn}T12:00:00Z`))));
  }
  if (moved.length > 0) await tx.update(clients).set({ pipelineStage: 'won', status: 'active' }).where(inArray(clients.id, moved.map((m) => m.id)));

  const added = emails.filter((e) => !ids.has(e)).map((email) => {
    const { name, firstOn } = buyers.get(email)!;
    const id = `cli-${crypto.randomUUID().slice(0, 18)}`;
    const createdAt = new Date(Math.min(Date.now(), Date.parse(`${firstOn}T12:00:00Z`)));
    ids.set(email, id);
    people.push({ id, from: null });
    won(id, 'shop', createdAt);
    return { id, workspaceId, code: `SHOP-${crypto.randomInt(1000, 10_000)}`, name: name || email, contactName: name || email.split('@')[0], email, leadSource: 'Online shop', status: 'active', pipelineStage: 'won', fromShop: true, createdAt };
  });
  if (added.length > 0) await tx.insert(clients).values(added);
  if (events.length > 0) await tx.insert(activityEvents).values(events);
  return { ids, people };
}

/**
 * Saves one part of a file. Every order counts once, however often it is sent, so an import that
 * stopped half-way can simply be started again.
 */
export async function importOrders(workspaceId: string, input: { importId: string; shop: string; fileName: string; orders: ShopOrder[]; addBuyers: boolean; linkEntered: boolean }) {
  const { importId, shop, orders } = input;
  return db.transaction(async (tx) => {
    await lock(tx, workspaceId);
    await tx.insert(shopImports).values({ id: importId, workspaceId, shop, fileName: input.fileName }).onConflictDoNothing();
    const [run] = await tx.select().from(shopImports).where(and(eq(shopImports.id, importId), eq(shopImports.workspaceId, workspaceId)));
    if (!run || run.shop !== shop) throw new HttpError(404, 'Import not found.');
    if (run.undoneAt) throw new HttpError(409, 'This import was undone. Start a new one.');

    const known = new Map((await findKnown(tx, workspaceId, shop, orders.map((o) => o.number))).map((k) => [k.order.number, k]));
    const transactions: Array<typeof businessTransactions.$inferInsert> = [];
    const book = (kind: 'sale' | 'refund', orderId: string, number: string, clientId: string | null, occurredOn: string, amountUsd: number, refundedBefore = 0) => {
      const id = newId('txn');
      transactions.push({ id, workspaceId, clientId, kind, amountUsd, occurredOn, description: `Order ${number} (${shop})`, source: 'shop', sourceRef: kind === 'sale' ? orderId : `${orderId}:refund:${cents(refundedBefore)}` });
      return id;
    };

    // Known orders: only a higher refund is new. The file has no refund date, so it counts on the order's day.
    let refundsAdded = 0;
    for (const o of orders) {
      const k = known.get(o.number);
      if (!k || k.voidedAt || o.refundedUsd <= k.order.refundedUsd) continue;
      const refundedUsd = Math.min(o.refundedUsd, k.order.totalUsd);
      if (refundedUsd <= k.order.refundedUsd) continue;
      book('refund', k.order.id, o.number, k.order.clientId, k.order.orderedOn, Math.round((refundedUsd - k.order.refundedUsd) * 100) / 100, k.order.refundedUsd);
      await tx.update(shopOrders).set({ refundedUsd }).where(eq(shopOrders.id, k.order.id));
      refundsAdded += 1;
    }

    const fresh = orders.filter((o) => !known.has(o.number));
    const { ids, people } = input.addBuyers ? await saveBuyers(tx, workspaceId, importId, fresh) : { ids: new Map<string, string>(), people: [] };
    const hand = input.linkEntered && fresh.length > 0 ? await handEntered(tx, workspaceId, fresh.map((o) => o.orderedOn)) : null;
    let salesLinked = 0;
    const rows = fresh.map((o) => {
      const id = newId('ord');
      const clientId = (o.buyer && ids.get(o.buyer.email)) ?? null;
      const same = hand?.take(o, clientId);
      if (same) salesLinked += 1;
      const owner = clientId ?? same?.clientId ?? null;
      const transactionId = same?.id ?? book('sale', id, o.number, clientId, o.orderedOn, o.totalUsd);
      if (o.refundedUsd > 0) {
        book('refund', id, o.number, owner, o.orderedOn, o.refundedUsd);
        refundsAdded += 1;
      }
      return { id, workspaceId, importId, shop, number: o.number, orderedOn: o.orderedOn, totalUsd: o.totalUsd, refundedUsd: o.refundedUsd, items: o.items, clientId: owner, transactionId };
    });
    if (transactions.length > 0) await tx.insert(businessTransactions).values(transactions);
    if (rows.length > 0) await tx.insert(shopOrders).values(rows);
    await refreshFirstOrder(tx, workspaceId, [...new Set(ids.values())]);

    const [saved] = await tx
      .update(shopImports)
      .set({
        ordersAdded: sql`${shopImports.ordersAdded} + ${rows.length}`,
        ordersKnown: sql`${shopImports.ordersKnown} + ${known.size}`,
        salesLinked: sql`${shopImports.salesLinked} + ${salesLinked}`,
        refundsAdded: sql`${shopImports.refundsAdded} + ${refundsAdded}`,
        people: sql`${shopImports.people} || ${JSON.stringify(people)}::jsonb`,
      })
      .where(eq(shopImports.id, importId))
      .returning();
    if (rows.length > 0) await recordActivity(tx, { workspaceId, type: 'shop.orders_imported', entityType: 'shop_import', entityId: importId, properties: { orders: rows.length } });
    return { ordersAdded: saved.ordersAdded, ordersKnown: saved.ordersKnown, salesLinked: saved.salesLinked, refundsAdded: saved.refundsAdded, buyersAdded: saved.people.filter((p) => p.from === null).length };
  });
}

/** Takes back what an import did. People who did anything else since then stay. */
export async function undoImport(workspaceId: string, importId: string) {
  return db.transaction(async (tx) => {
    await lock(tx, workspaceId);
    const [run] = await tx.select().from(shopImports).where(and(eq(shopImports.id, importId), eq(shopImports.workspaceId, workspaceId)));
    if (!run) throw new HttpError(404, 'Import not found.');
    if (run.undoneAt) throw new HttpError(409, 'This import was already undone.');
    // Sales entered by hand keep counting. They were only connected to an order.
    await tx
      .update(businessTransactions)
      .set({ voidedAt: new Date() })
      .where(and(eq(businessTransactions.workspaceId, workspaceId), eq(businessTransactions.source, 'shop'), live, sql`split_part(${businessTransactions.sourceRef}, ':', 1) IN (SELECT id FROM ${shopOrders} WHERE import_id = ${importId})`));
    const orders = await tx.delete(shopOrders).where(eq(shopOrders.importId, importId)).returning({ clientId: shopOrders.clientId });

    const idle = (extra = sql``) => sql`NOT EXISTS (SELECT 1 FROM business_transactions t WHERE t.client_id = ${clients.id} AND t.voided_at IS NULL) AND NOT EXISTS (SELECT 1 FROM shop_orders o WHERE o.client_id = ${clients.id})${extra}`;
    const added = run.people.filter((p) => p.from === null).map((p) => p.id);
    let peopleRemoved = 0;
    if (added.length > 0) {
      const untouched = sql` AND NOT EXISTS (SELECT 1 FROM contact_consents c WHERE c.workspace_id = ${clients.workspaceId} AND c.email = lower(${clients.email}))
        AND NOT EXISTS (SELECT 1 FROM web_visits v WHERE v.client_id = ${clients.id})
        AND NOT EXISTS (SELECT 1 FROM review_requests r WHERE r.client_id = ${clients.id})
        AND NOT EXISTS (SELECT 1 FROM loyalty_cards l WHERE l.client_id = ${clients.id})
        AND NOT EXISTS (SELECT 1 FROM loyalty_entries e WHERE e.client_id = ${clients.id} AND e.transaction_id IS NULL)
        AND ${clients.notes} = '' AND ${clients.nextAction} = '' AND ${clients.pipelineStage} = 'won'`;
      const gone = await tx.delete(clients).where(and(eq(clients.workspaceId, workspaceId), inArray(clients.id, added), idle(untouched))).returning({ id: clients.id });
      peopleRemoved = gone.length;
      if (gone.length > 0) await tx.delete(activityEvents).where(and(eq(activityEvents.workspaceId, workspaceId), inArray(activityEvents.entityId, gone.map((g) => g.id))));
    }
    for (const p of run.people.filter((x) => x.from !== null)) {
      const back = await tx.update(clients).set({ pipelineStage: p.from!, status: 'prospect' }).where(and(eq(clients.id, p.id), eq(clients.workspaceId, workspaceId), eq(clients.pipelineStage, 'won'), idle())).returning({ id: clients.id });
      if (back.length > 0) await tx.delete(activityEvents).where(and(eq(activityEvents.workspaceId, workspaceId), eq(activityEvents.entityId, p.id), sql`${activityEvents.properties}->>'importId' = ${importId}`));
    }
    await refreshFirstOrder(tx, workspaceId, [...new Set(orders.map((o) => o.clientId).filter((id) => id !== null))]);
    await tx.update(shopImports).set({ undoneAt: new Date(), people: [] }).where(eq(shopImports.id, importId));
    await recordActivity(tx, { workspaceId, type: 'shop.import_undone', entityType: 'shop_import', entityId: importId, properties: { orders: orders.length } });
    return { ordersRemoved: orders.length, peopleRemoved, fileName: run.fileName };
  });
}

/** Orders that still count: a sale removed in Business Review takes its order with it. */
const loadOrders = (q: Reader, workspaceId: string) =>
  q
    .select({ orderedOn: shopOrders.orderedOn, totalUsd: shopOrders.totalUsd, refundedUsd: shopOrders.refundedUsd, clientId: shopOrders.clientId, items: shopOrders.items })
    .from(shopOrders)
    .innerJoin(businessTransactions, and(eq(businessTransactions.id, shopOrders.transactionId), live))
    .where(eq(shopOrders.workspaceId, workspaceId))
    // Oldest first, so a product written in two ways always gets the same name.
    .orderBy(asc(shopOrders.orderedOn), asc(shopOrders.id));

/** Products each customer bought, for writing to them. Fully refunded orders do not count. */
export async function loadBoughtProducts(q: Reader, workspaceId: string): Promise<Map<string, Map<string, string>>> {
  const out = new Map<string, Map<string, string>>();
  for (const o of await loadOrders(q, workspaceId)) {
    if (!o.clientId || o.refundedUsd >= o.totalUsd) continue;
    const own = out.get(o.clientId) ?? new Map<string, string>();
    for (const i of o.items) own.set(productKey(i.product), i.product);
    out.set(o.clientId, own);
  }
  return out;
}

export async function getShop(workspaceId: string, ym: string) {
  const [orders, imports] = await Promise.all([
    loadOrders(db, workspaceId),
    db.select().from(shopImports).where(eq(shopImports.workspaceId, workspaceId)).orderBy(desc(shopImports.createdAt)).limit(200),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const days = orders.map((o) => o.orderedOn).sort();
  const month = computeShopMonth(orders, ym);
  return {
    period: ym,
    isClosed: getReportingPeriod(ym)?.isClosed ?? false,
    totalOrders: orders.length,
    firstOn: days[0] ?? null,
    lastOn: days.at(-1) ?? null,
    // Actual or historical: every number comes from imported orders.
    month: { ...month, products: month.products.slice(0, 50), productCount: month.products.length },
    previous: (({ products: _p, ...m }) => m)(computeShopMonth(orders, shiftPeriod(ym, -1))),
    pairs: findPairs(orders.filter((o) => o.orderedOn > new Date(Date.parse(days.at(-1) ?? today) - 365 * 86_400_000).toISOString().slice(0, 10))),
    shops: [...new Set(imports.filter((i) => !i.undoneAt).map((i) => i.shop))],
    imports: imports.slice(0, 20).map(({ people, workspaceId: _ws, ...i }) => ({ ...i, buyersAdded: people.filter((p) => p.from === null).length })),
    advice: findShopAdvice(orders, today),
  };
}

export const isShopFinding = (key: string) => key.startsWith('shop:');
export const getShopFindings = async (workspaceId: string): Promise<Finding[]> => findShopAdvice(await loadOrders(db, workspaceId), new Date().toISOString().slice(0, 10));

export async function explainShop(workspaceId: string, ym: string) {
  const d = await getShop(workspaceId, ym);
  const top = d.month.products.slice(0, 5);
  const facts = {
    month: ym,
    monthIsOver: d.isClosed,
    orders: d.month.orders,
    ordersMonthBefore: d.previous.orders,
    revenueUsdAfterRefunds: d.month.revenueUsd,
    refundedUsd: d.month.refundedUsd,
    averageOrderUsd: d.month.averageOrderUsd,
    ordersFromReturningBuyers: d.month.returningOrders,
    bestProducts: top.map((p) => ({ product: p.product, units: p.units, unitsMonthBefore: p.previousUnits })),
    newestOrder: d.lastOn,
  };
  const fallback =
    d.month.orders === 0
      ? `There are no imported orders in ${ym}.`
      : [
          `${plural(d.month.orders, 'order')} in ${ym}, ${d.previous.orders} the month before.`,
          `$${d.month.revenueUsd!.toFixed(2)} after refunds, $${d.month.averageOrderUsd!.toFixed(2)} per order on average.`,
          ...(top.length > 0 ? [`Best product: ${top[0].product} (${top[0].units} sold).`] : []),
          `${plural(d.month.returningOrders, 'order')} came from returning buyers.`,
        ].join('\n');
  return phraseFacts(workspaceId, { role: 'You explain how an online shop did in one month, which products matter, and one thing to look at next.', facts, fallback, credits: EXPLAIN_AI_CREDITS });
}
