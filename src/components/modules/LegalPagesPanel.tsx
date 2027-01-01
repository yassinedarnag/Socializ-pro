import React, { useCallback, useEffect, useState } from 'react';
import { findBlanks, LEGAL_KINDS, LEGAL_TITLES, MAX_LEGAL_LENGTH, parseLegalText, type LegalKind } from '../../utils/legalText.ts';

// The look of the owner's console, not of the customer portal.
const cardCls = 'min-w-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-5';
const inputCls = 'w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-orange-500';
const mutedCls = 'text-xs text-slate-500 dark:text-slate-400';
const btn = 'inline-flex min-h-10 items-center justify-center rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer disabled:cursor-default disabled:opacity-50';
const primaryBtnCls = `${btn} bg-orange-700 text-white hover:bg-orange-600`;
const secondaryBtnCls = `${btn} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800`;

interface Page { kind: LegalKind; text: string; online: boolean; versions: Array<{ id: number; at: string; by: string; text: string }> }
type Props = { apiCall: (path: string, init?: RequestInit) => Promise<any>; notify: (msg: string, tone?: 'success' | 'error' | 'info') => void };

function Preview({ text }: { text: string }) {
  const blocks = parseLegalText(text);
  if (!blocks.length) return <p className={mutedCls}>The page appears here while you write.</p>;
  return (
    <div dir="auto" className="space-y-3 break-words text-sm leading-relaxed">
      {blocks.map((b, i) =>
        b.type === 'list' ? <ul key={i} className="list-disc space-y-1 ps-5">{b.items.map((t, n) => <li key={n}>{t}</li>)}</ul>
        : b.type === 'heading' ? <h4 key={i} className="pt-2 text-base font-bold">{b.text}</h4>
        : <p key={i} className="whitespace-pre-line">{b.text}</p>,
      )}
    </div>
  );
}

/** Where the owner of the platform puts the terms and the privacy policy online. */
export function LegalPagesPanel({ apiCall, notify }: Props) {
  const [pages, setPages] = useState<Page[] | null>(null);
  const [kind, setKind] = useState<LegalKind>('terms');
  const [drafts, setDrafts] = useState<Partial<Record<LegalKind, string>>>({});
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setPages((await apiCall('/api/owner/legal')).pages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the legal pages.');
    }
  }, [apiCall]);
  useEffect(() => void load(), [load]);

  if (!pages) {
    return (
      <div className={cardCls}>
        {error ? <><p role="alert" className="mb-3 text-sm">{error}</p><button type="button" onClick={() => void load()} className={secondaryBtnCls}>Try again</button></> : <p role="status" className="text-sm">Loading…</p>}
      </div>
    );
  }
  const page = pages.find((p) => p.kind === kind)!;
  const text = drafts[kind] ?? page.text;
  const changed = text.trim() !== page.text;
  const blanks = findBlanks(text);
  const write = (value: string) => {
    setDrafts((d) => ({ ...d, [kind]: value }));
    setChecked(false);
  };
  const save = async (value: string) => {
    setBusy(true);
    setError('');
    try {
      setPages((await apiCall(`/api/owner/legal/${kind}`, { method: 'POST', body: JSON.stringify({ text: value, offline: value === '' }) })).pages);
      // Taking a page offline keeps the text in the box, so it can be put back.
      setDrafts((d) => ({ ...d, [kind]: value === '' ? text : undefined }));
      setChecked(false);
      notify(value ? `${LEGAL_TITLES[kind]} is online.` : `${LEGAL_TITLES[kind]} is offline.`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className={`${cardCls} space-y-2`}>
        <h2 className="font-display text-base font-semibold">Terms and privacy policy</h2>
        <p className="text-sm">Paste the text from you or your lawyer and publish it. Both links then appear on the sign-up page. Until then, no link is shown.</p>
        <p className={mutedCls}>We do not write this text or check if it is legally right. Your lawyer can use the facts in docs/LEGAL_FACTS.md.</p>
      </div>
      <div role="group" aria-label="Page" className="flex flex-wrap gap-2">
        {LEGAL_KINDS.map((k) => (
          <button key={k} type="button" aria-pressed={k === kind} onClick={() => { setKind(k); setChecked(false); setError(''); }} className={k === kind ? primaryBtnCls : secondaryBtnCls}>
            {LEGAL_TITLES[k]}: {pages.find((p) => p.kind === k)!.online ? 'online' : 'not online'}
          </button>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <form onSubmit={(e) => { e.preventDefault(); void save(text); }} className={`${cardCls} space-y-3`}>
          <label htmlFor="legal-text" className="block text-sm font-semibold">Text of the page</label>
          <p className={mutedCls}>Start a line with “# ” for a heading and “- ” for a list. An empty line starts a new paragraph.</p>
          <textarea id="legal-text" required dir="auto" rows={18} maxLength={MAX_LEGAL_LENGTH} value={text} onChange={(e) => write(e.target.value)} className={`${inputCls} leading-relaxed`} />
          {blanks.length > 0 && <p role="status" className="break-words text-sm font-semibold text-amber-700 dark:text-amber-300">Still to fill in? {blanks.slice(0, 5).join(', ')}{blanks.length > 5 ? ` and ${blanks.length - 5} more` : ''}</p>}
          <label className="flex min-h-10 items-start gap-2 text-sm"><input type="checkbox" required checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-1" /> I checked this text and may publish it.</label>
          {error && <p role="alert" className="text-sm font-semibold text-rose-600 dark:text-rose-400">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy || !changed} className={primaryBtnCls}>{busy ? 'Saving…' : page.online ? 'Publish the new text' : 'Publish'}</button>
            {page.online && <a href={`/legal/${kind}`} target="_blank" rel="noopener" className={secondaryBtnCls}>Open the page</a>}
            {page.online && <button type="button" disabled={busy} onClick={() => { if (window.confirm(`Take the ${LEGAL_TITLES[kind].toLowerCase()} offline? The link at sign-up disappears.`)) void save(''); }} className={secondaryBtnCls}>Take offline</button>}
          </div>
          {page.online && <p className={mutedCls}>Customers are not told about a change by themselves. Ask your lawyer if you must tell them.</p>}
        </form>
        <section aria-label="Preview" className={cardCls}>
          <h3 className="mb-3 font-display text-xl font-bold">{LEGAL_TITLES[kind]}</h3>
          <div className="max-h-[36rem] overflow-y-auto" tabIndex={0}><Preview text={text} /></div>
        </section>
      </div>
      {page.versions.length > 0 && (
        <section aria-labelledby="legal-old" className={cardCls}>
          <h3 id="legal-old" className="font-display text-base font-semibold">What was online, and when</h3>
          <p className={`mb-2 ${mutedCls}`}>Every version is kept, so you can show which text applied when someone signed up.</p>
          <ul className="divide-y divide-slate-200 dark:divide-slate-700">
            {page.versions.map((v, i) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="break-words">{new Date(v.at).toLocaleString()} · {v.text ? (i === 0 ? 'online now' : 'published') : 'taken offline'} · {v.by}</span>
                {v.text && v.text !== text && <button type="button" onClick={() => write(v.text)} className={secondaryBtnCls}>Put in the text box</button>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
