import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Mail, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import type { Finding, Section } from '../../utils/businessIntelligence.ts';
import { HAND_SOURCES, LOW_RATING, MAX_LINKS, MAX_REPLY_LENGTH, MAX_REVIEW_LENGTH, SOURCE_LABELS, type ReviewLink, type ReviewStats } from '../../utils/reviews.ts';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { SuggestionList } from './SuggestionList.tsx';

interface Review {
  id: string;
  source: string;
  rating: number;
  body: string;
  authorName: string;
  clientName: string | null;
  reviewedOn: string;
  mayPublish: boolean;
  showOnPages: boolean;
  reply: string;
  answeredAt: string | null;
}
interface Person {
  id: string;
  name: string;
  lastSaleOn: string | null;
  askedAt: string | null;
  askedVia: string | null;
  reviewed: boolean;
}
interface ReviewsData {
  period: string;
  total: ReviewStats;
  month: ReviewStats;
  sources: Array<ReviewStats & { source: string }>;
  unanswered: number;
  asked: number;
  askedAndReviewed: number;
  links: ReviewLink[];
  reviews: Review[];
  people: Person[];
  totalPeople: number;
  suggestions: Finding[];
}
interface ReviewsWorkspaceProps {
  workspaceId: string;
  role: CustomerRole;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onCopy: (text: string) => Promise<void>;
  onOpenSection: (section: Section) => void;
}

const FILTERS = { all: 'All reviews', open: 'Not answered', low: `${LOW_RATING} stars or fewer`, shown: 'On landing pages' } as const;
type Filter = keyof typeof FILTERS;
const today = () => new Date().toISOString().slice(0, 10);
const emptyEntry = () => ({ source: 'google', rating: '5', text: '', name: '', reviewedOn: today() });
const Stars = ({ n }: { n: number }) => (
  <span role="img" aria-label={`${n} out of 5 stars`} className="text-amber-500 tracking-wide">{'★'.repeat(n)}{'☆'.repeat(5 - n)}</span>
);

