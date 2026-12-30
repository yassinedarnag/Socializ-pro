/** Reads order files from online shops. Runs in the browser, so columns we do not need never leave the computer. */
import { isValidPastDate } from './businessIntelligence.ts';

export interface OrderItem {
  product: string;
  quantity: number;
  /** Price for one, before order discounts. Null when the file has no price. */
  priceUsd: number | null;
}
export interface ShopOrder {
  number: string;
  orderedOn: string;
  totalUsd: number;
  refundedUsd: number;
  buyer: { name: string; email: string } | null;
  items: OrderItem[];
}

export const MAX_ORDERS = 10_000;
export const MAX_ITEMS = 100;
export const ORDER_FIELDS = {
  number: 'Order number',
  date: 'Order date',
  total: 'Order total',
  email: 'Buyer email',
  name: 'Buyer name',
  currency: 'Currency',
  status: 'Payment status',
  refunded: 'Refunded amount',
  cancelled: 'Cancelled on',
  product: 'Product',
  quantity: 'Quantity',
  price: 'Product price',
} as const;
export type OrderField = keyof typeof ORDER_FIELDS;
export const REQUIRED_FIELDS: OrderField[] = ['number', 'date', 'total'];
/** Which column holds which field. -1 means the file does not have it. */
export type Mapping = Record<OrderField, number>;

// Common headings, best first. Shopify calls the order number "Name".
const HEADINGS: Record<OrderField, string[]> = {
  number: ['order number', 'order no', 'order no.', 'order #', 'order id', 'order_number', 'order_id', 'order', 'number'],
  date: ['created at', 'order date', 'date created', 'order_date', 'sale date', 'date paid', 'paid at', 'date'],
  total: ['total', 'order total', 'order total amount', 'order_total', 'total amount', 'grand total', 'amount'],
  email: ['email', 'billing email', 'billing email address', 'email (billing)', 'customer email', 'buyer email', 'billing_email', 'email address'],
  name: ['billing name', 'customer name', 'buyer name', 'full name', 'customer', 'buyer', 'shipping name', 'first name (billing)', 'billing first name'],
  currency: ['currency', 'order currency', 'currency code'],
  status: ['financial status', 'payment status', 'order status', 'status'],
  refunded: ['refunded amount', 'order refund amount', 'refund amount', 'refunded', 'refund'],
  cancelled: ['cancelled at', 'canceled at', 'cancelled on'],
  product: ['lineitem name', 'product name', 'item name', 'product', 'item', 'product title'],
  quantity: ['lineitem quantity', 'quantity', 'qty', 'item quantity'],
  price: ['lineitem price', 'item cost', 'item price', 'unit price', 'product price', 'price'],
};

export function detectMapping(header: string[]): Mapping {
  const names = header.map((h) => h.trim().toLowerCase());
  const find = (field: OrderField) => HEADINGS[field].map((h) => names.indexOf(h)).find((i) => i >= 0) ?? -1;
  const mapping = Object.fromEntries((Object.keys(ORDER_FIELDS) as OrderField[]).map((f) => [f, find(f)])) as Mapping;
  if (names.includes('financial status') && names.includes('name')) mapping.number = names.indexOf('name');
  return mapping;
}

/** Comma, semicolon or tab; quoted fields may hold separators, quotes and line breaks. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const firstLine = text.slice(0, text.search(/\r|\n|$/)).replace(/"[^"]*"/g, '');
  const separator = [',', ';', '\t'].map((s) => ({ s, n: firstLine.split(s).length })).sort((a, b) => b.n - a.n)[0].s;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const endRow = () => {
    row.push(field);
    if (row.some((f) => f.trim())) rows.push(row);
    row = [];
    field = '';
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && !field) quoted = true;
    else if (ch === separator) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else field += ch;
  }
  endRow();
  return rows;
}

/** "1,234.50", "1.234,50", "$12" and "12,5" are all common. Null when it is not an amount. */
export function parseAmount(raw: string): number | null {
  let s = raw.replace(/US\$|USD|[$\s'\u00A0\u202F]/gi, '');
  const dot = s.lastIndexOf('.');
  const comma = s.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) s = dot > comma ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  else if (comma >= 0) s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  return Math.round(Number(s) * 100) / 100;
}

export type DayOrder = 'mdy' | 'dmy';
const SLASH_DATE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?!\d)/;

/** Which comes first in dates like 03/04/2026. Null when the file does not settle it. */
export function detectDayOrder(values: string[]): DayOrder | 'none' | null {
  const parts = values.map((v) => SLASH_DATE.exec(v.trim())).filter((m) => m !== null);
  if (parts.length === 0) return 'none';
  if (parts.some((m) => Number(m[1]) > 12)) return 'dmy';
  return parts.some((m) => Number(m[2]) > 12) ? 'mdy' : null;
}

/** The day as written in the file, which is the shop's own day. */
export function parseDay(raw: string, order: DayOrder): string | null {
  const v = raw.trim();
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(v);
  const m = iso ? [iso[1], iso[2], iso[3]] : null;
  const s = m ? null : SLASH_DATE.exec(v);
  const [y, mo, d] = m ?? (s ? (order === 'dmy' ? [s[3], s[2], s[1]] : [s[3], s[1], s[2]]) : []);
  return y ? `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}` : null;
}

/** Not paid, or paid only in part: this is not a finished sale. */
const NOT_PAID = /^(pending|unpaid|authorized|expired|voided|failed|cancell?ed|on[ -]hold|draft|checkout[ -]draft|pending payment|partially[ _]paid|trash)$/i;
export const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

export interface OrderFile {
  orders: ShopOrder[];
  skipped: { notPaid: number; free: number; otherCurrency: number };
  /** Orders that could not be read. At most 20 are described. */
  problems: Array<{ line: number; text: string }>;
  problemCount: number;
}

