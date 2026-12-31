import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, XCircle } from 'lucide-react';
import type { LaunchItem, LiveResult } from '../../services/launchCheck.ts';

const MARKS = {
  ready: { Icon: CheckCircle2, color: 'text-emerald-600 dark:text-emerald-400', word: 'Set' },
  look: { Icon: AlertTriangle, color: 'text-amber-600 dark:text-amber-400', word: 'Check' },
  missing: { Icon: XCircle, color: 'text-rose-600 dark:text-rose-400', word: 'Missing' },
} as const;

/** The owner's list of what is still missing before real customers can use the app. */
export function LaunchCheck({ apiCall }: { apiCall: (path: string, init?: RequestInit) => Promise<any> }) {
  const [items, setItems] = useState<LaunchItem[] | null>(null);
  const [live, setLive] = useState<LiveResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setItems((await apiCall('/api/owner/launch-check')).items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the list.');
    }
  }, [apiCall]);
  useEffect(() => void load(), [load]);

  const test = async () => {
    setBusy(true);
    setError('');
    try {
      setLive((await apiCall('/api/owner/launch-check', { method: 'POST' })).results);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The test did not run.');
    } finally {
      setBusy(false);
    }
  };

  const button = 'inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-60';
  const row = (key: string, mark: keyof typeof MARKS, word: string, label: string, note: string) => {
    const { Icon, color } = MARKS[mark];
    return (
      <li key={key} className="flex gap-3 py-2.5">
        <Icon aria-hidden className={`h-4 w-4 mt-0.5 shrink-0 ${color}`} />
        <div className="min-w-0 text-sm">
          <span className="font-medium">{label}</span> <span className={`text-xs ${color}`}>{word}</span>
          <p className="text-slate-500 dark:text-slate-400 break-words">{note}</p>
        </div>
      </li>
    );
  };

  return (
    <section aria-labelledby="launch-check" className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-5">
      <h2 id="launch-check" className="font-display text-base font-semibold">Ready to launch?</h2>
      <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">These are the settings of this server. The steps are in docs/GO_LIVE.md.</p>
      {!items && !error && <p className="mt-4 text-sm text-slate-500">Loading…</p>}
      {items && (
        <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
          {items.map((i) => row(i.key, i.status, MARKS[i.status].word, i.label, i.note))}
        </ul>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-rose-600 dark:text-rose-400">
          {error} {!items && <button type="button" onClick={() => void load()} className="underline cursor-pointer">Try again</button>}
        </p>
      )}
      {items && (
        <div className="mt-4 border-t border-slate-200 dark:border-slate-800 pt-4">
          <button type="button" disabled={busy} onClick={() => void test()} className={button}>
            {busy && <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />} Test AI and payments now
          </button>
          <p className="mt-2 text-xs text-slate-500">Sends two one-word requests to the AI and looks up your Stripe setup. Nothing is charged to a card.</p>
          <ul aria-live="polite">{live?.map((r) => row(r.key, r.ok ? 'ready' : 'missing', r.ok ? 'Works' : 'Problem', r.label, r.note))}</ul>
        </div>
      )}
    </section>
  );
}
