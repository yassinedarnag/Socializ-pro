import { createElement, Fragment, type ReactNode } from 'react';

/*
 * The language of the buttons and menus on the customer's side. What AI writes has its own setting in the
 * Brand Kit. The lookups t, tx and v are put into the screens by scripts/translate.ts while the app is built.
 */
export const LANGUAGES = [
  { id: 'en', label: 'English' },
  { id: 'fr', label: 'Français' },
  { id: 'ar', label: 'العربية' },
] as const;
export type Language = (typeof LANGUAGES)[number]['id'];

const KEY = 'mv_language';
const isLanguage = (value: unknown): value is Language => LANGUAGES.some((l) => l.id === value);

/** The choice of this person, otherwise the language of the browser. */
export function pickLanguage(saved: string | null, browser: readonly string[]): Language {
  if (isLanguage(saved)) return saved;
  return browser.map((l) => l.slice(0, 2).toLowerCase()).find(isLanguage) ?? 'en';
}

let current: Language = 'en';
let texts: Record<string, string> = {};
export const language = () => current;
/** For names of days and months. Numbers stay as they are, so that amounts look the same everywhere. */
export const dateLocale = (browserDecides = false) => (current === 'fr' ? 'fr-FR' : current === 'ar' ? 'ar-MA' : browserDecides ? undefined : 'en-US');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const exact = (text: string) => (Object.hasOwn(texts, text) ? texts[text] : undefined);

/** Small words and counts inside a sentence: "post", "3 days", "May 2027". Names start with a capital and stay. */
function word(value: unknown): unknown {
  if (typeof value !== 'string' || current === 'en') return value;
  if (/^[a-z]/.test(value)) return exact(value) ?? value;
  const month = /^([A-Z][a-z]+) (\d{4})$/.exec(value);
  if (month && MONTHS.includes(month[1]!)) return new Date(Date.UTC(Number(month[2]), MONTHS.indexOf(month[1]!), 1)).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const count = /^(\d[\d.,]*) ([a-z].*)$/.exec(value);
  // Arabic has its own form for three to ten.
  const n = count ? Number(count[1]!.replace(/,/g, '')) % 100 : 0;
  const noun = count && ((n >= 3 && n <= 10 ? exact(`${count[2]}#few`) : undefined) ?? exact(count[2]!));
  return noun ? `${count[1]} ${noun}` : value;
}

const outer = (text: string) => [/^\s*/.exec(text)![0], /\s*$/.exec(text)![0]] as const;
function find(text: string): string {
  const [before, after] = outer(text);
  const found = exact(text.trim());
  return found === undefined ? text : before + found + after;
}

/** One text, with {0}, {1}… filled in. */
export function t(text: string, values: readonly unknown[] = []): string {
  return find(text).replace(/\{(\d+)\}/g, (all, i: string) => (Number(i) < values.length ? String(word(values[Number(i)])) : all));
}

/** The same between tags, where a value can be an icon or a link. React shows nothing for true, false and null. */
export function tx(text: string, values: readonly ReactNode[]): ReactNode {
  if (values.length === 0) return find(text);
  const parts = find(text).split(/\{(\d+)\}/).map((part, i) => (i % 2 === 0 ? part : (word(values[Number(part)]) as ReactNode)));
  return createElement(Fragment, null, ...parts);
}

/** Sentences that the server wrote with names and numbers in them. Short ones are left out: they could be a customer's own words. */
let patterns: { shape: RegExp; text: string }[] | null = null;
function sentence(text: string): string | undefined {
  patterns ??= Object.keys(texts)
    .filter((key) => /\{0\}/.test(key) && (key.replace(/\{\d+\}/g, '').match(/[A-Za-z]/g)?.length ?? 0) >= 8)
    .sort((a, b) => b.replace(/\{\d+\}/g, '').length - a.replace(/\{\d+\}/g, '').length)
    .map((key) => ({ shape: new RegExp(`^${key.split(/\{\d+\}/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.*?)')}$`, 's'), text: key }));
  for (const { shape, text: key } of patterns) {
    const match = shape.exec(text);
    if (match) return t(key, match.slice(1).map((part) => exact(part) ?? part));
  }
  return undefined;
}

const seen = new Map<string, string>();

/** A value from the server or a list of labels. Anything that is not one of our own texts comes back as it is. */
export function v<T>(value: T): T {
  if (current === 'en' || typeof value !== 'string' || value === '') return value;
  let found = seen.get(value);
  if (found === undefined) {
    found = exact(value) ?? (word(value) as string);
    // Our own sentences are short. A long text is a post or a message.
    if (found === value && value.length <= 400) found = sentence(value) ?? value;
    if (seen.size > 2000) seen.clear();
    seen.set(value, found);
  }
  return found as T;
}

/** Called once, before the screens are loaded: lists of labels are made when their file is loaded. */
export async function loadLanguage(): Promise<void> {
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(KEY);
  } catch {
    // Storage is blocked: the language of the browser counts.
  }
  const wanted = pickLanguage(saved, navigator.languages ?? [navigator.language]);
  if (wanted === 'en') return;
  try {
    use(wanted, (await (wanted === 'fr' ? import('./fr.ts') : import('./ar.ts'))).default);
  } catch (err) {
    console.error('The language could not be loaded', err);
    return;
  }
  document.documentElement.lang = wanted;
  document.documentElement.dir = wanted === 'ar' ? 'rtl' : 'ltr';
  if (wanted === 'ar') {
    const font = document.createElement('link');
    font.rel = 'stylesheet';
    font.href = 'https://fonts.googleapis.com/css2?family=Noto+Sans+Arabic:wght@400;500;600;700&display=swap';
    document.head.append(font);
  }
  translateProblems();
}

export function use(next: Language, table: Record<string, string>): void {
  current = next;
  texts = table;
  patterns = null;
  seen.clear();
}

/** Messages of our server about something that did not work, for every screen at once. */
function translateProblems(): void {
  const original = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const res = await original(...args);
    if (res.ok || !res.headers.get('content-type')?.includes('application/json') || new URL(res.url).origin !== window.location.origin) return res;
    const body = await res.clone().json().catch(() => null);
    if (typeof body?.error !== 'string') return res;
    const translated = v(body.error as string);
    if (translated === body.error) return res;
    return new Response(JSON.stringify({ ...body, error: translated }), { status: res.status, statusText: res.statusText, headers: { 'Content-Type': 'application/json' } });
  };
}

export function chooseLanguage(next: Language): void {
  try {
    window.localStorage.setItem(KEY, next);
  } catch {
    return;
  }
  window.location.reload();
}
