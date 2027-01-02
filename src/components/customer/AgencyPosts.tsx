import React, { useState } from 'react';
import { AlertTriangle, Check, Send } from 'lucide-react';
import { joinSchedule } from '../../utils/postTime.ts';
import { NETWORKS } from '../../utils/postPreview.ts';
import { useAgency } from './AgencyClients.tsx';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';

interface Result {
  saved: number;
  clients: Array<{ id: string; name: string; caption: string; source: 'same' | 'ai' | 'template'; avoided: string[]; problems: string[] }>;
}
interface AgencyPostsProps {
  workspaceId: string;
  liveRefreshTick: number;
  postsLeft: number;
  creditsLeft: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => Promise<void>;
  onOpenClient: (workspaceId: string) => void;
}

/** One text, or one idea, for several clients. Each gets its own copy and approves it alone. */
export function AgencyPosts({ workspaceId, liveRefreshTick, postsLeft, creditsLeft, apiCall, notify, onRefresh, onOpenClient }: AgencyPostsProps) {
  const { data, error } = useAgency(workspaceId, apiCall, liveRefreshTick);
  const [clientIds, setClientIds] = useState<string[]>([]);
  const [platforms, setPlatforms] = useState<string[]>(['Instagram']);
  const [mode, setMode] = useState<'same' | 'adapt'>('adapt');
  const [text, setText] = useState('');
  const [hashtags, setHashtags] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('10:00');
  const [toClient, setToClient] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const clients = data?.clients ?? [];
  const chosen = clientIds.filter((id) => clients.some((c) => c.id === id));
  const total = chosen.length * platforms.length;
  const toggle = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      setResult(await apiCall('/api/customer/agency/cross-post', { method: 'POST', body: JSON.stringify({ workspaceId, clientIds: chosen, platforms, mode, text: text.trim(), hashtags: mode === 'same' ? hashtags.trim() : '', scheduledFor: joinSchedule(date, time), toClient }) }));
      setText('');
      setHashtags('');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save the posts.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const chip = (on: boolean) => `inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-xl px-3.5 text-[13px] font-semibold ${on ? 'seg-on ring-2 ring-orange-600' : 'day-empty'}`;
  const tick = <Check aria-hidden="true" className="h-3.5 w-3.5" />;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">Post for several clients</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Write once, and each client gets its own copy in its own calendar. Nothing goes out before it is approved there.</p>
      </div>
      {error && <p role="alert" className={`${cardCls} text-sm`}>{error}</p>}
      {data && clients.length === 0 && <p className={`${cardCls} text-sm`}>Add your first client under Agency clients. Then you can write for several at once.</p>}
      {clients.length > 0 && (
        <form onSubmit={(e) => void send(e)} className={`${cardCls} space-y-5`}>
          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <p className="text-sm font-semibold">Clients</p>
              <button type="button" onClick={() => setClientIds(chosen.length === clients.length ? [] : clients.map((c) => c.id))} className="cursor-pointer text-sm font-semibold underline underline-offset-2">{chosen.length === clients.length ? 'None' : 'All'}</button>
            </div>
            <div role="group" aria-label="Clients" className="flex flex-wrap gap-2">
              {clients.map((c) => <button key={c.id} type="button" aria-pressed={chosen.includes(c.id)} onClick={() => setClientIds(toggle(clientIds, c.id))} className={chip(chosen.includes(c.id))}>{chosen.includes(c.id) && tick}{c.businessName}</button>)}
            </div>
          </div>
          <div>
            <p className="mb-2 text-sm font-semibold">Networks</p>
            <div role="group" aria-label="Networks" className="flex flex-wrap gap-2">
              {NETWORKS.map((n) => <button key={n} type="button" aria-pressed={platforms.includes(n)} onClick={() => setPlatforms(toggle(platforms, n))} className={chip(platforms.includes(n))}>{platforms.includes(n) && tick}{n}</button>)}
            </div>
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-semibold">How should it be written?</legend>
            <label className="flex items-start gap-2 text-sm"><input type="radio" name="mode" checked={mode === 'adapt'} onChange={() => setMode('adapt')} className="mt-1 h-4 w-4" /> <span>In the voice and language of each client, from my idea. Uses 4 AI credits for each client. You have {creditsLeft}.</span></label>
            <label className="flex items-start gap-2 text-sm"><input type="radio" name="mode" checked={mode === 'same'} onChange={() => setMode('same')} className="mt-1 h-4 w-4" /> <span>The same text for everyone. Where you write {'{business}'}, the name of the client appears.</span></label>
          </fieldset>
          <label className="block text-sm font-semibold">
            {mode === 'adapt' ? 'Your idea' : 'Text'}
            <textarea required rows={mode === 'adapt' ? 3 : 7} dir="auto" maxLength={mode === 'adapt' ? 400 : 5000} value={text} onChange={(e) => setText(e.target.value)} placeholder={mode === 'adapt' ? 'For example: Open longer on Saturday' : 'For example: {business} is open until 8 on Saturday.'} className={`${inputCls} mt-1.5 font-normal`} />
          </label>
          {mode === 'same' && <label className="block text-sm font-semibold">Hashtags<input dir="auto" maxLength={400} value={hashtags} onChange={(e) => setHashtags(e.target.value)} className={`${inputCls} mt-1.5 font-normal`} /></label>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-sm font-semibold">Day (or later)<input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${inputCls} mt-1.5 font-normal`} /></label>
            <label className="block text-sm font-semibold">Time<input type="time" disabled={!date} required={date !== ''} value={time} onChange={(e) => setTime(e.target.value)} className={`${inputCls} mt-1.5 font-normal disabled:opacity-50`} /></label>
          </div>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={toClient} onChange={(e) => setToClient(e.target.checked)} className="mt-1 h-4 w-4" /> Send to the clients for approval at once. Otherwise they are drafts for your team.</label>
          <p className={mutedCls}>Pictures stay with each client, so add them in the calendar of the client.</p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={busy || total === 0 || !text.trim() || total > postsLeft} className={`${primaryBtnCls} min-h-11`}><Send className="h-4 w-4" /> {busy ? 'Saving…' : `Create ${total} ${total === 1 ? 'post' : 'posts'}`}</button>
            <span className={mutedCls}>{total > postsLeft ? `You have ${postsLeft} posts left this month.` : `${postsLeft} posts left this month`}</span>
          </div>
        </form>
      )}
      {result && (
        <section role="status" className={`${cardCls} space-y-3`}>
          <h2 className="font-display text-base font-semibold">Created: {result.saved}</h2>
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {result.clients.map((c) => (
              <li key={c.id} className="space-y-1.5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{c.name}</p><button type="button" onClick={() => onOpenClient(c.id)} className={secondaryBtnCls}>Open</button></div>
                <p dir="auto" className="line-clamp-4 whitespace-pre-wrap text-sm">{c.caption}</p>
                {c.source !== 'same' && <p className={mutedCls}>{c.source === 'ai' ? 'Written by AI. Check that every fact is true.' : 'From a template, without AI. Make it your own.'}</p>}
                {c.avoided.length > 0 && <p className="flex gap-2 text-sm font-semibold text-rose-700 dark:text-rose-300"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> <span>This client avoids: {c.avoided.join(', ')}. The post stays a draft.</span></p>}
                {c.problems.map((p) => <p key={p} className="flex gap-2 text-sm font-semibold text-rose-700 dark:text-rose-300"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {p}</p>)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
