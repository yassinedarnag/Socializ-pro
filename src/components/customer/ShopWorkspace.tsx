import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Sparkles, Undo2, Upload } from 'lucide-react';
import { roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import { shiftPeriod, type Finding, type Section } from '../../utils/businessIntelligence.ts';
import { buildOrders, detectDayOrder, detectMapping, MAX_ORDERS, ORDER_FIELDS, parseCsv, REQUIRED_FIELDS, type DayOrder, type Mapping, type OrderField } from '../../utils/orderFile.ts';
import type { ProductPair, ProductRow } from '../../utils/shopInsights.ts';
import { cardCls, format, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { SuggestionList } from './SuggestionList.tsx';

interface MonthNumbers {
  orders: number;
  revenueUsd: number | null;
  refundedUsd: number | null;
  averageOrderUsd: number | null;
  returningOrders: number;
  ordersWithoutBuyer: number;
}
interface ImportRow {
  id: string;
  shop: string;
  fileName: string;
  ordersAdded: number;
  ordersKnown: number;
  salesLinked: number;
  refundsAdded: number;
  buyersAdded: number;
  createdAt: string;
  undoneAt: string | null;
}
interface ShopData {
  period: string;
  isClosed: boolean;
  totalOrders: number;
  firstOn: string | null;
  lastOn: string | null;
  month: MonthNumbers & { products: ProductRow[]; productCount: number };
  previous: MonthNumbers;
  pairs: ProductPair[];
  shops: string[];
  imports: ImportRow[];
  suggestions: Finding[];
}
interface OpenFile {
  name: string;
  rows: string[][];
  map: Mapping;
  /** Set by hand when the file does not settle it. */
  dayOrder: DayOrder | null;
  shop: string;
  newShop: string;
  isUsd: boolean;
  addBuyers: boolean;
  linkEntered: boolean;
}
interface CheckResult {
  fresh: number;
  known: number;
  newRefunds: number;
  changedTotals: number;
  alreadyEntered: number;
}
interface ShopWorkspaceProps {
  workspaceId: string;
  role: CustomerRole;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onOpenSection: (section: Section) => void;
}

const BATCH = 500;
const MAX_FILE_MB = 30;
const thisMonth = () => new Date().toISOString().slice(0, 7);
const orders = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'order' : 'orders'}`;
const EXAMPLE = 'Order number,Order date,Order total,Currency,Payment status,Refunded amount,Buyer name,Buyer email,Product,Quantity,Product price\n1001,2026-01-15,30.00,USD,paid,0,Anna Example,anna@example.com,Rye bread,2,10.00\n1001,,,,,,,,Butter,1,10.00\n';

async function readText(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes); // how older versions of Excel save files
  }
}

export function ShopWorkspace({ workspaceId, role, liveRefreshTick, apiCall, notify, onOpenSection }: ShopWorkspaceProps) {
  const [data, setData] = useState<ShopData | null>(null);
  const [month, setMonth] = useState(thisMonth);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<OpenFile | null>(null);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [checkError, setCheckError] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [explained, setExplained] = useState<{ month: string; text: string; source: string } | null>(null);
  const mayImport = roleCan(role, 'results');

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await apiCall(`/api/customer/shop?workspaceId=${encodeURIComponent(workspaceId)}&month=${month}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your orders.');
    }
  }, [apiCall, month, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);

  const send = useCallback((url: string, body: object = {}) => apiCall(url, { method: 'POST', body: JSON.stringify({ workspaceId, ...body }) }), [apiCall, workspaceId]);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy(false);
    }
  };

  // Reading 10,000 orders takes a moment, so it happens only when the choices about columns change.
  const { rows, map, dayOrder } = file ?? {};
  const reading = useMemo(() => {
    if (!rows || !map) return null;
    const missing = REQUIRED_FIELDS.filter((f) => map[f] < 0);
    const found = map.date < 0 ? 'none' : detectDayOrder(rows.slice(1).map((r) => r[map.date] ?? ''));
    if (missing.length > 0 || (found === null && !dayOrder)) return { missing, askDayOrder: found === null, result: null };
    return { missing, askDayOrder: found === null, result: buildOrders(rows, map, found === 'mdy' || found === 'dmy' ? found : (dayOrder ?? 'mdy')) };
  }, [rows, map, dayOrder]);
  const ready = reading?.result?.orders;
  const tooMany = (ready?.length ?? 0) > MAX_ORDERS;
  const shop = file ? (file.shop || file.newShop).trim() : '';
  const needsUsd = file !== null && file.map.currency < 0;

  useEffect(() => {
    setCheck(null);
    setCheckError('');
    if (!ready?.length || tooMany || !shop) return;
    let active = true;
    // Only what is needed to compare. Buyers and products are sent with the import itself.
    const light = ready.map(({ number, orderedOn, totalUsd, refundedUsd }) => ({ number, orderedOn, totalUsd, refundedUsd }));
    const timer = setTimeout(() => {
      send('/api/customer/shop/check', { shop, orders: light }).then(
        (res) => active && setCheck(res),
        (err) => active && setCheckError(err instanceof Error ? err.message : 'Could not check the orders.'),
      );
    }, 400);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [ready, send, shop, tooMany]);

  const openFile = (f: File | undefined) => {
    if (!f || !data) return;
    void run(async () => {
      if (/\.(xlsx?|numbers|ods)$/i.test(f.name)) throw new Error('This is a spreadsheet. Open it and save it as CSV first.');
      if (f.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`The file is larger than ${MAX_FILE_MB} MB. Export a shorter period.`);
      const parsed = parseCsv(await readText(f));
      if (parsed.length < 2) throw new Error('This file has no orders.');
      setFile({ name: f.name, rows: parsed, map: detectMapping(parsed[0]), dayOrder: null, shop: data.shops[0] ?? '', newShop: data.shops.length > 0 ? '' : 'Online shop', isUsd: false, addBuyers: true, linkEntered: true });
    });
  };
  const startImport = () =>
    run(async () => {
      const importId = `imp-${crypto.randomUUID()}`;
      let total: { ordersAdded: number; ordersKnown: number; buyersAdded: number } | null = null;
      try {
        for (let i = 0; i < ready!.length; i += BATCH) {
          setProgress(Math.round((i / ready!.length) * 100));
          total = await send('/api/customer/shop/imports', { importId, shop, fileName: file!.name, orders: ready!.slice(i, i + BATCH), last: i + BATCH >= ready!.length, addBuyers: file!.addBuyers, linkEntered: file!.linkEntered });
        }
        setMonth(ready!.at(-1)!.orderedOn.slice(0, 7));
        setFile(null);
        notify(`${orders(total!.ordersAdded)} imported${total!.buyersAdded > 0 ? `, ${total!.buyersAdded} new customers` : ''}.`, 'success');
        await load();
      } catch (err) {
        if (total) {
          await load();
          throw new Error(`The import stopped after ${orders(total.ordersAdded)}. Press Import again: nothing is counted twice.`);
        }
        throw err;
      } finally {
        setProgress(null);
      }
    });
  const undo = (i: ImportRow) => {
    if (!window.confirm(`Undo the import of "${i.fileName}"? Its ${orders(i.ordersAdded)} are removed from all reports. Customers who did nothing else are removed too.`)) return;
    void run(async () => {
      const res = await send(`/api/customer/shop/imports/${i.id}/undo`);
      notify(`${orders(res.ordersRemoved)} removed.`, 'success');
      await load();
    });
  };

  const header = (
    <div>
      <h1 className="font-display text-2xl font-bold tracking-tight">Online Shop</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Bring in your orders and see which products and customers grow your shop.</p>
    </div>
  );
  if (!data) {
    return (
      <div className="space-y-5">
        {header}
        {error ? (
          <div role="alert" className={`${cardCls} text-center space-y-3`}>
            <p className="text-sm">{error}</p>
            <button type="button" onClick={() => void load()} className={secondaryBtnCls}><RefreshCw className="h-3.5 w-3.5" /> Try again</button>
          </div>
        ) : (
          <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>Loading your orders…</div>
        )}
      </div>
    );
  }

  const set = (patch: Partial<OpenFile>) => setFile((f) => f && { ...f, ...patch });
  const picker = (label: string, cls: string) => (
    <label className={`${cls} focus-within:ring-2 focus-within:ring-orange-500`}>
      <Upload className="h-3.5 w-3.5" /> {label}
      <input
        type="file"
        accept=".csv,.tsv,.txt,text/csv"
        className="sr-only"
        disabled={busy}
        onChange={(e) => {
          openFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </label>
  );

  if (file && reading) {
    const { result } = reading;
    const totalUsd = ready?.reduce((n, o) => n + o.totalUsd, 0) ?? 0;
    const buyers = new Set(ready?.map((o) => o.buyer?.email).filter(Boolean)).size;
    const skipped = result
      ? [
          [result.skipped.notPaid, 'not paid, only partly paid, or cancelled'],
          [result.skipped.free, 'with a total of 0'],
          [result.skipped.otherCurrency, 'in another currency. This app counts US dollars only'],
        ].filter(([n]) => n)
      : [];
    const nothingNew = check !== null && check.fresh === 0 && check.newRefunds === 0;
    return (
      <div className="space-y-5">
        {header}
        <section aria-label="Columns" className={`${cardCls} space-y-3`}>
          <h2 className="font-display text-base font-semibold break-all">1. Check the columns of {file.name}</h2>
          <p className={mutedCls}>Your file is read on this device. Only the fields below are sent to us. Addresses, phone numbers and all other columns are not.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {(Object.keys(ORDER_FIELDS) as OrderField[]).map((f) => (
              <label key={f} className={`block ${mutedCls}`}>
                {ORDER_FIELDS[f]}{REQUIRED_FIELDS.includes(f) && ' (needed)'}
                <select value={file.map[f]} disabled={busy} onChange={(e) => set({ map: { ...file.map, [f]: Number(e.target.value) } })} className={`${inputCls} mt-1`}>
                  <option value={-1}>Not in this file</option>
                  {file.rows[0].map((h, i) => <option key={i} value={i}>{h.trim() || `Column ${i + 1}`}</option>)}
                </select>
                <span className="mt-1 block truncate">{file.map[f] >= 0 && `Example: ${file.rows.slice(1, 50).map((r) => r[file.map[f]]?.trim()).find(Boolean) ?? 'empty'}`}</span>
              </label>
            ))}
          </div>
          {reading.missing.length > 0 && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">Choose a column for: {reading.missing.map((f) => ORDER_FIELDS[f].toLowerCase()).join(', ')}.</p>}
          {reading.askDayOrder && (
            <label className="block text-sm">
              Your dates can be read in two ways. What does the date &quot;{file.rows.slice(1).map((r) => r[file.map.date]?.trim()).find(Boolean)}&quot; start with?
              <select value={file.dayOrder ?? ''} disabled={busy} onChange={(e) => set({ dayOrder: (e.target.value || null) as DayOrder | null })} className={`${inputCls} mt-1 !w-auto block`}>
                <option value="">Choose</option>
                <option value="mdy">The month</option>
                <option value="dmy">The day</option>
              </select>
            </label>
          )}
        </section>

        {result && (
          <section aria-label="Import" className={`${cardCls} space-y-4`}>
            <h2 className="font-display text-base font-semibold">2. Import</h2>
            {result.orders.length === 0 ? (
              <p className="text-sm">No order can be imported from this file.</p>
            ) : (
              <p className="text-sm">
                <strong>{orders(result.orders.length)}</strong> from {result.orders[0].orderedOn} to {result.orders.at(-1)!.orderedOn}, {format(Math.round(totalUsd * 100) / 100, 'usd')} in total, {buyers.toLocaleString('en-US')} {buyers === 1 ? 'buyer' : 'buyers'}.
              </p>
            )}
            {(skipped.length > 0 || result.problemCount > 0) && (
              <div className="text-sm space-y-1">
                <p className="font-medium">Left out:</p>
                <ul className="list-disc pl-5 space-y-0.5">
                  {skipped.map(([n, why]) => <li key={why}>{orders(Number(n))} {why}</li>)}
                  {result.problems.map((p) => <li key={p.line} className="break-words">Row {p.line}: {p.text}</li>)}
                  {result.problemCount > result.problems.length && <li>and {result.problemCount - result.problems.length} more rows that could not be read</li>}
                </ul>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
              {data.shops.length > 0 && (
                <label className={`block ${mutedCls}`}>Which shop
                  <select value={file.shop} disabled={busy} onChange={(e) => set({ shop: e.target.value })} className={`${inputCls} mt-1`}>
                    {data.shops.map((s) => <option key={s} value={s}>{s}</option>)}
                    <option value="">Another shop</option>
                  </select>
                </label>
              )}
              {!file.shop && (
                <label className={`block ${mutedCls}`}>Name of the shop
                  <input maxLength={40} value={file.newShop} disabled={busy} onChange={(e) => set({ newShop: e.target.value })} className={`${inputCls} mt-1`} />
                </label>
              )}
            </div>
            <div className="space-y-2 text-sm">
              {needsUsd && (
                <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={file.isUsd} disabled={busy} onChange={(e) => set({ isUsd: e.target.checked })} /> The file does not name a currency. All amounts are in US dollars.</label>
              )}
              {buyers > 0 && (
                <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={file.addBuyers} disabled={busy} onChange={(e) => set({ addBuyers: e.target.checked })} /> <span>Add buyers to my customers. Needed for Loyalty, Reviews and emails by product. They do not get marketing emails until they agree to them.</span></label>
              )}
              {(check?.alreadyEntered ?? 0) > 0 && (
                <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={file.linkEntered} disabled={busy} onChange={(e) => set({ linkEntered: e.target.checked })} /> <span>{orders(check!.alreadyEntered)} {check!.alreadyEntered === 1 ? 'has' : 'have'} the same day and amount as a sale you entered by hand. Count {check!.alreadyEntered === 1 ? 'it' : 'them'} once.</span></label>
              )}
            </div>
            {check && check.known > 0 && (
              <p className="text-sm">
                {orders(check.known)} {check.known === 1 ? 'is' : 'are'} already here and will not be counted again.{check.newRefunds > 0 && ` ${check.newRefunds} of them ${check.newRefunds === 1 ? 'has' : 'have'} a new refund, which will be added.`}{check.changedTotals > 0 && ` ${check.changedTotals} now ${check.changedTotals === 1 ? 'has' : 'have'} a different total. The first one is kept.`}
              </p>
            )}
            {tooMany && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">One file can hold up to {MAX_ORDERS.toLocaleString('en-US')} orders. Export a shorter period and import the parts one by one.</p>}
            {checkError && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{checkError}</p>}
            {ready!.length > 0 && !tooMany && shop && !check && !checkError && <p role="status" className={mutedCls}>Comparing with your records…</p>}
            <p className={mutedCls}>Each order counts with its total, as your shop wrote it. This can include tax and shipping. Refunds count on the day of the order, because order files have no refund date.</p>
            {progress !== null && <progress aria-label="Import progress" value={progress} max={100} className="w-full" />}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy || !check || nothingNew || (needsUsd && !file.isUsd)} onClick={() => void startImport()} className={primaryBtnCls}>{progress !== null ? `Importing… ${progress}%` : nothingNew ? 'Nothing new to import' : `Import ${orders(check?.fresh ?? result.orders.length)}`}</button>
              <button type="button" disabled={busy} onClick={() => setFile(null)} className={secondaryBtnCls}>Cancel</button>
            </div>
          </section>
        )}
        {!result && <button type="button" onClick={() => setFile(null)} className={secondaryBtnCls}>Cancel</button>}
      </div>
    );
  }

  const { month: m, previous: p } = data;
  const before = (v: number | null, unit: 'usd' | 'count') => `${format(v, unit)} the month before`;
  const facts: Array<[string, string, string]> = [
    ['Orders', format(m.orders, 'count'), before(p.orders, 'count')],
    ['Sales after refunds', format(m.revenueUsd, 'usd'), before(p.revenueUsd, 'usd')],
    ['Average order', format(m.averageOrderUsd, 'usd'), before(p.averageOrderUsd, 'usd')],
    ['Orders from returning buyers', m.orders ? String(m.returningOrders) : '—', m.ordersWithoutBuyer > 0 ? `${m.ordersWithoutBuyer} without a known buyer` : ''],
  ];
  return (
    <div className="space-y-5">
      {header}
      {data.totalOrders === 0 ? (
        <section aria-label="Start" className={`${cardCls} space-y-3 text-sm`}>
          <h2 className="font-display text-base font-semibold">No orders yet</h2>
          <p>Export your orders from your shop as a CSV file, and choose that file here. In Shopify: Orders, then Export. Other shops have a similar button.</p>
          {mayImport ? (
            <div className="flex flex-wrap gap-2">
              {picker('Choose order file', primaryBtnCls)}
              <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(EXAMPLE)}`} download="example-orders.csv" className={secondaryBtnCls}>Download an example file</a>
            </div>
          ) : (
            <p className="text-slate-500">Your role does not allow importing. Ask the workspace owner.</p>
          )}
          <p className={mutedCls}>A direct connection to Shopify or other shops is not available yet.</p>
        </section>
      ) : (
        <>
          <section aria-label="Results" className={`${cardCls} space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" aria-label="Month before" disabled={month <= data.firstOn!.slice(0, 7)} onClick={() => setMonth(shiftPeriod(month, -1))} className={secondaryBtnCls}>←</button>
                <h2 className="font-display text-base font-semibold tabular-nums">{data.period}</h2>
                <button type="button" aria-label="Next month" disabled={month >= thisMonth()} onClick={() => setMonth(shiftPeriod(month, 1))} className={secondaryBtnCls}>→</button>
              </div>
              {mayImport && picker('Import orders', primaryBtnCls)}
            </div>
            <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
              {facts.map(([label, value, note]) => (
                <div key={label}>
                  <dt className={mutedCls}>{label}</dt>
                  <dd className="font-mono text-lg tabular-nums">{value}</dd>
                  <dd className={mutedCls}>{note}</dd>
                </div>
              ))}
            </dl>
            <p className={mutedCls}>{data.isClosed ? 'Historical' : 'Actual'} numbers from your {orders(data.totalOrders)} between {data.firstOn} and {data.lastOn}. {data.lastOn!.slice(0, 7) <= data.period && 'Later orders are missing until you import them.'}</p>
            {mayImport && m.orders > 0 && (
              <button type="button" disabled={busy} onClick={() => void run(async () => setExplained({ month, ...(await send('/api/customer/shop/explain', { month })) }))} className={secondaryBtnCls}><Sparkles className="h-3.5 w-3.5" /> Explain this month (2 AI credits)</button>
            )}
            {explained?.month === data.period && (
              <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-1">
                <p className="whitespace-pre-line text-sm">{explained.text}</p>
                <p className={mutedCls}>{explained.source === 'ai' ? 'Written by AI from the numbers above.' : 'Built from your records. AI text is not available right now.'}</p>
              </div>
            )}
          </section>
          <SuggestionList workspaceId={workspaceId} suggestions={data.suggestions} canDecide={mayImport} apiCall={apiCall} notify={notify} onChanged={load} onOpenSection={onOpenSection} />

          <section aria-label="Products" className={`${cardCls} space-y-3`}>
            <h2 className="font-display text-base font-semibold">Products in {data.period}</h2>
            {m.products.length === 0 ? (
              <p className="text-sm text-slate-500">{m.orders === 0 ? 'No orders in this month.' : 'The imported orders of this month have no products.'}</p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className={`text-left ${mutedCls}`}>
                      <tr><th className="py-2 pr-4 font-medium">Product</th><th className="py-2 pr-4 font-medium text-right">Sold</th><th className="py-2 pr-4 font-medium text-right whitespace-nowrap">Month before</th><th className="py-2 font-medium text-right">Sales</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {m.products.map((x) => (
                        <tr key={x.product}>
                          <td className="py-2 pr-4 min-w-[8rem] break-words">{x.product}</td>
                          <td className="py-2 pr-4 text-right font-mono tabular-nums">{format(x.units, 'count')}</td>
                          <td className="py-2 pr-4 text-right font-mono tabular-nums">{format(x.previousUnits, 'count')}</td>
                          <td className="py-2 text-right font-mono tabular-nums">{format(x.salesUsd, 'usd')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className={mutedCls}>Sales here are price times quantity, before discounts on the whole order and refunds.{m.productCount > m.products.length && ` Showing ${m.products.length} of ${m.productCount} products.`}</p>
              </>
            )}
          </section>

          {data.pairs.length > 0 && (
            <section aria-label="Bought together" className={`${cardCls} space-y-3`}>
              <h2 className="font-display text-base font-semibold">Often bought together</h2>
              <ul className="space-y-2 text-sm">
                {data.pairs.map((x) => (
                  <li key={`${x.a}+${x.b}`} className="break-words"><strong>{x.a}</strong> and <strong>{x.b}</strong>: {x.together} of {x.withA} orders with &quot;{x.a}&quot; had both</li>
                ))}
              </ul>
              <p className={mutedCls}>From the 12 months up to your newest order.</p>
            </section>
          )}
        </>
      )}

      {data.imports.length > 0 && (
        <section aria-label="Imports" className={`${cardCls} space-y-3`}>
          <h2 className="font-display text-base font-semibold">Imports</h2>
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {data.imports.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium break-all">{i.fileName || 'Order file'}</p>
                  <p className={mutedCls}>
                    {i.shop} · {i.createdAt.slice(0, 10)} · {i.undoneAt ? 'Undone' : `${orders(i.ordersAdded)} added${i.buyersAdded > 0 ? `, ${i.buyersAdded} new customers` : ''}${i.refundsAdded > 0 ? `, ${i.refundsAdded} with refunds` : ''}${i.salesLinked > 0 ? `, ${i.salesLinked} matched to sales you entered` : ''}${i.ordersKnown > 0 ? `, ${i.ordersKnown} already here` : ''}`}
                  </p>
                </div>
                {mayImport && !i.undoneAt && <button type="button" disabled={busy} aria-label={`Undo import of ${i.fileName}`} onClick={() => undo(i)} className={secondaryBtnCls}><Undo2 className="h-3.5 w-3.5" /> Undo</button>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
