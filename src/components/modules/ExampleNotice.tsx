import React, { useEffect, useState } from 'react';

interface Props {
  apiCall: (path: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRemoved: () => void;
}

/** Above the owner's company tools for as long as invented records are in them. */
export function ExampleNotice({ apiCall, notify, onRemoved }: Props) {
  const [count, setCount] = useState(0);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    apiCall('/api/owner/examples').then((r) => active && setCount(r.count)).catch(() => undefined);
    return () => {
      active = false;
    };
  }, [apiCall]);
  if (!count) return null;
  const remove = async () => {
    setBusy(true);
    try {
      const r = await apiCall('/api/owner/examples/remove', { method: 'POST', body: '{}' });
      setCount(r.count);
      setAsking(false);
      notify(r.kept ? `${r.removed} examples removed. ${r.kept} stay, because your own records use them.` : `${r.removed} examples removed.`, 'success');
      onRemoved();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'The examples could not be removed.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const btn = 'min-h-10 rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50';
  return (
    <section aria-label="Example data" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/50 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
      <p className="min-w-0 flex-1 basis-72">
        {asking
          ? 'This deletes the invented clients, invoices, bookings, tasks and posts for good. Records you added yourself stay.'
          : <><strong>These are not your real numbers.</strong> The company tools started with {count} invented records, such as the client “Luxury Hotels Group”.</>}
      </p>
      <div className="flex flex-wrap gap-2">
        {asking && <button type="button" disabled={busy} onClick={() => setAsking(false)} className={`${btn} border border-amber-700/50`}>Keep them</button>}
        <button type="button" disabled={busy} onClick={() => (asking ? void remove() : setAsking(true))} className={`${btn} bg-amber-800 text-white hover:bg-amber-700`}>{busy ? 'Removing…' : asking ? 'Yes, remove them' : 'Remove the examples'}</button>
      </div>
    </section>
  );
}
