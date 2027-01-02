/**
 * Checks a text before a person looks at it. Fixed rules find what must not go out; AI gives its opinion
 * on tone, first line and clarity. The score is that opinion, never a forecast of results.
 */
import { findAvoided } from './brandVoice.ts';
import { buildPostText, checkPost, foldText } from './postPreview.ts';

export interface QualityIssue {
  /** stop: must be solved first. hint: worth a look. */
  level: 'stop' | 'hint';
  text: string;
}
export interface QualityParts {
  tone: number;
  hook: number;
  clarity: number;
}
export interface PostQuality {
  /** Null without AI: a score is never made up. */
  score: number | null;
  parts: QualityParts | null;
  verdict: 'ready' | 'improve' | 'stop' | 'unrated';
  issues: QualityIssue[];
  /** What AI would change, in its own words. */
  advice: string[];
  /** AI wrote the text again after its first check. */
  improved: boolean;
  /** The text this belongs to. After a change the check is out of date. */
  key: string;
  on: string;
}
export interface Draft {
  platform: string;
  caption: string;
  hashtags: string;
}
export interface Standards {
  avoid: readonly string[];
  emojis: 'none' | 'few' | 'many';
  requiredText: string;
  /** Everything the brand told us, and the source of the text. Numbers and claims in here are known. */
  facts: string;
  passMark: number;
}

/** A short mark of the exact text (FNV-1a), the same in the browser and on the server. */
export function draftKey(d: Draft): string {
  let h = 0x811c9dc5;
  for (const ch of `${d.platform}\n${d.caption}\n${d.hashtags}`) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193) >>> 0;
  return h.toString(36);
}

/** Promises that the law in many countries asks a business to prove. */
const CLAIMS = [
  /\b(100 ?% (?:safe|effective|guaranteed|natural)|guaranteed results?|results? guaranteed|risk[- ]free|no side effects|miracle|cures?|clinically proven|scientifically proven|number one|no\. ?1|#1|best in the world|get rich)\b/giu,
  /\b(résultats? garantis?|garanti à 100 ?%|100 ?% (?:efficace|naturel|garanti|sûr)|sans risque|sans effets? secondaires?|miracle|guérit|cliniquement prouvé|scientifiquement prouvé|numéro un|n° ?1|meilleur du monde)\b/giu,
  /(نتائج مضمونة|نتيجة مضمونة|مضمون 100|بدون مخاطر|بدون أعراض جانبية|معجزة|يعالج|يشفي|مثبت علمي[اًا]*|رقم واحد|الأفضل في العالم)/gu,
];
const EMOJI = /\p{Extended_Pictographic}/u;
const digits = (s: string) => s.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15));
const NUMBER = /\d[\d.,]*\d|\d/g;
const numberOf = (s: string) => s.replace(/,(?=\d{3}\b)/g, '').replace(',', '.');

/** Numbers that nobody told us. Small ones such as "3 tips" are ordinary words, unless money or % stands next to them. */
export function unknownNumbers(text: string, facts: string): string[] {
  const known = new Set((digits(facts).match(NUMBER) ?? []).map(numberOf));
  const plain = digits(text).replace(/https?:\/\/\S+/g, ' ').replace(/#[\p{L}\p{N}_]+/gu, ' ');
  const found = [...plain.matchAll(/([$€£]\s?)?(\d[\d.,]*\d|\d)(\s?(?:%|[$€£]|usd|eur|mad|dh|dhs|درهم))?/giu)];
  // Letters with digits in them are words, as in Darija written with Latin letters ("7it", "l3ers").
  return [...new Set(found.filter((m) => !/[\p{L}]$/u.test(plain.slice(0, m.index)) && (m[3] || !/^\p{L}/u.test(plain.slice(m.index + m[0].length)))).filter((m) => !known.has(numberOf(m[2])) && (m[1] || m[3] || Number(numberOf(m[2])) > 10)).map((m) => m[2]))];
}

export function checkRules(d: Draft, s: Omit<Standards, 'passMark'>): QualityIssue[] {
  const text = buildPostText(d);
  const out: QualityIssue[] = [];
  const stop = (t: string) => out.push({ level: 'stop', text: t });
  const hint = (t: string) => out.push({ level: 'hint', text: t });
  for (const c of checkPost(d.platform, { ...d, imageId: null })) if (c.level === 'problem') stop(c.text);
  const avoided = findAvoided(text, s.avoid);
  if (avoided.length > 0) stop(`Your Brand Kit says to avoid: ${avoided.join(', ')}`);
  if (s.requiredText && findAvoided(text, [s.requiredText]).length === 0) stop(`This text has to be in every post: ${s.requiredText}`);
  const facts = s.facts.toLocaleLowerCase();
  const claims = [...new Set(CLAIMS.flatMap((re) => [...text.matchAll(re)].map((m) => m[0])))].filter((c) => !facts.includes(c.toLocaleLowerCase()));
  if (claims.length > 0) stop(`A promise you may have to prove: ${claims.join(', ')}`);
  const numbers = unknownNumbers(text, s.facts);
  if (numbers.length > 0) stop(`Numbers that are not in your Brand Kit or the source: ${numbers.join(', ')}`);
  if (s.emojis === 'none' && EMOJI.test(text)) hint('Your Brand Kit says: no emojis.');
  const shown = foldText(d.platform, text);
  const first = text.split('\n').find((l) => l.trim()) ?? '';
  if (shown !== null && first.length > shown.length) hint('The first line is longer than what people see at once.');
  return out;
}

/** Puts the rules and the opinion of AI together. `marks` is null when AI gave none. */
export function rate(d: Draft, s: Standards, marks: { parts: QualityParts; advice: string[]; broken: string[] } | null, improved = false, now = new Date()): PostQuality {
  const issues = [...checkRules(d, s), ...(marks?.broken ?? []).map((b): QualityIssue => ({ level: 'stop', text: `Against one of your rules: ${b}` }))];
  const stops = issues.some((i) => i.level === 'stop');
  const hints = issues.filter((i) => i.level === 'hint').length;
  const raw = marks && Math.round(marks.parts.tone * 3.5 + marks.parts.hook * 3.5 + marks.parts.clarity * 3) - hints * 5;
  const score = raw === null ? null : Math.max(0, Math.min(raw, stops ? 49 : 100));
  return { score, parts: marks?.parts ?? null, verdict: stops ? 'stop' : score === null ? 'unrated' : score >= s.passMark ? 'ready' : 'improve', issues, advice: marks?.advice ?? [], improved, key: draftKey(d), on: now.toISOString().slice(0, 10) };
}

/** Which of two versions to keep: first the one without a stop, then the one with the better score. */
export const isBetter = (a: PostQuality, b: PostQuality) => Number(a.verdict !== 'stop') - Number(b.verdict !== 'stop') || (a.score ?? 0) - (b.score ?? 0);
