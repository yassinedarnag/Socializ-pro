import React, { useState } from 'react';
import { readableTextOn } from '../../utils/landingPage.ts';
import { cardCls, mutedCls, primaryBtnCls } from './growthUi.ts';
import type { ApiCall } from './pictureFiles.ts';
import { PicturePicker } from './PicturePicker.tsx';

interface BrandLookProps {
  workspaceId: string;
  brandName: string;
  look: { logoId: string | null; primaryColor: string; secondaryColor: string };
  apiCall: ApiCall;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onSaved: () => Promise<void>;
}

export function BrandLook({ workspaceId, brandName, look, apiCall, notify, onSaved }: BrandLookProps) {
  const [draft, setDraft] = useState(look);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(look);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiCall('/api/customer/brand-look', { method: 'PUT', body: JSON.stringify({ workspaceId, ...draft }) });
      await onSaved();
      notify('Your brand look is saved.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save your brand look.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const color = (label: string, key: 'primaryColor' | 'secondaryColor') => (
    <label className={`flex items-center gap-2 ${mutedCls}`}>
      <input type="color" value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} className="h-9 w-12 rounded cursor-pointer border border-slate-300 dark:border-slate-700" />
      {label}
    </label>
  );
  return (
    <form onSubmit={(e) => void save(e)} aria-label="Brand look" className={`${cardCls} space-y-4`}>
      <div>
        <h2 className="font-display text-base font-semibold">Logo and colors</h2>
        <p className={mutedCls}>Used in your menu, on your landing pages and in new graphics. Changes show on pages that are already online.</p>
      </div>
      <PicturePicker workspaceId={workspaceId} label="Logo" value={draft.logoId} apiCall={apiCall} onChange={(p) => setDraft({ ...draft, logoId: p?.id ?? null })} />
      <div className="flex flex-wrap items-center gap-5">
        {color('Main color', 'primaryColor')}
        {color('Background color', 'secondaryColor')}
        <span className="rounded-lg px-4 py-3 text-sm" style={{ backgroundColor: draft.secondaryColor, color: readableTextOn(draft.secondaryColor) }}>
          {brandName} <span className="ml-2 rounded px-2 py-1 font-semibold" style={{ backgroundColor: draft.primaryColor, color: readableTextOn(draft.primaryColor) }}>Example</span>
        </span>
      </div>
      <button type="submit" disabled={busy || !dirty} className={primaryBtnCls}>{busy ? 'Saving…' : 'Save logo and colors'}</button>
    </form>
  );
}
