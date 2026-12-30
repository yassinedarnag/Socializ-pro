import React, { useEffect, useState } from 'react';
import { onReturnMessage, openInNewTab } from '../../lib/returnChannel.ts';

export interface LinkedInStatus {
  available: boolean;
  connected: boolean;
  displayName: string | null;
  expiresAt: string | null;
}

interface LinkedInConnectionProps {
  workspaceId: string;
  linkedin: LinkedInStatus;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => Promise<void>;
}

export function LinkedInConnection({ workspaceId, linkedin, apiCall, notify, onRefresh }: LinkedInConnectionProps) {
  const [busy, setBusy] = useState(false);

  useEffect(
    () =>
      onReturnMessage((msg) => {
        if (msg.type !== 'linkedin') return;
        if (msg.error) {
          notify('LinkedIn was not connected.', 'info');
          return;
        }
        apiCall('/api/customer/linkedin/complete', {
          method: 'POST',
          body: JSON.stringify({ workspaceId, code: msg.code, state: msg.state }),
        })
          .then(async (res) => {
            notify(`LinkedIn connected as ${res.displayName}.`, 'success');
            await onRefresh();
          })
          .catch((err) => notify(err instanceof Error ? err.message : 'Could not connect LinkedIn.', 'error'));
      }),
    [apiCall, notify, onRefresh, workspaceId],
  );

  const connect = async () => {
    setBusy(true);
    try {
      await openInNewTab(async () => {
        const res = await apiCall('/api/customer/linkedin/start', { method: 'POST', body: JSON.stringify({ workspaceId }) });
        return res.url as string;
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not start the LinkedIn connection.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm('Disconnect LinkedIn? Scheduled LinkedIn posts will not be published.')) return;
    setBusy(true);
    try {
      await apiCall(`/api/customer/linkedin?workspaceId=${encodeURIComponent(workspaceId)}`, { method: 'DELETE' });
      notify('LinkedIn disconnected.', 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not disconnect LinkedIn.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const text = linkedin.connected
    ? `Connected as ${linkedin.displayName}. Approved posts publish around 09:00 UTC on their date. Reconnect by ${(linkedin.expiresAt ?? '').slice(0, 10)}.`
    : linkedin.displayName
      ? 'Access has expired. Reconnect to keep publishing.'
      : linkedin.available
        ? 'Connect your profile to publish approved LinkedIn posts automatically.'
        : 'LinkedIn publishing is not available on this server yet. You can still copy posts and share them yourself.';

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="font-display text-sm font-semibold">LinkedIn</h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{text}</p>
      </div>
      {linkedin.available && !linkedin.connected && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void connect()}
          className="rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-50 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
        >
          {linkedin.displayName ? 'Reconnect LinkedIn' : 'Connect LinkedIn'}
        </button>
      )}
      {linkedin.connected && (
        <button type="button" disabled={busy} onClick={() => void disconnect()} className="text-xs font-medium text-slate-500 hover:underline cursor-pointer">
          Disconnect
        </button>
      )}
    </div>
  );
}
