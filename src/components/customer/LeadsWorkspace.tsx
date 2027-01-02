import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Download, ExternalLink, Plus, RefreshCw, Search, Undo2 } from 'lucide-react';
import { buildCsv } from '../../utils/importExport.ts';
import { STAGE_LABELS, type BoardLead, type LeadBoard as Board, type LeadStage } from '../../utils/leadBoard.ts';
import { cardCls, format, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { LeadAlertCard } from './LeadAlertCard.tsx';
import { daysText, LeadBoard, StageSelect } from './LeadBoard.tsx';
import { LeadDialog, WonDialog } from './LeadDialog.tsx';

interface LeadsWorkspaceProps {
  workspaceId: string;
  brandName: string;
  canEdit: boolean;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => Promise<void>;
  onCopy: (text: string) => Promise<void>;
}

const SOURCES = ['Instagram', 'TikTok', 'LinkedIn', 'Facebook', 'YouTube', 'Web Form', 'Direct'];
const NEW_LEAD = { name: '', email: '', phone: '', leadSource: 'Direct', value: '', nextAction: '' };

export function LeadsWorkspace({ workspaceId, brandName, canEdit, liveRefreshTick, apiCall, notify, onRefresh, onCopy }: LeadsWorkspaceProps) {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState('');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'board' | 'list'>('board');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(NEW_LEAD);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [active, setActive] = useState<BoardLead | null>(null);
  const [winning, setWinning] = useState<BoardLead | null>(null);
  const [wonError, setWonError] = useState('');
  const [moved, setMoved] = useState<{ lead: BoardLead; to: LeadStage; undo: boolean } | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const mine = ++request.current;
    try {
      const data = await apiCall(`/api/customer/leads/board?workspaceId=${encodeURIComponent(workspaceId)}&search=${encodeURIComponent(search)}`);
      if (mine !== request.current) return; // A newer answer is on its way.
      setBoard(data);
      setError('');
    } catch (err) {
      if (mine === request.current) setError(err instanceof Error ? err.message : 'Could not load your leads.');
    }
  }, [apiCall, workspaceId, search]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);
  useEffect(() => {
    const wait = setTimeout(() => setSearch(typed.trim()), 250);
    return () => clearTimeout(wait);
  }, [typed]);

  const changed = async () => {
    await Promise.all([load(), onRefresh()]);
  };

  const patchStage = async (lead: BoardLead, to: LeadStage, undo = true) => {
    setBusyId(lead.id);
    request.current++; // An answer from before the move would put the card back.
    const before = board;
    // Show it at once. The numbers follow with the answer of the server.
    setBoard((b) => b && { ...b, stages: b.stages.map((s) => (s.stage === lead.pipelineStage ? { ...s, count: s.count - 1, matches: s.matches - 1, leads: s.leads.filter((l) => l.id !== lead.id) } : s.stage === to ? { ...s, count: s.count + 1, matches: s.matches + 1, leads: [{ ...lead, pipelineStage: to, daysInStage: 0 }, ...s.leads] } : s)) });
    try {
      await apiCall(`/api/customer/leads/${lead.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId, pipelineStage: to }) });
      setMoved({ lead, to, undo });
      await changed();
    } catch (err) {
      setBoard(before);
      setMoved(null);
      notify(err instanceof Error ? err.message : 'Could not move the lead.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const move = (lead: BoardLead, to: LeadStage) => {
    if (to === lead.pipelineStage) return;
    if (to === 'won' && !lead.hasSale) setWinning(lead);
    else void patchStage(lead, to);
  };

  const win = async (lead: BoardLead, amountUsd: number | null) => {
    if (amountUsd === null) {
      setWinning(null);
      if (lead.pipelineStage !== 'won') await patchStage(lead, 'won');
      return;
    }
    setBusyId(lead.id);
    setWonError('');
    try {
      await apiCall(`/api/customer/leads/${lead.id}/convert-to-revenue`, { method: 'POST', body: JSON.stringify({ workspaceId, revenueUsd: amountUsd }) });
      setWinning(null);
      setMoved(null);
      notify(`${lead.name} is won. ${format(amountUsd, 'usd')} recorded.`, 'success');
      await changed();
    } catch (err) {
      setWonError(err instanceof Error ? err.message : 'Could not record the sale.');
    } finally {
      setBusyId(null);
    }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('new');
    try {
      const { value, ...lead } = form;
      await apiCall('/api/customer/leads', { method: 'POST', body: JSON.stringify({ workspaceId, ...lead, name: lead.name.trim(), monthlyValueUsd: Number(value || 0) }) });
      setForm(NEW_LEAD);
      setAdding(false);
      setTyped('');
      notify(`${lead.name.trim()} was added.`, 'success');
      await changed();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not add the lead.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const exportCsv = async () => {
    try {
      const all = (await apiCall(`/api/customer/leads/board?workspaceId=${encodeURIComponent(workspaceId)}&all=1`)) as Board;
      const csv = buildCsv(
        ['name', 'email', 'phone', 'leadSource', 'pipelineStage', 'monthlyValueUsd', 'nextAction', 'notes'],
        all.stages.flatMap((s) => s.leads).map((l) => [l.name, l.email, l.phone, l.leadSource, l.pipelineStage, l.monthlyValueUsd, l.nextAction, l.notes]),
      );
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(brandName || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-leads.csv`;
      a.click();
      URL.revokeObjectURL(url);
      notify(`${all.summary.total} leads downloaded.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not make the file.', 'error');
    }
  };

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">Leads Inbox</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Everyone who asked about your business, and how close they are to buying.</p>
      </div>
      {board && (
        <div className="flex flex-wrap gap-2">
          {board.summary.total > 0 && <button type="button" onClick={() => void exportCsv()} className={`${secondaryBtnCls} min-h-10`}><Download className="h-3.5 w-3.5" /> Export</button>}
          {canEdit && <button type="button" aria-expanded={adding} onClick={() => setAdding(!adding)} className={`${primaryBtnCls} min-h-10`}><Plus className="h-4 w-4" /> Add lead</button>}
        </div>
      )}
    </div>
  );
  if (!board) {
    return (
      <div className="space-y-5">
        {header}
        {error ? (
          <div role="alert" className={`${cardCls} space-y-3 text-center`}>
            <p className="text-sm">{error}</p>
            <button type="button" onClick={() => void load()} className={secondaryBtnCls}><RefreshCw className="h-3.5 w-3.5" /> Try again</button>
          </div>
        ) : (
          <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>Loading your leads…</div>
        )}
      </div>
    );
  }

  const { summary } = board;
  const none = summary.total === 0;
  const listed = board.stages.flatMap((s) => s.leads);
  const matches = board.stages.reduce((n, s) => n + s.matches, 0);
  const formUrl = `${window.location.origin}/?leadForm=${encodeURIComponent(workspaceId)}`;
  const field = (key: keyof typeof NEW_LEAD) => ({ value: form[key], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [key]: e.target.value }) });
  const stats = [
    { area: 'customers', label: 'Not answered yet', value: String(summary.waiting), note: summary.longestWaitDays === null ? 'Nobody is waiting' : summary.longestWaitDays === 0 ? 'All came in today' : `Longest wait: ${summary.longestWaitDays} ${summary.longestWaitDays === 1 ? 'day' : 'days'}` },
    { area: 'content', label: 'Open leads', value: summary.open.toLocaleString('en-US'), note: 'New to Negotiating' },
    { area: 'sales', label: 'Expected value', value: summary.openWithValue === 0 ? '—' : format(Math.round(summary.openValueUsd), 'usd'), note: summary.openWithValue === 0 ? 'No value written yet' : `Estimate, from ${summary.openWithValue} of ${summary.open} open leads` },
    { area: 'home', label: 'Without a next step', value: String(summary.noNextStep), note: 'Open a lead to plan one' },
  ];
  const ways = (
    <div className={`grid grid-cols-1 gap-4 ${canEdit ? 'xl:grid-cols-2' : ''}`}>
      <section aria-label="Your lead form" className={`${cardCls} flex flex-col justify-between gap-3`}>
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold">Your lead form</h2>
          <p className={`mt-0.5 ${mutedCls}`}>Share this link. Everyone who fills in the form appears here.</p>
          <p className="mt-2 truncate font-mono text-xs">{formUrl}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void onCopy(formUrl)} className={`${secondaryBtnCls} min-h-10`}><Copy className="h-3.5 w-3.5" /> Copy link</button>
          <a href={formUrl} target="_blank" rel="noreferrer" className={`${secondaryBtnCls} min-h-10`}><ExternalLink className="h-3.5 w-3.5" /> Open form</a>
        </div>
      </section>
      {canEdit && <LeadAlertCard workspaceId={workspaceId} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} classes={{ card: cardCls, primary: primaryBtnCls, secondary: secondaryBtnCls }} />}
    </div>
  );

  return (
    <div className="space-y-5">
      {header}
      {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">Could not refresh: {error}</p>}

      {adding && (
        <form aria-label="Add a lead" onSubmit={(e) => void add(e)} className={`${cardCls} grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-3`}>
          <label className={mutedCls}>Name<input autoFocus required maxLength={120} {...field('name')} className={`${inputCls} mt-1`} /></label>
          <label className={mutedCls}>Email<input type="email" maxLength={160} {...field('email')} className={`${inputCls} mt-1`} /></label>
          <label className={mutedCls}>Phone<input type="tel" maxLength={40} {...field('phone')} className={`${inputCls} mt-1`} /></label>
          <label className={mutedCls}>Where from<select {...field('leadSource')} className={`${inputCls} mt-1`}>{SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
          <label className={mutedCls}>Expected value in $<input type="number" inputMode="decimal" min={0} step="any" {...field('value')} className={`${inputCls} mt-1`} /></label>
          <label className={mutedCls}>Next step<input maxLength={160} {...field('nextAction')} className={`${inputCls} mt-1`} /></label>
          <div className="flex gap-2 sm:col-span-2 lg:col-span-3">
            <button type="submit" disabled={busyId !== null || !form.name.trim()} className={`${primaryBtnCls} min-h-10`}>Save lead</button>
            <button type="button" onClick={() => setAdding(false)} className={`${secondaryBtnCls} min-h-10`}>Cancel</button>
          </div>
        </form>
      )}

      {none ? (
        <>
          <div className={`${cardCls} text-center`}>
            <p className="text-base font-semibold">No leads yet</p>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Share your form, or add somebody who already asked you.</p>
          </div>
          {ways}
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            {stats.map((s) => (
              <div key={s.label} data-area={s.area} className="stat p-4 sm:p-5">
                <p className="text-sm font-semibold">{s.label}</p>
                <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums">{s.value}</p>
                <p className="mt-1 text-xs">{s.note}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="relative min-w-48 flex-1 sm:max-w-sm">
              <span className="sr-only">Search leads</span>
              <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 opacity-60" />
              <input type="search" maxLength={100} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Name, email, note…" className={`${inputCls} min-h-11 !ps-9`} />
            </label>
            <div role="group" aria-label="Way to show" className="panel flex gap-1 !rounded-xl p-1">
              {(['board', 'list'] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`min-h-9 cursor-pointer rounded-lg px-3 text-[13px] font-semibold ${view === v ? 'seg-on' : ''}`}>{v === 'board' ? 'Board' : 'List'}</button>)}
            </div>
            {search && <p role="status" className="text-sm">{matches === 0 ? 'Nobody found' : `${matches} found`}</p>}
          </div>

          {moved && (
            <div role="status" className={`${cardCls} flex flex-wrap items-center justify-between gap-3 !py-3 text-sm`}>
              <span><strong>{moved.lead.name}</strong> is now in {STAGE_LABELS[moved.to]}.{moved.lead.hasSale && moved.to !== 'won' && ' The recorded sale stays. You can remove it in Business Review.'}</span>
              {moved.undo && <button type="button" disabled={busyId !== null} onClick={() => void patchStage({ ...moved.lead, pipelineStage: moved.to }, moved.lead.pipelineStage, false)} className={`${secondaryBtnCls} min-h-10`}><Undo2 className="h-3.5 w-3.5" /> Undo</button>}
            </div>
          )}

          {view === 'board' ? (
            <LeadBoard board={board} canEdit={canEdit} searching={search !== ''} busyId={busyId} onMove={move} onOpen={setActive} />
          ) : (
            <div className="panel overflow-x-auto">
              <table className="w-full text-start text-sm">
                <thead className={mutedCls}><tr>{['Name', 'Contact', 'From', 'Stage', 'Next step'].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}<th className="px-4 py-3 text-end font-medium">Expected value</th></tr></thead>
                <tbody>
                  {listed.map((l) => (
                    <tr key={l.id} className="border-t border-slate-400/40">
                      <td className="px-4 py-2.5"><button type="button" onClick={() => setActive(l)} className="cursor-pointer text-start font-semibold hover:underline">{l.name}</button><span className={`block whitespace-nowrap ${mutedCls}`}>{daysText(l)}</span></td>
                      <td className="px-4 py-2.5 text-xs"><span className="block">{l.email || '—'}</span>{l.phone}</td>
                      <td className="px-4 py-2.5 text-xs whitespace-nowrap">{l.fromShop ? 'Online shop' : l.leadSource}</td>
                      <td className="px-4 py-2.5">{canEdit ? <StageSelect lead={l} disabled={busyId !== null} onMove={move} /> : STAGE_LABELS[l.pipelineStage]}</td>
                      <td className="max-w-56 truncate px-4 py-2.5 text-xs">{l.nextAction || '—'}</td>
                      <td className="px-4 py-2.5 text-end tabular-nums">{l.monthlyValueUsd > 0 ? format(l.monthlyValueUsd, 'usd') : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {matches > listed.length && <p className={`p-4 ${mutedCls}`}>Showing {listed.length} of {matches}. Search to find the others.</p>}
            </div>
          )}
          {ways}
        </>
      )}

      {active && <LeadDialog key={active.id} workspaceId={workspaceId} lead={active} canEdit={canEdit} apiCall={apiCall} notify={notify} onCopy={onCopy} onClose={() => setActive(null)} onChanged={changed} onWin={setWinning} />}
      {winning && <WonDialog lead={winning} busy={busyId !== null} error={wonError} onClose={() => { setWinning(null); setWonError(''); }} onWon={(amount) => void win(winning, amount)} />}
    </div>
  );
}
