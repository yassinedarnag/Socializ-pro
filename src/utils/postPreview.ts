/** What each network does with a post: how long it may be, and where it hides the rest behind "more". */
export const NETWORKS = ['Instagram', 'TikTok', 'LinkedIn', 'Facebook', 'YouTube', 'X'] as const;
export type Network = (typeof NETWORKS)[number];

interface NetworkRules {
  max: number;
  /** Characters and lines people see before "more". They differ a little per screen. */
  fold: number | null;
  lines: number;
  needs: 'picture' | 'video' | null;
  /** Links in the text can be tapped. */
  links: boolean;
}
const RULES: Record<Network, NetworkRules> = {
  Instagram: { max: 2200, fold: 125, lines: 2, needs: 'picture', links: false },
  TikTok: { max: 2200, fold: 90, lines: 2, needs: 'video', links: false },
  LinkedIn: { max: 3000, fold: 200, lines: 3, needs: null, links: true },
  Facebook: { max: 60_000, fold: 400, lines: 5, needs: null, links: true },
  YouTube: { max: 5000, fold: 200, lines: 4, needs: null, links: true },
  X: { max: 280, fold: null, lines: 0, needs: null, links: true },
};
export const rulesOf = (platform: string) => RULES[platform as Network] ?? RULES.LinkedIn;

/** Exactly the text that goes out. */
export const buildPostText = (post: { caption: string; hashtags: string }) => [post.caption.trim(), post.hashtags.trim()].filter(Boolean).join('\n\n');

const URL_RE = /https?:\/\/[^\s]+/g;

/** X counts every link as 23, and emoji and Asian letters as 2. The other networks count characters. */
export function postLength(platform: string, text: string): number {
  if (platform !== 'X') return text.length;
  const links = text.match(URL_RE)?.length ?? 0;
  return [...text.replace(URL_RE, '')].reduce((n, c) => n + (c.codePointAt(0)! < 0x1100 || /[\u2000-\u200d\u2010-\u201f\u2032-\u2037]/.test(c) ? 1 : 2), links * 23);
}

/** The part people see at once, or null when nothing is hidden. */
export function foldText(platform: string, text: string): string | null {
  const { fold, lines } = rulesOf(platform);
  if (fold === null) return null;
  const byLines = text.split('\n').slice(0, lines).join('\n');
  let cut = byLines.slice(0, fold);
  if (cut.length >= text.length) return null;
  // Never cut a word in half when there is a space close by.
  if (cut.length < byLines.length) cut = cut.replace(/\s+\S{0,20}$/, '');
  return cut.trimEnd();
}

export interface PostCheck {
  level: 'problem' | 'hint';
  text: string;
}

export function checkPost(platform: string, post: { caption: string; hashtags: string; imageId: string | null; videoId?: string | null }): PostCheck[] {
  const rules = rulesOf(platform);
  const text = buildPostText(post);
  const out: PostCheck[] = [];
  const over = postLength(platform, text) - rules.max;
  if (over > 0) out.push({ level: 'problem', text: `${over.toLocaleString('en-US')} characters too long for ${platform}.` });
  const tags = text.match(/(^|\s)#[^\s#]+/g)?.length ?? 0;
  if (platform === 'Instagram' && tags > 30) out.push({ level: 'problem', text: `Instagram allows 30 hashtags. You have ${tags}.` });
  if (rules.needs === 'picture' && !post.imageId && !post.videoId) out.push({ level: 'hint', text: `${platform} needs a picture or a video. Add one here, or when you post it.` });
  if (rules.needs === 'video' && !post.videoId) out.push({ level: 'hint', text: `${platform} needs a video or photos. Add them when you post it there.` });
  if (!rules.links && text.match(URL_RE)) out.push({ level: 'hint', text: `Nobody can tap a link in a text on ${platform}. Put it in your profile and write "link in bio".` });
  return out;
}

/** Splits a text so that links, hashtags and mentions can be shown in color. */
export function splitPostText(text: string): Array<{ text: string; mark: boolean }> {
  return text
    .split(/(https?:\/\/[^\s]+|(?<=^|\s)[#@][\p{L}\p{N}_]+)/u)
    .filter(Boolean)
    .map((part) => ({ text: part, mark: /^(https?:\/\/|[#@][\p{L}\p{N}_])/u.test(part) }));
}
