import React, { useEffect, useRef, useState } from 'react';
import { Copy, Mail, MessageSquare, Phone, Trash2, X } from 'lucide-react';
import { LEAD_STAGES, STAGE_LABELS, type BoardLead, type LeadStage } from '../../utils/leadBoard.ts';
import { daysText } from './LeadBoard.tsx';
import { inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';

type Notify = (msg: string, tone?: 'success' | 'error' | 'info') => void;

/** A window over the page. Escape and the cross close it, and the focus goes back to where it was. */
function Dialog({ title, detail, wide = false, onClose, children }: { title: string; detail?: string; wide?: boolean; onClose: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const dialog = box.current!;
    const before = document.activeElement as HTMLElement | null;
    dialog.showModal();
    return () => {
      dialog.close();
      before?.focus();
    };
  }, []);
  return (
    <dialog ref={box} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} className={`panel m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] overflow-y-auto text-slate-900 dark:text-slate-100 backdrop:bg-black/60 ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
      <div className="flex items-start justify-between gap-3 px-5 pt-5">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold break-words">{title}</h2>
          {detail && <p className={`break-words ${mutedCls}`}>{detail}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="btn-quiet grid h-10 w-10 shrink-0 cursor-pointer place-items-center"><X className="h-4 w-4" /></button>
      </div>
      <div className="space-y-5 p-5">{children}</div>
    </dialog>
  );
}

/** Winning a lead is the moment to write down the first sale, because every result page is built on it. */
export function WonDialog({ lead, busy, error, onClose, onWon }: { lead: BoardLead; busy: boolean; error: string; onClose: () => void; onWon: (amountUsd: number | null) => void }) {
  const [amount, setAmount] = useState(lead.monthlyValueUsd > 0 ? String(lead.monthlyValueUsd) : '');
  return (
    <Dialog title={`${lead.name} said yes!`} detail="Write down the first sale, so your results are right." onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onWon(Number(amount)); }} className="space-y-4">
        <label className="block text-sm font-semibold">
          First sale in $
          <input autoFocus type="number" inputMode="decimal" required min={1} step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputCls} mt-1 !text-lg font-bold`} />
        </label>
        {error && <p role="alert" className="text-sm font-semibold text-rose-700 dark:text-rose-300">{error}</p>}
        <div className="flex flex-wrap gap-2" data-area="sales">
          <button type="submit" disabled={busy} className={`${primaryBtnCls} min-h-10`}>Record the sale</button>
          <button type="button" disabled={busy} onClick={() => onWon(null)} className={`${secondaryBtnCls} min-h-10`}>Won, but no amount yet</button>
        </div>
        <p className={mutedCls}>The sale counts for today and for {lead.leadSource || 'Direct'} in Campaigns & ROI.</p>
      </form>
    </Dialog>
  );
}

interface LeadDialogProps {
  workspaceId: string;
  lead: BoardLead;
  canEdit: boolean;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: Notify;
  onCopy: (text: string) => Promise<void>;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onWin: (lead: BoardLead) => void;
}

