/** Terms and privacy policy: plain text with a few simple marks, shown safely on a page of its own. */
export const LEGAL_KINDS = ['terms', 'privacy'] as const;
export type LegalKind = (typeof LEGAL_KINDS)[number];
export const LEGAL_TITLES: Record<LegalKind, string> = { terms: 'Terms of service', privacy: 'Privacy policy' };
export const MAX_LEGAL_LENGTH = 200_000;
export const isLegalKind = (v: unknown): v is LegalKind => LEGAL_KINDS.includes(v as LegalKind);

export type LegalBlock = { type: 'heading' | 'text'; text: string } | { type: 'list'; items: string[] };

/** "# " starts a heading, "- " a list item. An empty line starts a new paragraph. */
export function parseLegalText(source: string): LegalBlock[] {
  const blocks: LegalBlock[] = [];
  let open = false; // whether the next line still belongs to the last block
  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    const last = blocks[blocks.length - 1];
    const heading = /^#{1,4}\s+(.+)$/.exec(line);
    const item = /^[-*•]\s+(.+)$/.exec(line);
    if (!line) open = false;
    else if (heading) {
      blocks.push({ type: 'heading', text: heading[1] });
      open = false;
    } else if (item) {
      if (last?.type === 'list') last.items.push(item[1]);
      else blocks.push({ type: 'list', items: [item[1]] });
      open = true;
    } else if (open && last?.type === 'text') last.text += `\n${line}`;
    else if (open && last?.type === 'list') last.items[last.items.length - 1] += ` ${line}`;
    else {
      blocks.push({ type: 'text', text: line });
      open = true;
    }
  }
  return blocks;
}

/** Blanks a template leaves behind, such as [Company name]. */
export const findBlanks = (source: string): string[] => [...new Set(source.match(/\[[^\]\n]{2,60}\]|\{\{[^}\n]{1,60}\}\}|_{4,}|lorem ipsum/gi) ?? [])];

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
/** Web addresses become links; everything else stays text. */
const inline = (s: string) =>
  s
    .split(/(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/)
    .map((part, i) => (i % 2 ? `<a href="${esc(part)}" rel="nofollow noopener">${esc(part)}</a>` : esc(part).replace(/\n/g, '<br>')))
    .join('');

export function renderLegalPage(p: { kind: LegalKind; text: string; date: Date; nonce: string; other: LegalKind | null }): string {
  const body = parseLegalText(p.text)
    .map((b) => (b.type === 'list' ? `<ul>${b.items.map((i) => `<li>${inline(i)}</li>`).join('')}</ul>` : b.type === 'heading' ? `<h2>${inline(b.text)}</h2>` : `<p>${inline(b.text)}</p>`))
    .join('\n');
  const title = LEGAL_TITLES[p.kind];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} – MULTIVERSE ADVANCE</title>
<style nonce="${esc(p.nonce)}">:root{color-scheme:light dark}body{margin:0;background:#f1f5f9;color:#0f172a;font:17px/1.65 system-ui,sans-serif;overflow-wrap:anywhere}main{box-sizing:border-box;max-width:760px;margin:0 auto;padding:40px 24px 64px;background:#fff;min-height:100vh}h1{font-size:30px;line-height:1.2;margin:0}h2{font-size:20px;line-height:1.35;margin:32px 0 8px}p{margin:0 0 16px}ul{margin:0 0 16px;padding-inline-start:24px}a{color:#1c4b80}.small{color:#475569;font-size:15px}nav{display:flex;flex-wrap:wrap;gap:0 24px;margin-bottom:16px}nav a{padding:10px 0}@media(prefers-color-scheme:dark){body{background:#0f1720;color:#e2e8f0}main{background:#1b2733}a{color:#93c5fd}.small{color:#a9b8c9}}@media print{nav{display:none}}</style></head>
<body><main><nav class="small"><a href="/">MULTIVERSE ADVANCE</a>${p.other ? `<a href="/legal/${p.other}">${LEGAL_TITLES[p.other]}</a>` : ''}</nav><h1>${title}</h1><p class="small">Published on ${esc(new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(p.date))}</p><div dir="auto">
${body}
</div></main></body></html>`;
}
