import React, { useEffect, useState } from 'react';
import { onReturnMessage, openInNewTab } from '../../lib/returnChannel.ts';
import type { MetaAccount, MetaStatus } from '../../services/metaAccounts.ts';
import { dateLocale } from '../../i18n/index.ts';
import { inputCls, mutedCls } from './growthUi.ts';

interface MetaConnectionProps {
  workspaceId: string;
  meta: MetaStatus;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => Promise<void>;
}
interface PageChoice {
  id: string;
  name: string;
  instagram: string | null;
}

/** One Facebook Page, and the Instagram business account that is linked to it at Facebook. */
export function MetaConnection({ workspaceId, meta, apiCall, notify, onRefresh }: MetaConnectionProps) {
  const [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState<PageChoice[] | null>(null);
  const [pageId, setPageId] = useState('');
  const accounts = [['Facebook', meta.facebook], ['Instagram', meta.instagram]].filter((x): x is [string, MetaAccount] => x[1] !== null);
  const connected = accounts.length > 0;
  const expired = accounts.some(([, a]) => !a.live);

  const post = (path: string, body: object = {}) => apiCall(`/api/customer/meta/${path}`, { method: 'POST', body: JSON.stringify({ workspaceId, ...body }) });
  const finish = async (res: { connected?: { facebook: string | null; instagram: string | null }; choose?: PageChoice[] }) => {
    if (res.choose) {
      setChoices(res.choose);
      setPageId(res.choose[0].id);
      return;
    }
    setChoices(null);
    notify(res.connected!.instagram ? 'Facebook and Instagram are connected.' : 'Facebook is connected. No Instagram business account is linked to this Page.', 'success');
    await onRefresh();
  };
  const run = async (fn: () => Promise<void>, problem: string) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      notify(err instanceof Error ? err.message : problem, 'error');
    } finally {
      setBusy(false);
    }
  };

  useEffect(
    () =>
      onReturnMessage((msg) => {
        if (msg.type !== 'meta') return;
        if (msg.error) notify('Facebook was not connected.', 'info');
        else void run(async () => finish(await post('complete', { code: msg.code, state: msg.state })), 'Could not connect Facebook.');
      }),
    [apiCall, notify, onRefresh, workspaceId],
  );

  const connect = () => void run(() => openInNewTab(async () => (await post('start')).url as string), 'Could not start the Facebook connection.');
  const choose = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => finish(await post('choose', { pageId })), 'Could not connect Facebook.');
  };
  const disconnect = () => {
    if (!window.confirm('Disconnect Facebook and Instagram? Planned posts will not be published there, and new comments and messages no longer arrive.')) return;
    void run(async () => {
      await apiCall(`/api/customer/meta?workspaceId=${encodeURIComponent(workspaceId)}`, { method: 'DELETE' });
      notify('Facebook and Instagram are disconnected.', 'success');
      await onRefresh();
    }, 'Could not disconnect Facebook.');
  };
  const day = (iso: string) => new Date(iso).toLocaleDateString(dateLocale(), { dateStyle: 'medium' });

  return (
    <section aria-label="Facebook and Instagram" className="panel p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="font-display text-sm font-semibold">Facebook and Instagram</h2>
          {connected ? (
            <ul className={`mt-1 space-y-0.5 ${mutedCls}`}>
              {accounts.map(([name, a]) => (
                <li key={name}>
                  <span>{name}</span>{': '}<strong dir="auto">{a.displayName}</strong>{' · '}
                  <span>{!a.live ? 'Access has ended. Connect again.' : a.readsMessages ? 'Publishes posts and receives comments and messages' : 'Publishes posts'}</span>
                </li>
              ))}
              {!meta.instagram && <li>No Instagram business account is linked to this Page.</li>}
              {!expired && <li><span>Connect again before</span> <span dir="auto">{day(accounts[0][1].expiresAt)}</span></li>}
            </ul>
          ) : (
            <p className={`mt-0.5 ${mutedCls}`}>
              {meta.available
                ? 'Connect your Facebook Page, and the Instagram business account linked to it. Approved posts then go out at the time you choose.'
                : 'Facebook and Instagram publishing is not available on this server yet. You can still copy posts and share them yourself.'}
            </p>
          )}
        </div>
        {meta.available && (!connected || expired) && !choices && (
          <button type="button" disabled={busy} onClick={connect} className="btn-main disabled:opacity-50 px-3.5 py-1.5 text-xs font-semibold cursor-pointer">{connected ? 'Connect again' : 'Connect Facebook and Instagram'}</button>
        )}
        {connected && <button type="button" disabled={busy} onClick={disconnect} className="text-xs font-medium text-slate-500 hover:underline cursor-pointer">Disconnect</button>}
      </div>
      {choices && (
        <form onSubmit={choose} className="flex flex-wrap items-end gap-3">
          <label className="block min-w-0 flex-1 basis-64 text-sm font-semibold">
            Which Page belongs to this business?
            <select value={pageId} onChange={(e) => setPageId(e.target.value)} className={`${inputCls} mt-1.5 font-normal`}>
              {choices.map((c) => <option key={c.id} value={c.id}>{[c.name, c.instagram].filter(Boolean).join(' · ')}</option>)}
            </select>
          </label>
          <button type="submit" disabled={busy} className="btn-main disabled:opacity-50 px-3.5 py-2 text-xs font-semibold cursor-pointer">{busy ? 'One moment…' : 'Use this Page'}</button>
        </form>
      )}
    </section>
  );
}