export function LeadDialog({ workspaceId, lead, canEdit, apiCall, notify, onCopy, onClose, onChanged, onWin }: LeadDialogProps) {
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<LeadStage>(lead.pipelineStage);
  const [phone, setPhone] = useState(lead.phone);
  const [value, setValue] = useState(String(lead.monthlyValueUsd || ''));
  const [next, setNext] = useState(lead.nextAction);
  const [notes, setNotes] = useState(lead.notes);
  const [channel, setChannel] = useState<'email' | 'dm' | 'whatsapp'>('email');
  const [draft, setDraft] = useState<{ subject: string; message: string; source: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState(''); // Shown in here: messages of the page are behind this window.
  const digits = phone.replace(/[^0-9]/g, '');

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const winning = stage === 'won' && lead.pipelineStage !== 'won' && !lead.hasSale;
    const fields = { phone: phone.trim(), monthlyValueUsd: Number(value || 0), nextAction: next.trim(), notes: notes.trim() };
    void run(async () => {
      await apiCall(`/api/customer/leads/${lead.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId, ...fields, ...(winning || stage === lead.pipelineStage ? {} : { pipelineStage: stage }) }) });
      notify('Saved.', 'success');
      onClose();
      await onChanged();
      if (winning) onWin({ ...lead, ...fields });
    });
  };
  const write = () =>
    void run(async () => {
      const r = await apiCall(`/api/customer/leads/${lead.id}/ai-followup`, { method: 'POST', body: JSON.stringify({ workspaceId, channel }) });
      setDraft({ subject: r.subject || '', message: r.message || '', source: r.source });
      await onChanged();
    });
  const remove = () =>
    void run(async () => {
      await apiCall(`/api/customer/leads/${lead.id}?workspaceId=${encodeURIComponent(workspaceId)}`, { method: 'DELETE' });
      notify(`${lead.name} was deleted.`, 'success');
      onClose();
      await onChanged();
    });

  return (
    <Dialog wide title={lead.name} detail={`${lead.fromShop ? 'Online shop' : lead.leadSource} · ${daysText(lead)}`} onClose={onClose}>
      <div className="flex flex-wrap gap-2">
        {lead.email && <a href={`mailto:${lead.email}`} className={`${secondaryBtnCls} min-h-10 max-w-full`}><Mail className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{lead.email}</span></a>}
        {digits && <a href={`tel:${phone.replace(/[^0-9+]/g, '')}`} className={`${secondaryBtnCls} min-h-10`}><Phone className="h-3.5 w-3.5" /> Call</a>}
        {digits && <a href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer" className={`${secondaryBtnCls} min-h-10`}><MessageSquare className="h-3.5 w-3.5" /> WhatsApp</a>}
        {!lead.email && !digits && <p className={mutedCls}>No email or phone number yet.</p>}
      </div>

      {error && <p role="alert" className="text-sm font-semibold text-rose-700 dark:text-rose-300">{error}</p>}
      <form onSubmit={save}>
        <fieldset disabled={!canEdit || busy} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className={mutedCls}>Stage
              <select value={stage} onChange={(e) => setStage(e.target.value as LeadStage)} className={`${inputCls} mt-1`}>{LEAD_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}</select>
            </label>
            <label className={mutedCls}>Phone or WhatsApp
              <input type="tel" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} className={`${inputCls} mt-1`} />
            </label>
            <label className={mutedCls}>Expected value in $
              <input type="number" inputMode="decimal" min={0} step="any" value={value} onChange={(e) => setValue(e.target.value)} className={`${inputCls} mt-1`} />
            </label>
          </div>
          <label className={`block ${mutedCls}`}>Next step
            <input maxLength={180} value={next} onChange={(e) => setNext(e.target.value)} placeholder="For example: send the prices tomorrow" className={`${inputCls} mt-1`} />
          </label>
          <label className={`block ${mutedCls}`}>Notes
            <textarea rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} className={`${inputCls} mt-1`} />
          </label>
          {canEdit && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              {confirming ? (
                <div className="flex flex-wrap items-center gap-2 text-sm">Delete for good?
                  <button type="button" onClick={remove} className={`${secondaryBtnCls} min-h-10 !text-rose-700 dark:!text-rose-300`}>Yes, delete</button>
                  <button type="button" onClick={() => setConfirming(false)} className={`${secondaryBtnCls} min-h-10`}>Keep</button>
                </div>
              ) : (
                <button type="button" onClick={() => setConfirming(true)} className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 text-[13px] font-semibold text-rose-700 dark:text-rose-300 hover:underline"><Trash2 className="h-3.5 w-3.5" /> Delete</button>
              )}
              <button type="submit" className={`${primaryBtnCls} min-h-10`}>Save</button>
            </div>
          )}
        </fieldset>
      </form>

      {canEdit && (
        <section aria-label="Write a message" className="space-y-3 border-t border-slate-400/40 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Write a message</h3>
            <div className="flex items-center gap-2">
              <select aria-label="Kind of message" value={channel} onChange={(e) => setChannel(e.target.value as typeof channel)} className="field min-h-10 px-2.5 text-[13px]">
                <option value="email">Email</option>
                <option value="dm">Direct message</option>
                <option value="whatsapp">WhatsApp</option>
              </select>
              <button type="button" disabled={busy} onClick={write} className={`${secondaryBtnCls} min-h-10`}>{busy ? 'One moment…' : 'Draft it'}</button>
            </div>
          </div>
          {draft && (
            <div className="space-y-2 rounded-xl border border-slate-400/40 p-3.5 text-sm">
              {draft.subject && <p className="font-semibold">Subject: {draft.subject}</p>}
              <p className="whitespace-pre-wrap">{draft.message}</p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={mutedCls}>{draft.source === 'ai' ? 'Written by AI.' : 'From a template, without AI.'} Not sent: copy it and send it yourself.</span>
                <button type="button" onClick={() => void onCopy(draft.subject ? `Subject: ${draft.subject}\n\n${draft.message}` : draft.message)} className={secondaryBtnCls}><Copy className="h-3.5 w-3.5" /> Copy</button>
              </div>
            </div>
          )}
        </section>
      )}

      {canEdit && !lead.hasSale && (
        <div data-area="sales" className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-400/40 pt-4">
          <p className="text-sm">{lead.pipelineStage === 'won' ? 'No sale is recorded for this lead yet.' : 'Did they buy?'}</p>
          <button type="button" disabled={busy} onClick={() => { onClose(); onWin(lead); }} className={`${primaryBtnCls} min-h-10`}>{lead.pipelineStage === 'won' ? 'Record the first sale' : 'Mark as won'}</button>
        </div>
      )}
    </Dialog>
  );
}
