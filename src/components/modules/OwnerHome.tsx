import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, ChevronRight, MessageSquare, Search } from 'lucide-react';
import type { OwnerCustomer, OwnerCustomerDetails, OwnerHome as Home } from '../../services/ownerHomeService.ts';
import type { LaunchItem } from '../../services/launchCheck.ts';
import { INCOME_LABEL } from '../../utils/ownerIncome.ts';

interface Props {
  apiCall: (path: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  name: string;
  /** Opens the customer's own screens. */
  onLookInside: (workspaceId: string) => void;
  onOpenPlans: () => void;
  onOpenLaunchCheck: () => void;
  onOpenMessages: (uid: string) => void;
}

const card = 'min-w-0 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0c1322]';
const muted = 'text-slate-600 dark:text-slate-400';
const quiet = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer disabled:opacity-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800';
const main = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-orange-700 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-600 cursor-pointer disabled:opacity-50';
const money = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(n);
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const FIRST = 20;

function ago(iso: string): string {
  const hours = (Date.now() - new Date(iso).getTime()) / 3_600_000;
  if (hours < 24) return hours < 1 ? 'less than an hour ago' : `${Math.floor(hours)} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

const Problem = ({ text, again }: { text: string; again: () => void }) => (
  <div className={card}>
    <p role="alert" className="text-sm">{text}</p>
    <button type="button" onClick={again} className={`${quiet} mt-3`}>Try again</button>
  </div>
);

export function OwnerHome(props: Props) {
  const { apiCall, name, onOpenPlans, onOpenLaunchCheck, onOpenMessages } = props;
  const [home, setHome] = useState<Home | null>(null);
  const [missing, setMissing] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(FIRST);
  const [allNeedy, setAllNeedy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      setHome(await apiCall('/api/owner/home'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your customers.');
    }
  }, [apiCall]);
  useEffect(() => {
    void load();
    // Only an extra hint: without an answer the page simply does not show it.
    apiCall('/api/owner/launch-check').then(({ items }: { items: LaunchItem[] }) => setMissing(items.filter((i) => i.status === 'missing').map((i) => i.label))).catch(() => undefined);
  }, [load, apiCall]);

  const needy = useMemo(() => home?.customers.filter((c) => c.reasons.length) ?? [], [home]);
  const newest = useMemo(() => [...(home?.customers ?? [])].filter((c) => !c.ownedByMe).sort((a, b) => b.joinedAt.localeCompare(a.joinedAt)).slice(0, 5), [home]);
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return home?.customers.filter((c) => !q || `${c.name} ${c.person} ${c.email}`.toLowerCase().includes(q)) ?? [];
  }, [home, query]);

  const open = (id: string | null) => {
    setOpenId(id);
    window.scrollTo({ top: 0 });
  };
  if (openId) return <CustomerPage key={openId} id={openId} {...props} onBack={() => { open(null); void load(); }} />;
  if (error && !home) return <Problem text={error} again={() => void load()} />;
  if (!home) return <p role="status" className="text-sm">Loading…</p>;

  const s = home.summary;
  const numbers = [
    { label: 'Income per month', value: money(s.incomeUsd), note: s.outsideStripeUsd > 0 ? `${money(s.outsideStripeUsd)} of it you bill yourself` : 'Confirmed by Stripe' },
    { label: 'Paying customers', value: String(s.paying), note: s.atRiskUsd > 0 ? `${money(s.atRiskUsd)} a month failed to pay` : 'No failed payments' },
    { label: 'On free trial', value: String(s.onTrial), note: 'Not income yet' },
    { label: 'New in 7 days', value: String(s.newThisWeek), note: `${s.newWeekBefore} in the 7 days before` },
  ];
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold sm:text-3xl">Hello{name ? `, ${name}` : ''}</h1>
          <p className={`mt-1 text-sm ${muted}`}>{needy.length ? `${needy.length} ${needy.length === 1 ? 'customer needs' : 'customers need'} your attention.` : 'No customer needs your attention right now.'}</p>
        </div>
        <button type="button" onClick={onOpenPlans} className={quiet}>Plans and prices</button>
      </div>

      {missing && missing.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/50 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
          <p className="min-w-0 flex-1 basis-64"><strong>Not ready for real customers yet.</strong> Missing: {missing.join(', ')}.</p>
          <button type="button" onClick={onOpenLaunchCheck} className="min-h-10 cursor-pointer font-semibold underline underline-offset-2">See what to do</button>
        </div>
      )}

      <dl className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {numbers.map((n) => (
          <div key={n.label} className={card}>
            <dt className={`text-xs sm:text-sm ${muted}`}>{n.label}</dt>
            <dd className="mt-1 font-display text-2xl font-bold tabular-nums sm:text-3xl">{n.value}</dd>
            <dd className={`mt-1 text-xs ${muted}`}>{n.note}</dd>
          </div>
        ))}
      </dl>

      <div className="grid items-start gap-5 xl:grid-cols-3">
        <section aria-labelledby="needy" className={`${card} xl:col-span-2`}>
          <h2 id="needy" className="font-display text-lg font-semibold">Needs attention</h2>
          {needy.length === 0 ? (
            <p className="mt-3 flex items-center gap-2 text-sm"><CheckCircle2 aria-hidden className="h-5 w-5 text-emerald-600 dark:text-emerald-400" /> Nothing to do. Failed payments, failed posts and ending trials appear here.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-200 dark:divide-slate-800">
              {needy.slice(0, allNeedy ? undefined : 6).map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1 basis-56 text-sm">
                    <p className="break-words font-semibold">{c.name}</p>
                    {c.reasons.map((r) => <p key={r.kind} className={r.kind === 'payment_failed' ? 'text-rose-700 dark:text-rose-300' : muted}>{r.text}</p>)}
                  </div>
                  <div className="flex gap-2">
                    {!c.ownedByMe && <button type="button" onClick={() => onOpenMessages(c.talkTo)} className={quiet}><MessageSquare aria-hidden className="h-4 w-4" /> {c.waitingMessages > 0 ? 'Answer' : 'Write'}<span className="sr-only"> to {c.name}</span></button>}
                    <button type="button" onClick={() => open(c.id)} className={main}>Details<span className="sr-only"> of {c.name}</span></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {needy.length > 6 && <button type="button" onClick={() => setAllNeedy((v) => !v)} className={`${quiet} mt-3`}>{allNeedy ? 'Show fewer' : `Show all ${needy.length}`}</button>}
        </section>

        <section aria-labelledby="newest" className={card}>
          <h2 id="newest" className="font-display text-lg font-semibold">Newest sign-ups</h2>
          {newest.length === 0 && <p className={`mt-3 text-sm ${muted}`}>Nobody has signed up yet.</p>}
          <ul className="mt-2">
            {newest.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => open(c.id)} className="flex min-h-12 w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800">
                  <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{c.name}</span><span className={`block text-xs ${muted}`}>{ago(c.joinedAt)} · {c.posts === 1 ? '1 post' : `${c.posts} posts`}</span></span>
                  <ChevronRight aria-hidden className="h-4 w-4 shrink-0" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section aria-labelledby="everyone" className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="everyone" className="font-display text-lg font-semibold">All customers ({home.customers.length})</h2>
          <label className="relative w-full sm:w-72">
            <span className="sr-only">Search customers</span>
            <Search aria-hidden className={`absolute left-3 top-3 h-4 w-4 ${muted}`} />
            <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(FIRST); }} placeholder="Name or email" className="min-h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
        </div>
        {found.length === 0 && <p className={`mt-4 text-sm ${muted}`}>{query ? 'No customer matches.' : 'Your customers appear here when they sign up.'}</p>}
        <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
          {found.slice(0, limit).map((c) => <li key={c.id}><CustomerRow c={c} onOpen={() => open(c.id)} /></li>)}
        </ul>
        {found.length > limit && <button type="button" onClick={() => setLimit((n) => n + 50)} className={`${quiet} mt-3`}>Show more ({found.length - limit} left)</button>}
      </section>
    </div>
  );
}

function CustomerRow({ c, onOpen }: { c: OwnerCustomer; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="grid w-full cursor-pointer grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 rounded-lg px-2 py-3 text-left text-sm hover:bg-slate-100 md:grid-cols-[2fr_1.4fr_1fr_auto] dark:hover:bg-slate-800">
      <span className="min-w-0"><span className="block truncate font-semibold">{c.name}</span><span className={`block truncate text-xs ${muted}`}>{c.ownedByMe ? 'Set up by you' : c.email}</span></span>
      <span className="text-right text-xs md:text-left md:text-sm">{INCOME_LABEL[c.income]}<span className={`block text-xs ${muted}`}>{c.planName}{c.monthlyUsd > 0 && ` · ${money(c.monthlyUsd)} a month`}</span></span>
      <span className={`col-span-2 text-xs md:col-span-1 ${muted}`}>{c.ownedByMe ? '' : `Last here ${ago(c.lastOpenedAt)}`}</span>
      <ChevronRight aria-hidden className="hidden h-4 w-4 md:block" />
    </button>
  );
}

function CustomerPage({ id, apiCall, notify, onLookInside, onOpenPlans, onOpenMessages, onBack }: Props & { id: string; onBack: () => void }) {
  const [c, setC] = useState<OwnerCustomerDetails | null>(null);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setError('');
    try {
      const details: OwnerCustomerDetails = await apiCall(`/api/owner/customers/${encodeURIComponent(id)}`);
      setC(details);
      setNotes(details.notes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this customer.');
    }
  }, [apiCall, id]);
  useEffect(() => void load(), [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiCall(`/api/owner/customers/${encodeURIComponent(id)}/notes`, { method: 'PUT', body: JSON.stringify({ notes }) });
      setC((v) => v && { ...v, notes: notes.trim() });
      setNotes(notes.trim());
      notify('Notes saved.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'The notes could not be saved.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const back = <button type="button" onClick={onBack} className={quiet}><ArrowLeft aria-hidden className="h-4 w-4" /> All customers</button>;
  if (!c) return <div className="space-y-4">{back}{error ? <Problem text={error} again={() => void load()} /> : <p role="status" className="text-sm">Loading…</p>}</div>;

  const facts: Array<[string, React.ReactNode]> = [
    ['Person', c.ownedByMe ? 'You set this business up' : c.person],
    ...(c.ownedByMe ? [] : [['Email', <a key="m" href={`mailto:${encodeURIComponent(c.email)}`} className="break-all underline underline-offset-2">{c.email}</a>], ['Signs in with', c.signIn === 'google' ? 'Google' : 'Email and password'], ['Last opened the app', ago(c.lastOpenedAt)]] as Array<[string, React.ReactNode]>),
    ['Joined', day(c.joinedAt)],
    ['Line of business', c.industry],
    ...(c.website ? [['Website', <span key="w" className="break-all">{c.website}</span>] as [string, React.ReactNode]] : []),
  ];
  const plan: Array<[string, React.ReactNode]> = [
    ['Plan', c.planName],
    ['Payment', INCOME_LABEL[c.income]],
    ['Income per month', money(c.monthlyUsd)],
    ...(c.cancelsOn ? [['Ends on', day(c.cancelsOn)] as [string, string]] : c.income === 'trial' || c.income === 'trial_ended' ? [[c.income === 'trial' ? 'Trial ends' : 'Trial ended', day(c.periodEnd)] as [string, string]] : []),
    ['AI cost this month', money(c.usage.aiCostUsd)],
  ];
  const use: Array<[string, React.ReactNode]> = [
    ['Posts this month', `${c.usage.posts} of ${c.usage.postsLimit}`],
    ['AI credits this month', `${c.usage.aiCredits} of ${c.usage.aiCreditsLimit}`],
    ['Posts in total', `${c.posts}, ${c.counts.published} published`],
    ['LinkedIn', c.linkedIn ? 'Connected' : 'Not connected'],
    ['Leads', c.counts.leads],
    ['Landing pages online', c.counts.pagesOnline],
    ['Team members', c.counts.team],
  ];
  const block = (title: string, rows: Array<[string, React.ReactNode]>, extra?: React.ReactNode) => (
    <section className={card}>
      <h2 className="font-display text-base font-semibold">{title}</h2>
      <dl className="mt-3 space-y-2.5 text-sm">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className={`shrink-0 ${muted}`}>{k}</dt><dd className="min-w-0 break-words text-right font-medium">{v}</dd></div>)}</dl>
      {extra}
    </section>
  );
  return (
    <div className="space-y-5">
      {back}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="min-w-0 break-words font-display text-2xl font-bold sm:text-3xl">{c.name}</h1>
        <div className="flex flex-wrap gap-2">
          {!c.ownedByMe && <button type="button" onClick={() => onOpenMessages(c.talkTo)} className={main}><MessageSquare aria-hidden className="h-4 w-4" /> {c.waitingMessages > 0 ? 'Answer' : 'Write a message'}</button>}
          <button type="button" onClick={() => onLookInside(c.id)} className={quiet}>Look inside</button>
        </div>
      </div>
      {c.reasons.length > 0 && <ul className="space-y-1 rounded-2xl border border-amber-500/50 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">{c.reasons.map((r) => <li key={r.kind}>{r.text}</li>)}</ul>}
      <div className="grid items-start gap-5 md:grid-cols-2 xl:grid-cols-3">
        {block('Who they are', facts)}
        {block('Plan and money', plan, <button type="button" onClick={onOpenPlans} className={`${quiet} mt-4`}>Change or end the plan</button>)}
        {block('What they use', use)}
      </div>
      {c.failures.length > 0 && (
        <section className={card}>
          <h2 className="font-display text-base font-semibold">Posts that could not be published</h2>
          <ul className="mt-2 divide-y divide-slate-200 text-sm dark:divide-slate-800">{c.failures.map((f) => <li key={f.id} className="py-2.5"><p className="break-words font-medium">{f.caption}</p><p className="break-words text-rose-700 dark:text-rose-300">{f.error || 'No reason was recorded.'}</p></li>)}</ul>
        </section>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <form onSubmit={save} className={card}>
          <label htmlFor="owner-notes" className="font-display text-base font-semibold">Your notes</label>
          <p className={`text-xs ${muted}`}>Only you see these. Keep them polite: a customer can have the right to ask for them.</p>
          <textarea id="owner-notes" rows={5} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-3 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-950" />
          <button type="submit" disabled={busy || notes.trim() === c.notes} className={`${main} mt-2`}>{busy ? 'Saving…' : 'Save notes'}</button>
        </form>
        <section className={card}>
          <h2 className="font-display text-base font-semibold">What you did here</h2>
          {c.history.length === 0 && <p className={`mt-2 text-sm ${muted}`}>Nothing yet.</p>}
          <ul className="mt-2 divide-y divide-slate-200 text-sm dark:divide-slate-800">{c.history.map((h) => <li key={h.id} className="py-2"><p className="break-words">{h.what}</p><p className={`text-xs ${muted}`}>{new Date(h.at).toLocaleString()}</p></li>)}</ul>
        </section>
      </div>
    </div>
  );
}
