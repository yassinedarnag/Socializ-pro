import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Gift, Mail, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import type { Finding, Section } from '../../utils/businessIntelligence.ts';
import { MAX_REWARDS, QUIET_AFTER_DAYS, type CustomerRhythm, type RetentionMonth, type Reward } from '../../utils/loyalty.ts';
import { cardCls, format, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { SuggestionList } from './SuggestionList.tsx';

interface Program {
  enabled: boolean;
  pointsPerUsd: number;
  startedOn: string;
  rewards: Reward[];
}
interface Member {
  id: string;
  name: string;
  rhythm: CustomerRhythm | null;
  points: number;
  canClaim: boolean;
}
interface LoyaltyData {
  period: string;
  program: Program | null;
  month: RetentionMonth;
  customers: number;
  cameBack: number;
  late: number;
  canClaim: number;
  openPoints: number;
  rewards: { givenThisMonth: number; costThisMonthUsd: number | null; people: number; boughtAgain: number };
  members: Member[];
  totalMembers: number;
  suggestions: Finding[];
}
interface Entry {
  id: string;
  kind: string;
  points: number;
  label: string;
  createdAt: string;
  soldOn: string | null;
  amountUsd: number | null;
}
/** Form fields are text while someone types. */
interface ProgramForm {
  pointsPerUsd: string;
  startedOn: string;
  rewards: Array<{ id: string; name: string; points: string; costUsd: string }>;
}
interface LoyaltyWorkspaceProps {
  workspaceId: string;
  role: CustomerRole;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onCopy: (text: string) => Promise<void>;
  onOpenSection: (section: Section) => void;
}

const newRewardId = () => `rwd-${crypto.randomUUID().slice(0, 13)}`;
const toForm = (p: Program | null): ProgramForm =>
  p
    ? { pointsPerUsd: String(p.pointsPerUsd), startedOn: p.startedOn, rewards: p.rewards.map((r) => ({ id: r.id, name: r.name, points: String(r.points), costUsd: r.costUsd === null ? '' : String(r.costUsd) })) }
    : { pointsPerUsd: '1', startedOn: new Date().toISOString().slice(0, 10), rewards: [{ id: newRewardId(), name: '', points: '100', costUsd: '' }] };
const FILTERS = { all: 'Everyone', late: 'Late', claim: 'Can claim a reward', returning: 'Bought more than once' } as const;
type Filter = keyof typeof FILTERS;

const rhythmText = (r: CustomerRhythm | null) => {
  if (!r) return 'No recorded sale';
  const last = `last bought ${r.daysSince === 0 ? 'today' : `${r.daysSince} ${r.daysSince === 1 ? 'day' : 'days'} ago`}`;
  return `${r.purchases} ${r.purchases === 1 ? 'purchase' : 'purchases'}, ${last}${r.usualGapDays === null ? '' : `, usually every ${r.usualGapDays} days`}`;
};
const entryText = (e: Entry) =>
  ({
    earn: `Sale of ${format(e.amountUsd, 'usd')} on ${e.soldOn}`,
    refund: `Refund of ${format(e.amountUsd, 'usd')} on ${e.soldOn}`,
    void: `Removed: ${format(e.amountUsd, 'usd')} on ${e.soldOn}`,
    redeem: `Reward: ${e.label}`,
    adjust: `Changed by hand: ${e.label}`,
  })[e.kind] ?? e.kind;

export function LoyaltyWorkspace({ workspaceId, role, liveRefreshTick, apiCall, notify, onCopy, onOpenSection }: LoyaltyWorkspaceProps) {
  const [data, setData] = useState<LoyaltyData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<ProgramForm | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [change, setChange] = useState({ points: '', note: '' });
  const [explained, setExplained] = useState<{ text: string; source: string } | null>(null);
  const mayGive = roleCan(role, 'leads');

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await apiCall(`/api/customer/loyalty?workspaceId=${encodeURIComponent(workspaceId)}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your customers.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);

  const points = data?.members.find((m) => m.id === openId)?.points;
  useEffect(() => {
    if (!openId) return;
    let active = true;
    apiCall(`/api/customer/loyalty/members/${openId}?workspaceId=${encodeURIComponent(workspaceId)}`).then(
      (res) => active && setEntries(res.entries),
      (err) => active && notify(err instanceof Error ? err.message : 'Could not load the points.', 'error'),
    );
    return () => {
      active = false;
    };
  }, [apiCall, notify, openId, points, workspaceId]);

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
      <h1 className="font-display text-2xl font-bold tracking-tight">Loyalty</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">See who comes back, who is late, and thank them with rewards.</p>
    </div>
  );
  if (!data) {
    return (
      <div className="space-y-5">
        {header}
        {error ? (
          <div role="alert" className={`${cardCls} text-center space-y-3`}>
            <p className="text-sm">{error}</p>
            <button type="button" onClick={() => void load()} className={secondaryBtnCls}>
              <RefreshCw className="h-3.5 w-3.5" /> Try again
            </button>
          </div>
        ) : (
          <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>Loading your customers…</div>
        )}
      </div>
    );
  }

  const { program } = data;
  const running = program?.enabled === true;
  const saveProgram = (body: object, done: string) =>
    run(async () => {
      await send('/api/customer/loyalty/program', 'PUT', body);
      setForm(null);
      notify(done, 'success');
      await load();
    });
  const submitProgram = (e: React.FormEvent) => {
    e.preventDefault();
    void saveProgram({ enabled: true, pointsPerUsd: Number(form!.pointsPerUsd), startedOn: form!.startedOn, rewards: form!.rewards.map((r) => ({ ...r, points: Number(r.points), costUsd: r.costUsd === '' ? null : Number(r.costUsd) })) }, 'Points program saved.');
  };
  const turnOff = () => {
    if (window.confirm('Turn off the points program? Nobody earns or uses points until you turn it on again. Points are kept.')) void saveProgram({ ...program, enabled: false }, 'Points program is off.');
  };
  const setReward = (id: string, patch: object) => setForm((f) => f && { ...f, rewards: f.rewards.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  const give = (m: Member, r: Reward) => {
    if (!window.confirm(`Give ${m.name} "${r.name}" for ${r.points} points?`)) return;
    const requestId = crypto.randomUUID();
    void run(async () => {
      await send(`/api/customer/loyalty/members/${m.id}/redeem`, 'POST', { rewardId: r.id, points: r.points, requestId });
      notify(`${m.name} got "${r.name}".`, 'success');
      await load();
    });
  };
  const adjust = (e: React.FormEvent, m: Member) => {
    e.preventDefault();
    const requestId = crypto.randomUUID();
    void run(async () => {
      await send(`/api/customer/loyalty/members/${m.id}/adjust`, 'POST', { points: Number(change.points), note: change.note, requestId });
      setChange({ points: '', note: '' });
      notify('Points changed.', 'success');
      await load();
    });
  };
  const copyCard = (m: Member, renew = false) => {
    if (renew && !window.confirm('Make a new link? The old one stops working.')) return;
    void run(async () => {
      const { path } = await send(`/api/customer/loyalty/members/${m.id}/card`, 'POST', { renew });
      await onCopy(`${window.location.origin}${path}`);
    });
  };
  const explain = () => run(async () => setExplained(await send('/api/customer/loyalty/explain', 'POST')));
  const toggle = (id: string) => {
    setEntries(null);
    setChange({ points: '', note: '' });
    setOpenId(openId === id ? null : id);
  };

  const shown = data.members.filter(
    (m) =>
      m.name.toLowerCase().includes(search.trim().toLowerCase()) &&
      { all: true, late: m.rhythm?.status === 'late', claim: m.canClaim, returning: (m.rhythm?.purchases ?? 0) >= 2 }[filter],
  );
  const facts: Array<[string, string]> = [
    ['Customers who bought more than once', data.customers > 0 ? `${data.cameBack} of ${data.customers}` : '—'],
    ['Late now', data.customers > 0 ? String(data.late) : '—'],
    [`Came back in ${data.period}`, data.customers > 0 ? `${data.month.returning} of ${data.month.buyers} buyers` : '—'],
    [`Sales to returning customers in ${data.period}`, data.customers > 0 ? format(data.month.returningRevenueUsd, 'usd') : '—'],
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
        <p className={mutedCls}>
          Actual numbers from your recorded sales.
          {data.month.unlinkedSales > 0 && ` ${data.month.unlinkedSales} ${data.month.unlinkedSales === 1 ? 'sale' : 'sales'} this month ${data.month.unlinkedSales === 1 ? 'has' : 'have'} no customer, so we cannot tell who bought.`}{' '}
          “Late” means away for more than twice their usual time. With fewer than 3 purchases, it means over {QUIET_AFTER_DAYS} days.
        </p>
        {roleCan(role, 'results') && data.customers > 0 && (
          <button type="button" disabled={busy} onClick={() => void explain()} className={secondaryBtnCls}>
            <Sparkles className="h-3.5 w-3.5" /> Explain this (2 AI credits)
          </button>
        )}
        {explained && (
          <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-1">
            <p className="whitespace-pre-line text-sm">{explained.text}</p>
            <p className={mutedCls}>{explained.source === 'ai' ? 'Written by AI from the numbers above.' : 'Built from your records. AI text is not available right now.'}</p>
          </div>
        )}
      </section>
      <SuggestionList workspaceId={workspaceId} suggestions={data.suggestions} canDecide={roleCan(role, 'results')} apiCall={apiCall} notify={notify} onChanged={load} onOpenSection={onOpenSection} />

      <section aria-label="Points program" className={`${cardCls} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-semibold">Points program</h2>
          {!form && roleCan(role, 'settings') && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setForm(toForm(program))} className={running ? secondaryBtnCls : primaryBtnCls}>
                {running ? 'Change' : program ? 'Turn on again' : 'Set up'}
              </button>
              {running && <button type="button" disabled={busy} onClick={turnOff} className={secondaryBtnCls}>Turn off</button>}
            </div>
          )}
        </div>
        {form ? (
          <form onSubmit={submitProgram} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className={`block ${mutedCls}`}>
                Points for each $1
                <input type="number" required min={0.01} max={100} step="any" value={form.pointsPerUsd} onChange={(e) => setForm({ ...form, pointsPerUsd: e.target.value })} className={`${inputCls} mt-1`} />
              </label>
              <label className={`block ${mutedCls}`}>
                Count sales from
                <input type="date" required max={new Date().toISOString().slice(0, 10)} value={form.startedOn} onChange={(e) => setForm({ ...form, startedOn: e.target.value })} className={`${inputCls} mt-1`} />
              </label>
            </div>
            {form.rewards.map((r, i) => (
              <fieldset key={r.id} className="grid grid-cols-2 sm:grid-cols-[1fr_7rem_9rem_auto] gap-2 items-end min-w-0">
                <label className={`block col-span-2 sm:col-span-1 ${mutedCls}`}>
                  Reward {i + 1}
                  <input required maxLength={80} value={r.name} placeholder="For example: a free coffee" onChange={(e) => setReward(r.id, { name: e.target.value })} className={`${inputCls} mt-1`} />
                </label>
                <label className={`block ${mutedCls}`}>
                  Points
                  <input type="number" required min={1} max={10_000_000} step={1} value={r.points} onChange={(e) => setReward(r.id, { points: e.target.value })} className={`${inputCls} mt-1`} />
                </label>
                <label className={`block ${mutedCls}`}>
                  Costs you, in $
                  <input type="number" min={0} step="any" value={r.costUsd} placeholder="Optional" onChange={(e) => setReward(r.id, { costUsd: e.target.value })} className={`${inputCls} mt-1`} />
                </label>
                {form.rewards.length > 1 && (
                  <button type="button" aria-label={`Remove reward ${i + 1}`} onClick={() => setForm({ ...form, rewards: form.rewards.filter((x) => x.id !== r.id) })} className="p-2 text-slate-400 hover:text-rose-500 cursor-pointer justify-self-start">
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </fieldset>
            ))}
            {form.rewards.length < MAX_REWARDS && (
              <button type="button" onClick={() => setForm({ ...form, rewards: [...form.rewards, { id: newRewardId(), name: '', points: '', costUsd: '' }] })} className={secondaryBtnCls}>
                <Plus className="h-3.5 w-3.5" /> Add reward
              </button>
            )}
            <p className={mutedCls}>A new rate counts for new sales only. Points people already have stay the same.</p>
            <div className="flex gap-2">
              <button type="submit" disabled={busy} className={primaryBtnCls}>Save program</button>
              <button type="button" onClick={() => setForm(null)} className={secondaryBtnCls}>Cancel</button>
            </div>
          </form>
        ) : !program ? (
          <p className="text-sm text-slate-500">No program yet. Customers earn points from each sale you record for them, and you give them a reward when they have enough.</p>
        ) : (
          <>
            <p className="text-sm">
              {running ? 'On' : 'Off. Points are kept'} · {program.pointsPerUsd} {program.pointsPerUsd === 1 ? 'point' : 'points'} for each $1 · sales from {program.startedOn}
            </p>
            <ul className="flex flex-wrap gap-2 text-sm">
              {program.rewards.map((r) => (
                <li key={r.id} className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5">{r.name} · {r.points.toLocaleString()} points</li>
              ))}
            </ul>
            <p className={mutedCls}>
              {data.openPoints.toLocaleString()} points not used yet. {data.rewards.givenThisMonth} {data.rewards.givenThisMonth === 1 ? 'reward' : 'rewards'} given in {data.period}
              {data.rewards.givenThisMonth > 0 && (data.rewards.costThisMonthUsd === null ? ', cost not known' : `, estimated cost ${format(data.rewards.costThisMonthUsd, 'usd')}`)}.
              {data.rewards.people > 0 && ` ${data.rewards.boughtAgain} of ${data.rewards.people} ${data.rewards.people === 1 ? 'person' : 'people'} bought again on a later day after a reward. That does not prove the reward was the reason.`}
            </p>
          </>
        )}
      </section>

      <section aria-label="Your customers" className={`${cardCls} space-y-3`}>
        <h2 className="font-display text-base font-semibold">Your customers</h2>
        {data.members.length === 0 ? (
          <div className="space-y-3 text-sm text-slate-500">
            <p>No sale is linked to a customer yet. Choose the customer when you record a sale, and they appear here.</p>
            <button type="button" onClick={() => onOpenSection('review')} className={secondaryBtnCls}>Record a sale</button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <input aria-label="Search customers" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputCls} !w-48`} />
              <select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className={`${inputCls} !w-auto`}>
                {(Object.keys(FILTERS) as Filter[]).filter((f) => f !== 'claim' || running).map((f) => <option key={f} value={f}>{FILTERS[f]}</option>)}
              </select>
              {filter === 'claim' && data.canClaim > 0 && (
                <button type="button" onClick={() => onOpenSection('email')} className={secondaryBtnCls}><Mail className="h-3.5 w-3.5" /> Write to them</button>
              )}
            </div>
            {shown.length === 0 && <p className="text-sm text-slate-500">Nobody matches.</p>}
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {shown.map((m) => (
                <li key={m.id} className="py-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium break-words">
                        {m.name}
                        {m.rhythm?.status === 'late' && <span className="ml-2 rounded-full bg-amber-100 dark:bg-amber-900/50 px-2 py-0.5 text-xs text-amber-800 dark:text-amber-200">Late</span>}
                        {m.canClaim && <span className="ml-2 rounded-full bg-emerald-100 dark:bg-emerald-900/50 px-2 py-0.5 text-xs text-emerald-800 dark:text-emerald-200">Reward ready</span>}
                      </p>
                      <p className={mutedCls}>{rhythmText(m.rhythm)}{m.rhythm && ` · ${format(m.rhythm.revenueUsd, 'usd')} in total`}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      {program && <span className="font-mono text-sm tabular-nums">{m.points.toLocaleString()} points</span>}
                      {program && <button type="button" aria-expanded={openId === m.id} aria-label={`${openId === m.id ? 'Close' : 'Open'} ${m.name}`} onClick={() => toggle(m.id)} className={secondaryBtnCls}>{openId === m.id ? 'Close' : 'Points'}</button>}
                    </div>
                  </div>
                  {program && openId === m.id && (
                    <div className="space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                      {running && mayGive && (
                        <>
                          <div className="flex flex-wrap gap-2">
                            {program.rewards.map((r) => (
                              <button key={r.id} type="button" disabled={busy || m.points < r.points} onClick={() => give(m, r)} className={secondaryBtnCls}>
                                <Gift className="h-3.5 w-3.5" /> {r.name} ({r.points.toLocaleString()})
                              </button>
                            ))}
                          </div>
                          <form onSubmit={(e) => adjust(e, m)} className="flex flex-wrap gap-2">
                            <input type="number" required step={1} aria-label="Points to add or take away" placeholder="+ or − points" value={change.points} onChange={(e) => setChange({ ...change, points: e.target.value })} className={`${inputCls} !w-32`} />
                            <input required maxLength={200} aria-label="Reason" placeholder="Reason" value={change.note} onChange={(e) => setChange({ ...change, note: e.target.value })} className={`${inputCls} flex-1 min-w-[8rem]`} />
                            <button type="submit" disabled={busy} className={secondaryBtnCls}>Change points</button>
                          </form>
                          <div className="flex flex-wrap items-center gap-2">
                            <button type="button" disabled={busy} onClick={() => copyCard(m)} className={secondaryBtnCls}><Copy className="h-3.5 w-3.5" /> Copy points card link</button>
                            <button type="button" disabled={busy} onClick={() => copyCard(m, true)} className={secondaryBtnCls}>New link</button>
                            <span className={mutedCls}>Send it only to {m.name}. It shows their first name and points.</span>
                          </div>
                        </>
                      )}
                      {entries === null ? (
                        <p role="status" className={mutedCls}>Loading…</p>
                      ) : entries.length === 0 ? (
                        <p className={mutedCls}>No points yet. Only sales from {program.startedOn} count.</p>
                      ) : (
                        <ul className="space-y-1 text-sm">
                          {entries.map((e) => (
                            <li key={e.id} className="flex justify-between gap-3">
                              <span className="min-w-0 break-words">{entryText(e)}</span>
                              <span className="font-mono tabular-nums whitespace-nowrap">{e.points > 0 ? '+' : ''}{e.points.toLocaleString()}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {data.totalMembers > data.members.length && <p className={mutedCls}>Showing {data.members.length} of {data.totalMembers} customers.</p>}
          </>
        )}
      </section>
    </div>
  );
}