export function buildOrders(rows: string[][], map: Mapping, dayOrder: DayOrder, now = new Date()): OrderFile {
  const out: OrderFile = { orders: [], skipped: { notPaid: 0, free: 0, otherCurrency: 0 }, problems: [], problemCount: 0 };
  const cell = (row: string[], f: OrderField) => (map[f] >= 0 ? (row[map[f]] ?? '').trim() : '');
  // An order with several products takes several rows. Only the first has to hold the order's own details.
  const groups = new Map<string, Array<{ row: string[]; line: number }>>();
  let last = '';
  rows.slice(1).forEach((row, i) => {
    last = cell(row, 'number') || (cell(row, 'product') ? last : '');
    if (!last) return void fail(i + 2, 'No order number.');
    if (!groups.has(last)) groups.set(last, []);
    groups.get(last)!.push({ row, line: i + 2 });
  });
  function fail(line: number, text: string) {
    out.problemCount += 1;
    if (out.problems.length < 20) out.problems.push({ line, text });
  }

  for (const [number, lines] of groups) {
    const { line } = lines[0];
    const value = (f: OrderField) => lines.map((l) => cell(l.row, f)).find(Boolean) ?? '';
    const currency = value('currency');
    if (currency && !/^(usd|us\$|\$)$/i.test(currency)) {
      out.skipped.otherCurrency += 1;
      continue;
    }
    const total = parseAmount(value('total'));
    const orderedOn = parseDay(value('date'), dayOrder);
    if (number.length > 60) fail(line, 'The order number is too long.');
    else if (!orderedOn || !isValidPastDate(orderedOn, now)) fail(line, `Order ${number}: the date "${value('date').slice(0, 40)}" is not valid.`);
    else if (total === null || total < 0 || total > 50_000_000) fail(line, `Order ${number}: the total "${value('total').slice(0, 40)}" is not valid.`);
    else {
      const status = value('status');
      const refundCell = Math.abs(parseAmount(value('refunded')) ?? 0);
      const refundedUsd = Math.min(total, refundCell || (/^refunded$/i.test(status) ? total : 0));
      if (NOT_PAID.test(status) || (value('cancelled') && refundedUsd === 0)) out.skipped.notPaid += 1;
      else if (total === 0) out.skipped.free += 1;
      else {
        const email = value('email').toLowerCase();
        out.orders.push({
          number,
          orderedOn,
          totalUsd: total,
          refundedUsd,
          buyer: EMAIL_RE.test(email) && email.length <= 160 ? { email, name: value('name').replace(/\s+/g, ' ').slice(0, 100) } : null,
          items: lines
            .filter((l) => cell(l.row, 'product'))
            .slice(0, MAX_ITEMS)
            .map(({ row }) => ({ product: cell(row, 'product').replace(/\s+/g, ' ').slice(0, 200), quantity: parseAmount(cell(row, 'quantity')) || 1, priceUsd: parseAmount(cell(row, 'price')) }))
            .filter((i) => i.quantity > 0 && (i.priceUsd ?? 0) >= 0),
        });
      }
    }
  }
  // Oldest first, so the first order of each buyer is known when they are added.
  out.orders.sort((a, b) => a.orderedOn.localeCompare(b.orderedOn));
  return out;
}

const badRequest = (message: string) => Object.assign(new Error(message), { statusCode: 400 });

/** The server trusts nothing the browser prepared. */
export function parseOrders(raw: unknown, max: number, now = new Date()): ShopOrder[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > max) throw badRequest(`Send between 1 and ${max} orders at a time.`);
  const seen = new Set<string>();
  const amount = (v: unknown, min: number) => (typeof v === 'number' && v >= min && v <= 50_000_000 ? Math.round(v * 100) / 100 : null);
  return raw.map((x) => {
    const r = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const number = String(r.number ?? '').trim();
    const bad = (what: string) => badRequest(`Order ${number.slice(0, 60) || '?'}: ${what}`);
    if (!number || number.length > 60 || seen.has(number)) throw bad('the order number is missing, too long or repeated.');
    seen.add(number);
    const orderedOn = String(r.orderedOn ?? '');
    if (!isValidPastDate(orderedOn, now)) throw bad('the date is not valid.');
    const totalUsd = amount(r.totalUsd, 0.01);
    const refundedUsd = amount(r.refundedUsd ?? 0, 0);
    if (totalUsd === null || refundedUsd === null || refundedUsd > totalUsd) throw bad('the amount is not valid.');
    const b = (r.buyer && typeof r.buyer === 'object' ? r.buyer : null) as Record<string, unknown> | null;
    const email = String(b?.email ?? '').trim().toLowerCase();
    if (b && (!EMAIL_RE.test(email) || email.length > 160)) throw bad('the email is not valid.');
    const items = Array.isArray(r.items) ? r.items : [];
    if (items.length > MAX_ITEMS) throw bad('too many products.');
    return {
      number,
      orderedOn,
      totalUsd,
      refundedUsd,
      buyer: b ? { email, name: String(b.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 100) } : null,
      items: items.map((i) => {
        const o = (i && typeof i === 'object' ? i : {}) as Record<string, unknown>;
        const product = String(o.product ?? '').replace(/\s+/g, ' ').trim();
        const priceUsd = o.priceUsd === null || o.priceUsd === undefined ? null : amount(o.priceUsd, 0);
        if (!product || product.length > 200 || typeof o.quantity !== 'number' || !(o.quantity > 0 && o.quantity <= 1_000_000) || (priceUsd === null && o.priceUsd != null)) throw bad('a product is not valid.');
        return { product, quantity: o.quantity, priceUsd };
      }),
    };
  });
}
