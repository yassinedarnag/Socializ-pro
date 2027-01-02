/**
 * What worked: compares the posts of this business with each other, by the visits their own links brought.
 * With too few posts it says so. A difference is an observation, never a promise.
 */
export interface Result {
  caption: string;
  imageId: string | null;
  videoId: string | null;
  /** People who came through the link in the post, in its first seven days. */
  visits: number;
}
export type TraitKind = 'hook' | 'length' | 'visual';
export type TraitValue = 'question' | 'number' | 'statement' | 'short' | 'long' | 'picture' | 'video' | 'none';
export interface Lesson {
  kind: TraitKind;
  value: TraitValue;
  posts: number;
  average: number;
  otherPosts: number;
  otherAverage: number;
}
export const MIN_GROUP = 3;
export const MIN_VISITS = 20;
const MIN_LEAD = 1.3;
const SHORT = 300;

export const firstLine = (text: string) => text.split('\n').find((l) => l.trim())?.trim() ?? '';
export function traitsOf(p: Pick<Result, 'caption' | 'imageId' | 'videoId'>): Record<TraitKind, TraitValue> {
  const first = firstLine(p.caption);
  return {
    hook: /[?؟]/.test(first) ? 'question' : /\p{Nd}/u.test(first) ? 'number' : 'statement',
    length: p.caption.length <= SHORT ? 'short' : 'long',
    visual: p.videoId ? 'video' : p.imageId ? 'picture' : 'none',
  };
}

const average = (rows: Result[]) => rows.reduce((a, r) => a + r.visits, 0) / rows.length;
export function findLessons(results: Result[]): { lessons: Lesson[]; visits: number; enough: boolean } {
  const visits = results.reduce((a, r) => a + r.visits, 0);
  if (results.length < MIN_GROUP * 2 || visits < MIN_VISITS) return { lessons: [], visits, enough: false };
  const lessons = (['hook', 'length', 'visual'] as const).flatMap((kind): Lesson[] => {
    const groups = new Map<TraitValue, Result[]>();
    for (const r of results) groups.set(traitsOf(r)[kind], [...(groups.get(traitsOf(r)[kind]) ?? []), r]);
    const best = [...groups].filter(([, g]) => g.length >= MIN_GROUP).sort((a, b) => average(b[1]) - average(a[1]))[0];
    if (!best) return [];
    const others = results.filter((r) => traitsOf(r)[kind] !== best[0]);
    if (others.length < MIN_GROUP || average(best[1]) < average(others) * MIN_LEAD || average(best[1]) < 1) return [];
    const round = (n: number) => Math.round(n * 10) / 10;
    return [{ kind, value: best[0], posts: best[1].length, average: round(average(best[1])), otherPosts: others.length, otherAverage: round(average(others)) }];
  });
  return { lessons, visits, enough: true };
}

const ADVICE: Record<TraitValue, string> = {
  question: 'The first line is a question to the reader.',
  number: 'The first line contains a concrete number, only one that is already in the post.',
  statement: 'The first line is a clear statement, not a question.',
  short: `The whole text stays under ${SHORT} characters.`,
  long: 'The text takes its time and explains, with more than 300 characters.',
  picture: 'The post has a picture.',
  video: 'The post has a video.',
  none: 'The post works with words alone.',
};
export const adviceOf = (lessons: Lesson[]) => lessons.map((l) => ADVICE[l.value]);

const LINK = /https?:\/\/[^\s]+/g;
/** A rewritten text must keep every link, or nobody could be counted any more. */
export const keepsLinks = (before: string, after: string) => (before.match(LINK) ?? []).every((l) => after.includes(l));