export function ReviewsWorkspace({ workspaceId, role, liveRefreshTick, apiCall, notify, onCopy, onOpenSection }: ReviewsWorkspaceProps) {
  const [data, setData] = useState<ReviewsData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [answer, setAnswer] = useState<{ id: string; text: string; note: string } | null>(null);
  const [entry, setEntry] = useState<ReturnType<typeof emptyEntry> | null>(null);
  const [links, setLinks] = useState<ReviewLink[] | null>(null);
  const [search, setSearch] = useState('');
  const [explained, setExplained] = useState<{ text: string; source: string } | null>(null);
  const mayWork = roleCan(role, 'leads');

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await apiCall(`/api/customer/reviews?workspaceId=${encodeURIComponent(workspaceId)}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your reviews.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);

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
  const send = (url: string, method: string, body: object = {}) => apiCall(url, { method, body: JSON.stringify({ workspaceId, ...body }) });

  const header = (
    <div>
      <h1 className="font-display text-2xl font-bold tracking-tight">Reviews</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Ask customers what they think, answer them, and show their words on your pages.</p>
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
          <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>Loading your reviews…</div>
        )}
      </div>
    );
  }

  const copyLink = (p: Person) =>
    run(async () => {
      const { path } = await send('/api/customer/reviews/requests', 'POST', { clientId: p.id });
      await onCopy(`${window.location.origin}${path}`);
      await load();
    });
  const draft = (r: Review) =>
    run(async () => {
      const res = await send(`/api/customer/reviews/${r.id}/draft-reply`, 'POST');
      setAnswer({ id: r.id, text: res.text, note: res.source === 'ai' ? 'Written by AI. Read it before you use it.' : 'A simple first version. AI text is not available right now.' });
    });
  const saveAnswer = (r: Review, handled = false) =>
    run(async () => {
      await send(`/api/customer/reviews/${r.id}/reply`, 'PUT', handled ? { reply: r.reply, handled: true } : { reply: answer!.text });
      setAnswer(null);
      notify(handled ? 'Marked as handled.' : r.source === 'form' ? 'Saved. The person sees it when they open their link again.' : `Saved here. Copy it and post it on ${SOURCE_LABELS[r.source]} yourself.`, 'success');
      await load();
    });
  const show = (r: Review) =>
    run(async () => {
      await send(`/api/customer/reviews/${r.id}/shown`, 'PUT', { show: !r.showOnPages });
      notify(r.showOnPages ? 'No longer shown.' : 'Shown on landing pages that have "Show my reviews" turned on.', 'success');
      await load();
    });
  const remove = (r: Review) => {
    if (!window.confirm('Remove this entered review from your list? It stays on the other site.')) return;
    void run(async () => {
      await send(`/api/customer/reviews/${r.id}`, 'DELETE');
      await load();
    });
  };
  const saveEntry = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await send('/api/customer/reviews', 'POST', entry!);
      setEntry(null);
      notify('Review added.', 'success');
      await load();
    });
  };
  const saveLinks = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await send('/api/customer/reviews/links', 'PUT', { links });
      setLinks(null);
      notify('Links saved.', 'success');
      await load();
    });
  };
  const setLink = (i: number, patch: Partial<ReviewLink>) => setLinks((list) => list && list.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const shown = data.reviews.filter((r) => ({ all: true, open: !r.answeredAt, low: r.rating <= LOW_RATING, shown: r.showOnPages })[filter]);
  const people = data.people.filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()));
  const facts: Array<[string, string]> = [
    ['Average rating', data.total.average === null ? '—' : `${data.total.average} of 5`],
    ['Reviews', String(data.total.count)],
    [`In ${data.period}`, data.month.average === null ? '—' : `${data.month.count}, average ${data.month.average}`],
    ['Asked customers who answered', data.asked === 0 ? '—' : `${data.askedAndReviewed} of ${data.asked}`],
  ];

  return (
    <div className="space-y-5">
      {header}
      <section aria-label="Results" className={`${cardCls} space-y-4`}>
        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className={mutedCls}>{label}</dt>
              <dd className="font-mono text-lg tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {data.total.count > 0 && (
          <ul aria-label="Reviews by stars" className="space-y-1 text-sm max-w-md">
            {[5, 4, 3, 2, 1].map((n) => (
              <li key={n} className="flex items-center gap-3">
                <span className="w-14 whitespace-nowrap">{n} {n === 1 ? 'star' : 'stars'}</span>
                <span aria-hidden="true" className="h-2 flex-1 rounded bg-slate-100 dark:bg-slate-800">
                  <span className="block h-2 rounded bg-amber-500" style={{ width: `${(data.total.stars[n - 1] / data.total.count) * 100}%` }} />
                </span>
                <span className="w-8 text-right font-mono tabular-nums">{data.total.stars[n - 1]}</span>
              </li>
            ))}
          </ul>
        )}
        <p className={mutedCls}>
          Actual numbers from reviews sent through your links or entered by you{data.sources.length > 0 && `: ${data.sources.map((s) => `${SOURCE_LABELS[s.source]} ${s.count} (average ${s.average})`).join(', ')}`}. Google and Facebook are not connected, so their totals can be different.
        </p>
        {roleCan(role, 'results') && data.total.count > 0 && (
          <button type="button" disabled={busy} onClick={() => void run(async () => setExplained(await send('/api/customer/reviews/explain', 'POST')))} className={secondaryBtnCls}>
            <Sparkles className="h-3.5 w-3.5" /> What do customers say? (2 AI credits)
          </button>
        )}
        {explained && (
          <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-1">
            <p className="whitespace-pre-line text-sm">{explained.text}</p>
            <p className={mutedCls}>{explained.source === 'ai' ? 'Written by AI from the latest reviews and the numbers above.' : 'Built from your records. AI text is not available right now.'}</p>
          </div>
        )}
      </section>
      <SuggestionList workspaceId={workspaceId} suggestions={data.suggestions} canDecide={roleCan(role, 'results')} apiCall={apiCall} notify={notify} onChanged={load} onOpenSection={onOpenSection} />

      <section aria-label="Your reviews" className={`${cardCls} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-semibold">Your reviews</h2>
          {mayWork && !entry && <button type="button" onClick={() => setEntry(emptyEntry())} className={secondaryBtnCls}><Plus className="h-3.5 w-3.5" /> Add one from Google or elsewhere</button>}
        </div>
        {entry && (
          <form onSubmit={saveEntry} className="space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <label className={`block ${mutedCls}`}>Where
                <select value={entry.source} onChange={(e) => setEntry({ ...entry, source: e.target.value })} className={`${inputCls} mt-1`}>{HAND_SOURCES.map((s) => <option key={s} value={s}>{SOURCE_LABELS[s]}</option>)}</select>
              </label>
              <label className={`block ${mutedCls}`}>Stars
                <select value={entry.rating} onChange={(e) => setEntry({ ...entry, rating: e.target.value })} className={`${inputCls} mt-1`}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}</select>
              </label>
              <label className={`block ${mutedCls}`}>Name
                <input maxLength={80} value={entry.name} onChange={(e) => setEntry({ ...entry, name: e.target.value })} className={`${inputCls} mt-1`} />
              </label>
              <label className={`block ${mutedCls}`}>Date
                <input type="date" required max={today()} value={entry.reviewedOn} onChange={(e) => setEntry({ ...entry, reviewedOn: e.target.value })} className={`${inputCls} mt-1`} />
              </label>
            </div>
            <label className={`block ${mutedCls}`}>Their words
              <textarea rows={3} maxLength={MAX_REVIEW_LENGTH} value={entry.text} onChange={(e) => setEntry({ ...entry, text: e.target.value })} className={`${inputCls} mt-1`} />
            </label>
            <div className="flex gap-2">
              <button type="submit" disabled={busy} className={primaryBtnCls}>Add review</button>
              <button type="button" onClick={() => setEntry(null)} className={secondaryBtnCls}>Cancel</button>
            </div>
          </form>
        )}
        {data.reviews.length === 0 ? (
          <p className="text-sm text-slate-500">No reviews yet. Copy a review link below and send it to a customer.</p>
        ) : (
          <>
            <select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className={`${inputCls} !w-auto`}>
              {(Object.keys(FILTERS) as Filter[]).map((f) => <option key={f} value={f}>{FILTERS[f]}</option>)}
            </select>
            {shown.length === 0 && <p className="text-sm text-slate-500">No review matches.</p>}
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {shown.map((r) => (
                <li key={r.id} className="py-4 space-y-2">
                  <p className="text-sm break-words"><Stars n={r.rating} /> <span className="font-medium">{r.authorName || r.clientName || 'No name'}</span></p>
                  <p className={mutedCls}>{SOURCE_LABELS[r.source]}{r.clientName && r.clientName !== r.authorName && `, sent by ${r.clientName}`} · {r.reviewedOn} · {r.answeredAt ? (r.reply ? 'Answered' : 'Handled') : 'Not answered'}{r.showOnPages && ' · On landing pages'}</p>
                  {r.body && <p className="whitespace-pre-line break-words text-sm">{r.body}</p>}
                  {r.reply && answer?.id !== r.id && <p className="whitespace-pre-line break-words border-l-2 border-slate-300 dark:border-slate-700 pl-3 text-sm text-slate-600 dark:text-slate-300">{r.reply}</p>}
                  {answer?.id === r.id && (
                    <div className="space-y-2">
                      <textarea aria-label="Your answer" rows={5} maxLength={MAX_REPLY_LENGTH} value={answer.text} onChange={(e) => setAnswer({ ...answer, text: e.target.value })} className={inputCls} />
                      {answer.note && <p className={mutedCls}>{answer.note}</p>}
                      <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={busy || !answer.text.trim()} onClick={() => void saveAnswer(r)} className={primaryBtnCls}>Save answer</button>
                        <button type="button" disabled={busy} onClick={() => void draft(r)} className={secondaryBtnCls}><Sparkles className="h-3.5 w-3.5" /> Suggest an answer (1 AI credit)</button>
                        <button type="button" onClick={() => setAnswer(null)} className={secondaryBtnCls}>Cancel</button>
                      </div>
                    </div>
                  )}
                  {answer?.id !== r.id && (
                    <div className="flex flex-wrap gap-2">
                      {mayWork && <button type="button" onClick={() => setAnswer({ id: r.id, text: r.reply, note: '' })} className={secondaryBtnCls}>{r.reply ? 'Change answer' : 'Answer'}</button>}
                      {mayWork && !r.answeredAt && <button type="button" disabled={busy} onClick={() => void saveAnswer(r, true)} className={secondaryBtnCls}><Check className="h-3.5 w-3.5" /> Handled another way</button>}
                      {r.reply && r.source !== 'form' && <button type="button" onClick={() => void onCopy(r.reply)} className={secondaryBtnCls}><Copy className="h-3.5 w-3.5" /> Copy answer</button>}
                      {r.mayPublish && roleCan(role, 'approve') && <button type="button" disabled={busy} onClick={() => void show(r)} className={secondaryBtnCls}>{r.showOnPages ? 'Stop showing' : 'Show on landing pages'}</button>}
                      {r.source !== 'form' && mayWork && <button type="button" disabled={busy} aria-label="Remove entered review" onClick={() => remove(r)} className={secondaryBtnCls}><Trash2 className="h-3.5 w-3.5" /></button>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {data.total.count > data.reviews.length && <p className={mutedCls}>Showing the latest {data.reviews.length} of {data.total.count} reviews.</p>}
          </>
        )}
      </section>

      <section aria-label="Ask for reviews" className={`${cardCls} space-y-3`}>
        <h2 className="font-display text-base font-semibold">Ask for reviews</h2>
        <p className="text-sm text-slate-500">Each customer has their own link to a short form. Ask everyone, not only happy customers, and do not offer anything in return for a good rating. Google and many countries forbid both.</p>
        {data.people.length === 0 ? (
          <div className="space-y-3 text-sm text-slate-500">
            <p>No customers yet. People appear here once they have a recorded sale or are marked as won.</p>
            <button type="button" onClick={() => onOpenSection('leads')} className={secondaryBtnCls}>Open Leads Inbox</button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <input aria-label="Search customers" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputCls} !w-48`} />
              <button type="button" onClick={() => onOpenSection('email')} className={secondaryBtnCls}><Mail className="h-3.5 w-3.5" /> Ask by email</button>
            </div>
            <p className={mutedCls}>For email, choose the group “Customers who were never asked for a review” and the button “Their own review form”.</p>
            {people.length === 0 && <p className="text-sm text-slate-500">Nobody matches.</p>}
            <ul className="divide-y divide-slate-200 dark:divide-slate-800 max-h-96 overflow-y-auto">
              {people.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium break-words">{p.name}</p>
                    <p className={mutedCls}>{p.lastSaleOn ? `Last bought ${p.lastSaleOn}` : 'No recorded sale'} · {p.reviewed ? 'Sent a review' : p.askedAt ? `Asked ${p.askedAt.slice(0, 10)} ${p.askedVia === 'email' ? 'by email' : 'with a link'}` : 'Not asked yet'}</p>
                  </div>
                  {mayWork && !p.reviewed && <button type="button" disabled={busy} aria-label={`Copy review link for ${p.name}`} onClick={() => void copyLink(p)} className={secondaryBtnCls}><Copy className="h-3.5 w-3.5" /> Copy link</button>}
                </li>
              ))}
            </ul>
            <p className={mutedCls}>Copying a link counts as asking.{data.totalPeople > data.people.length && ` Showing ${data.people.length} of ${data.totalPeople} customers.`}</p>
          </>
        )}
      </section>

      <section aria-label="Public review sites" className={`${cardCls} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-semibold">Public review sites</h2>
          {!links && roleCan(role, 'settings') && <button type="button" onClick={() => setLinks(data.links.length > 0 ? data.links : [{ name: 'Google', url: '' }])} className={secondaryBtnCls}>{data.links.length > 0 ? 'Change' : 'Add a link'}</button>}
        </div>
        <p className="text-sm text-slate-500">After sending the form, everyone sees these links, whatever rating they gave.</p>
        {links ? (
          <form onSubmit={saveLinks} className="space-y-3">
            {links.map((l, i) => (
              <div key={i} className="flex flex-wrap items-end gap-2">
                <label className={`block w-32 ${mutedCls}`}>Name
                  <input required maxLength={40} value={l.name} onChange={(e) => setLink(i, { name: e.target.value })} className={`${inputCls} mt-1`} />
                </label>
                <label className={`block flex-1 min-w-[12rem] ${mutedCls}`}>Link to your review page
                  <input required type="url" pattern="https://.*" title="Starts with https://" maxLength={500} placeholder="https://" value={l.url} onChange={(e) => setLink(i, { url: e.target.value })} className={`${inputCls} mt-1`} />
                </label>
                <button type="button" aria-label={`Remove link ${i + 1}`} onClick={() => setLinks(links.filter((_, j) => j !== i))} className="p-2 text-slate-400 hover:text-rose-500 cursor-pointer"><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy} className={primaryBtnCls}>Save links</button>
              {links.length < MAX_LINKS && <button type="button" onClick={() => setLinks([...links, { name: '', url: '' }])} className={secondaryBtnCls}><Plus className="h-3.5 w-3.5" /> Add another</button>}
              <button type="button" onClick={() => setLinks(null)} className={secondaryBtnCls}>Cancel</button>
            </div>
          </form>
        ) : (
          data.links.length > 0 && <ul className="space-y-1 text-sm">{data.links.map((l) => <li key={l.url} className="break-all">{l.name}: {l.url}</li>)}</ul>
        )}
      </section>
    </div>
  );
}
