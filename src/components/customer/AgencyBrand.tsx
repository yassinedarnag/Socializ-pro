import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Copy, Globe } from 'lucide-react';
import { AgencyMark, type ShownBrand } from './AgencyMark.tsx';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { PicturePicker } from './PicturePicker.tsx';

interface Settings extends ShownBrand {
  domain: { name: string; verifiedAt: string | null; record: { name: string; value: string }; target: string | null } | null;
}
interface AgencyBrandProps {
  workspaceId: string;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onCopy: (text: string) => Promise<void>;
  /** The menu shows the brand, so it loads again. */
  onSaved: () => void;
}

/** What clients see instead of our name: the agency's name, logo, color and web address. */
export function AgencyBrand({ workspaceId, apiCall, notify, onCopy, onSaved }: AgencyBrandProps) {
  const [saved, setSaved] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<ShownBrand>({ name: '', logoId: null, color: '#1c4b80' });
  const [domain, setDomain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const show = (brand: Settings) => {
    setSaved(brand);
    setDomain(brand.domain?.name ?? '');
  };
  const load = useCallback(async () => {
    setError('');
    try {
      const { brand } = await apiCall(`/api/customer/agency?workspaceId=${encodeURIComponent(workspaceId)}`);
      show(brand);
      setDraft({ name: brand.name, logoId: brand.logoId, color: brand.color });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load]);
  const run = async (path: string, method: string, body: object, done: (r: any) => void) => {
    setBusy(true);
    try {
      const r = await apiCall(`/api/customer/agency${path}`, { method, body: JSON.stringify({ workspaceId, ...body }) });
      show(r.brand);
      done(r);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const d = saved?.domain;
  const copyRow = (kind: string | null, value: string) => (
    <div className="flex items-center gap-2"><dt className="w-16 shrink-0 font-semibold">{kind ?? <>Value</>}</dt><dd className="min-w-0 flex-1 break-all font-mono text-xs" dir="ltr">{value}</dd><button type="button" aria-label={`Copy: ${value}`} onClick={() => void onCopy(value)} className={secondaryBtnCls}><Copy className="h-3.5 w-3.5" /></button></div>
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">Agency brand</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Your clients see your name, logo and color on the review page, in the form for new clients and after they sign in. Our name does not appear there.</p>
      </div>
      {error && <p role="alert" className={`${cardCls} text-sm`}>{error} <button type="button" onClick={() => void load()} className="cursor-pointer underline">Try again</button></p>}
      {saved && (
        <>
          <form onSubmit={(e) => { e.preventDefault(); void run('/brand', 'PATCH', { ...draft, name: draft.name.trim() }, () => { notify('Your agency brand is saved.', 'success'); onSaved(); }); }} className={`${cardCls} space-y-4`}>
            <label className="block text-sm font-semibold">Name of your agency<input maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={`${inputCls} mt-1.5 font-normal`} /></label>
            <PicturePicker workspaceId={workspaceId} label="Logo" value={draft.logoId} apiCall={apiCall} onChange={(p) => setDraft({ ...draft, logoId: p?.id ?? null })} />
            <label className="flex items-center gap-2 text-sm"><input type="color" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} className="h-9 w-12 cursor-pointer rounded border border-slate-300 dark:border-slate-700" /> Color</label>
            <div className="flex items-center gap-3 rounded-xl border border-slate-300 p-3 dark:border-slate-700"><AgencyMark brand={{ ...draft, name: draft.name || '?' }} className="h-10 w-10" /><span className="font-display font-bold">{draft.name || 'Name of your agency'}</span></div>
            <button type="submit" disabled={busy} className={primaryBtnCls}>{busy ? 'Saving…' : 'Save agency brand'}</button>
            <p className={mutedCls}>Without a name, clients see only their own business. Emails such as “Forgot password” still come from the platform.</p>
          </form>

          <section className={`${cardCls} space-y-4`}>
            <div>
              <h2 className="font-display text-base font-semibold">Your own web address</h2>
              <p className={mutedCls}>Links for clients can start with an address of yours, for example clients.youragency.com. You need a domain, and access to its DNS settings.</p>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); void run('/domain', 'POST', { domain }, onSaved); }} className="flex flex-col gap-2 sm:flex-row">
              <input aria-label="Web address" dir="ltr" maxLength={253} value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="clients.youragency.com" className={inputCls} />
              <button type="submit" disabled={busy || domain.trim() === (d?.name ?? '')} className={`${secondaryBtnCls} min-h-10`}><Globe className="h-4 w-4" /> {domain.trim() || !d ? 'Use this address' : 'Remove address'}</button>
            </form>
            {d && (
              <div className="space-y-4">
                {d.verifiedAt ? (
                  <p className="flex gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> This address is yours. New links for clients start with it.</p>
                ) : (
                  <p className="text-sm font-semibold">Add these two records at the company where you bought your domain. Then press “Check now”.</p>
                )}
                <dl className="space-y-2 rounded-xl border border-slate-300 p-3 text-sm dark:border-slate-700">
                  {copyRow('TXT', d.record.name)}
                  {copyRow(null, d.record.value)}
                </dl>
                <dl className="space-y-2 rounded-xl border border-slate-300 p-3 text-sm dark:border-slate-700">
                  {copyRow('CNAME', d.name)}
                  {d.target ? copyRow(null, d.target) : <p className={mutedCls}>The address of this platform is not set yet. Ask support for it.</p>}
                </dl>
                {!d.verifiedAt && <button type="button" disabled={busy} onClick={() => void run('/domain/verify', 'POST', {}, (r) => { notify(r.note, r.ok ? 'success' : 'info'); if (r.ok) onSaved(); })} className={primaryBtnCls}>{busy ? 'Checking…' : 'Check now'}</button>}
                <p className={mutedCls}>The check looks only at the TXT record. Open the address yourself before you send links: it works once the CNAME record is seen and the server has a certificate for it.</p>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
