import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Link2, Trash2 } from 'lucide-react';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';

interface LinkRow {
  id: string;
  name: string;
  canApprove: boolean;
  aiChanges: boolean;
  expiresAt: string;
  lastOpenedAt: string | null;
}
interface ReviewLinksProps {
  workspaceId: string;
  /** The address links start with: the agency's own, if it has one. */
  linkBase: string;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onCopy: (text: string) => Promise<void>;
}
export const whatsApp = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

/** A link for one person outside. We know who answered, and it can be stopped alone. */
export function ReviewLinks({ workspaceId, linkBase, apiCall, notify, onCopy }: ReviewLinksProps) {
  const [links, setLinks] = useState<LinkRow[] | null>(null);
  const [name, setName] = useState('');
  const [days, setDays] = useState('30');
  const [canApprove, setCanApprove] = useState(true);
  const [aiChanges, setAiChanges] = useState(false);
  const [made, setMade] = useState<{ name: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => setLinks((await apiCall(`/api/customer/review-links?workspaceId=${encodeURIComponent(workspaceId)}`)).links), [apiCall, workspaceId]);
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy(false);
    }
  }, [load, notify]);
  useEffect(() => {
    void run(async () => undefined);
  }, [run]);

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await apiCall('/api/customer/review-links', { method: 'POST', body: JSON.stringify({ workspaceId, name: name.trim(), days: Number(days), canApprove, aiChanges }) });
      setMade({ name: name.trim(), url: `${linkBase}/?approveBoard=${encodeURIComponent(r.token)}` });
      setName('');
    });
  };

  return (
    <section className={`${cardCls} space-y-4`}>
      <div>
        <h2 className="font-display text-base font-semibold">Personal links for clients</h2>
        <p className={mutedCls}>Your client opens the link and approves posts or asks for changes. No account needed. They see only the posts you sent for review and the approved ones, and the history shows who answered.</p>
      </div>
      {made && (
        <div role="status" className="space-y-2 rounded-xl border border-orange-500/60 p-3">
          <p className="text-sm font-semibold">Send this link to {made.name}</p>
          <p className="break-all font-mono text-xs">{made.url}</p>
          <p className={mutedCls}>It is shown only now. Everyone who has it can use it, so send it only to this person.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void onCopy(made.url)} className={primaryBtnCls}><Copy className="h-3.5 w-3.5" /> Copy link</button>
            <a href={whatsApp(made.url)} target="_blank" rel="noreferrer" className={secondaryBtnCls}>Send with WhatsApp</a>
            <button type="button" onClick={() => setMade(null)} className={secondaryBtnCls}>Done</button>
          </div>
        </div>
      )}
      {links && links.length > 0 && (
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {links.map((l) => {
            const over = new Date(l.expiresAt) <= new Date();
            return (
              <li key={l.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{l.name}</p>
                  <p className={mutedCls}>{over ? 'Expired' : `Works until ${new Date(l.expiresAt).toLocaleDateString()}`} · {l.canApprove ? 'May approve' : 'May only comment'} · {l.aiChanges ? 'May change with AI' : 'Without AI'} · {l.lastOpenedAt ? `Opened ${new Date(l.lastOpenedAt).toLocaleString()}` : 'Not opened yet'}</p>
                </div>
                <button type="button" disabled={busy} aria-label={`Stop the link of ${l.name}`} onClick={() => { if (window.confirm(`Stop the link of ${l.name}? It no longer opens.`)) void run(() => apiCall(`/api/customer/review-links/${l.id}?workspaceId=${encodeURIComponent(workspaceId)}`, { method: 'DELETE' })); }} className="cursor-pointer p-2 text-slate-500 hover:text-rose-500"><Trash2 className="h-4 w-4" /></button>
              </li>
            );
          })}
        </ul>
      )}
      <form onSubmit={add} className="space-y-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
          <input aria-label="Name of this person" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name of this person" className={inputCls} />
          <select aria-label="How long it works" value={days} onChange={(e) => setDays(e.target.value)} className={inputCls}>
            <option value="7">For 7 days</option>
            <option value="30">For 30 days</option>
            <option value="90">For 90 days</option>
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={canApprove} onChange={(e) => setCanApprove(e.target.checked)} className="h-4 w-4" /> May approve. Without this, they can only comment and ask for changes.</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={aiChanges} onChange={(e) => setAiChanges(e.target.checked)} className="h-4 w-4" /> May change texts and pictures with AI. It uses your AI credits: 4 for each change, 5 changes a day for each post.</label>
        <button type="submit" disabled={busy || !name.trim()} className={primaryBtnCls}><Link2 className="h-3.5 w-3.5" /> Create link</button>
      </form>
    </section>
  );
}
