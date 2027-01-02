/** Old and new prices of the own website: where else they stand, and putting the new one there. Pure rules. */
import { findMoney, type PriceChange } from './competitors.ts';

interface Pair {
  from: string;
  to: string;
  line: string;
}
const NUMBER = /\d[\d.,\s]*\d|\d/;
const numberIn = (money: string) => money.match(NUMBER)?.[0] ?? '';
/** "1,200.00" and "1 200" are the same price. */
function amount(money: string): number {
  const n = numberIn(money).replace(/\s/g, '');
  const cents = n.match(/[.,](\d{1,2})$/);
  const whole = (cents ? n.slice(0, -cents[0].length) : n).replace(/[.,]/g, '');
  return Number(cents ? `${whole}.${cents[1]}` : whole);
}
/** A line can show several prices. Only those that changed count. */
function pairsOf(c: PriceChange): Pair[] {
  const [from, to] = [c.from.split(', '), c.to.split(', ')];
  return from.length !== to.length ? [] : from.flatMap((f, i) => (amount(f) !== amount(to[i]) ? [{ from: f, to: to[i], line: c.text }] : []));
}
const SMALL = new Set(['from', 'only', 'with', 'price', 'prices', 'pour', 'avec', 'prix', 'dirhams', 'euros', 'dollars']);
const wordsOf = (s: string) => new Set((s.toLocaleLowerCase().normalize('NFKC').match(/\p{L}{4,}/gu) ?? []).filter((w) => !SMALL.has(w)));
/** The same number may belong to something else, so the text also has to name what the price is for. */
function sameThing(text: string, line: string): boolean {
  const known = wordsOf(line);
  return [...wordsOf(text)].some((w) => known.has(w) || known.has(w.replace(/s$/, '')) || known.has(`${w}s`));
}

/** The prices in this text that the website no longer shows. */
export function oldPricesIn(text: string, changes: PriceChange[]): string[] {
  const money = findMoney(text);
  return [...new Set(changes.flatMap(pairsOf).filter((p) => sameThing(text, p.line)).flatMap((p) => money.filter((m) => amount(m) === amount(p.from))))];
}

/** Puts the new price into a text, only where it is beyond doubt: one place, one change, and the same thing. */
export function withNewPrices(text: string, changes: PriceChange[]): string {
  const pairs = changes.flatMap(pairsOf);
  let out = text;
  for (const p of pairs) {
    const places = findMoney(out).filter((m) => amount(m) === amount(p.from));
    const rivals = pairs.filter((x) => amount(x.from) === amount(p.from) && amount(x.to) !== amount(p.to));
    if (places.length !== 1 || rivals.length > 0 || !sameThing(out, p.line)) continue;
    out = out.replace(places[0], () => places[0].replace(numberIn(places[0]), () => numberIn(p.to)));
  }
  return out;
}

/** A page that suddenly has almost no text is probably being repaired. Its prices stay known for now. */
export const looksBroken = (before: { lines: string[] }, after: { lines: string[] }) => before.lines.length >= 8 && after.lines.length * 4 < before.lines.length;
