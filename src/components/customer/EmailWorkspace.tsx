import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, Circle, Plus, RefreshCw, Send, Sparkles, Trash2 } from 'lucide-react';
import { roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import type { Finding, Section } from '../../utils/businessIntelligence.ts';
import { AUDIENCE_LABELS, audienceLabel, AUDIENCES, checkEmail, findBlockers, REVIEW_BUTTON, type Audience, type EmailContent } from '../../utils/emailContent.ts';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { SuggestionList } from './SuggestionList.tsx';

type ResultKey = 'sent' | 'delivered' | 'bounced' | 'complained' | 'failed' | 'skipped' | 'waiting' | 'test' | 'unsubscribed' | 'visits' | 'requests';
interface Campaign {
  id: string;
  name: string;
  audience: Audience;
  content: EmailContent;
  version: number;
  status: 'draft' | 'scheduled' | 'sending' | 'sent' | 'stopped';
  testMode: boolean;
  stopReason: string | null;
  sendAt: string | null;
  finishedAt: string | null;
  results: Record<ResultKey, number>;
}
interface Settings {
  senderName: string;
  replyTo: string;
  postalAddress: string;
}
interface EmailData {
  mode: 'live' | 'test' | 'off';
  businessName: string;
  pointsOn: boolean;
  settings: Settings | null;
  usage: { used: number; limit: number };
  audiences: Partial<Record<Audience, number>>;
  products: Array<{ product: string; people: number }>;
  consentCounts: { subscribed: number; pending: number; ended: number };
  consents: Array<{ email: string; status: string; source: string; evidence: string; consentedAt: string | null }>;
  withoutConsent: Array<{ id: string; name: string; email: string }>;
  confirmations: Array<{ id: string; email: string; status: string }>;
  pages: Array<{ id: string; name: string }>;
  campaigns: Campaign[];
  suggestions: Finding[];
}
interface Editor {
  /** Null while the email has never been saved. */
  id: string | null;
  version: number;
  name: string;
  audience: Audience;
  content: EmailContent;
  dirty: boolean;
}
interface EmailWorkspaceProps {
  workspaceId: string;
  role: CustomerRole;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onOpenSection: (section: Section) => void;
}

const STATUS_LABELS: Record<string, string> = {
  subscribed: 'Agreed', pending: 'Has to confirm', unsubscribed: 'Unsubscribed', bounced: 'Address does not work', complained: 'Reported as spam',
  queued: 'Waiting', sending: 'Being sent', sent: 'Sent', delivered: 'Delivered', failed: 'Failed', skipped: 'Not sent', test: 'Test, not sent',
};
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
/** For <input type="datetime-local">, which works in local time. */
const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

function EmailFrame({ html }: { html: string }) {
  return <iframe title="Email preview" sandbox="" srcDoc={html} className="h-[480px] w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white" />;
}

export function EmailWorkspace({ workspaceId, role, liveRefreshTick, apiCall, notify, onOpenSection }: EmailWorkspaceProps) {
  const [data, setData] = useState<EmailData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [offer, setOffer] = useState('');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [contact, setContact] = useState({ clientId: '', evidence: '' });
  const [editor, setEditor] = useState<Editor | null>(null);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [later, setLater] = useState('');
  const [messages, setMessages] = useState<{ campaignId: string; list: Array<{ id: string; email: string; status: string; error: string | null }> } | null>(null);
  const [shown, setShown] = useState<{ id: string; subject: string; html: string } | null>(null);
  const mayWrite = roleCan(role, 'content');
  const maySend = roleCan(role, 'approve');

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await apiCall(`/api/customer/email?workspaceId=${encodeURIComponent(workspaceId)}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your emails.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);

  const content = editor?.content;
  useEffect(() => {
    if (!content) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiCall('/api/customer/email/preview', { method: 'POST', body: JSON.stringify({ workspaceId, content }) });
        if (active) setPreview(res);
        if (active) setPreviewError('');
      } catch (err) {
        if (active) setPreviewError(err instanceof Error ? err.message : 'Could not load the preview.');
      }
    }, 400);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [apiCall, content, workspaceId]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const send = (url: string, method: string, body: object = {}) => apiCall(url, { method, body: JSON.stringify({ workspaceId, ...body }) });
  const open = (e: Editor) => {
    setPreview(null);
    setPreviewError('');
    setLater('');
    setEditor(e);
  };

  const header = (
    <div>
      <h1 className="font-display text-2xl font-bold tracking-tight">Email Marketing</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Write to people who agreed to hear from you, and see what each email brings in.</p>
    </div>
  );
  if (!data) {
    return (
      <div className="space-y-5">
        {header}
        {error ? (
          <div role="alert" className={`${cardCls} text-center space-y-3`}>
            <p className="text-sm">{error}</p>
            <button type="button" onClick={() => void load()} className={secondaryBtnCls}>
              <RefreshCw className="h-3.5 w-3.5" /> Try again
            </button>
          </div>
        ) : (
          <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>Loading your emails…</div>
        )}
      </div>
    );
  }

  const banner = data.mode !== 'live' && (
    <div role="note" className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-4 text-sm">
      <strong>{data.mode === 'test' ? 'Test mode: nothing is sent.' : 'Email sending is not set up yet.'}</strong>{' '}
      {data.mode === 'test' ? 'You can do every step and look at each email, but nobody receives one.' : 'You can prepare emails and your contact list. Sending starts once your provider has connected an email service.'}
    </div>
  );

  if (editor) {
    const set = (patch: Partial<EmailContent>) => setEditor((cur) => cur && { ...cur, content: { ...cur.content, ...patch }, dirty: true });
    const people = data.audiences[editor.audience] ?? data.products.find((p) => `bought:${p.product}` === editor.audience)?.people ?? 0;
    const blockers = [...findBlockers(editor.content), ...(data.settings ? [] : ['Fill in your sender details on the overview first.']), ...(people === 0 ? ['Nobody in this group has agreed to your emails yet.'] : [])];
    const save = async () => {
      const body = { name: editor.name, audience: editor.audience, content: editor.content, version: editor.version };
      const { campaign } = await send(editor.id ? `/api/customer/email/campaigns/${editor.id}` : '/api/customer/email/campaigns', editor.id ? 'PUT' : 'POST', body);
      setEditor((cur) => cur && { ...cur, id: campaign.id, version: campaign.version, dirty: false });
      return campaign as Campaign;
    };
    const approve = () => {
      const time = later ? ` on ${when(new Date(later).toISOString())}` : ' now';
      const group = `${people} ${people === 1 ? 'person' : 'people'}`;
      if (!window.confirm(data.mode === 'test' ? `Test this email for ${group}${time}? Nothing is sent.` : `Send this email to ${group}${time}? This cannot be undone once it is sent.`)) return;
      void run(async () => {
        const { id, version } = editor.dirty || !editor.id ? await save() : { id: editor.id, version: editor.version };
        await send(`/api/customer/email/campaigns/${id}/send`, 'POST', { version, ...(later ? { sendAt: new Date(later).toISOString() } : {}) });
        setEditor(null);
        notify(data.mode === 'test' ? 'The test starts. Nothing is sent.' : later ? 'Approved. It goes out at the planned time.' : 'Approved. Sending starts now.', 'success');
        await load();
      });
    };
    const close = () => {
      if (editor.dirty && !window.confirm('Leave without saving?')) return;
      setEditor(null);
    };
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={close} className={secondaryBtnCls}>
            <ArrowLeft className="h-3.5 w-3.5" /> All emails
          </button>
          {mayWrite && (
            <button
              type="button"
              disabled={busy || !editor.dirty}
              onClick={() => void run(async () => {
                await save();
                notify('Draft saved.', 'success');
                await load();
              })}
              className={secondaryBtnCls}
            >
              {editor.dirty ? 'Save draft' : 'Saved'}
            </button>
          )}
        </div>
        {banner}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
          <div className="space-y-5 min-w-0">
            <fieldset disabled={!mayWrite} className={`${cardCls} min-w-0 space-y-4`}>
              <label className={`block ${mutedCls}`}>
                Name (only you see this)
                <input maxLength={60} value={editor.name} onChange={(e) => setEditor({ ...editor, name: e.target.value, dirty: true })} className={`${inputCls} mt-1`} />
              </label>
              <label className={`block ${mutedCls}`}>
                Who gets it
                <select value={editor.audience} onChange={(e) => setEditor({ ...editor, audience: e.target.value as Audience, dirty: true })} className={`${inputCls} mt-1`}>
                  {AUDIENCES.filter((a) => a !== 'reward' || data.pointsOn || editor.audience === 'reward').map((a) => (
                    <option key={a} value={a}>{`${AUDIENCE_LABELS[a]} (${data.audiences[a]})`}</option>
                  ))}
                  {data.products.length > 0 && (
                    <optgroup label="Bought in your online shop">
                      {data.products.map((p) => <option key={p.product} value={`bought:${p.product}`}>{`${p.product} (${p.people})`}</option>)}
                    </optgroup>
                  )}
                  {editor.audience.startsWith('bought:') && !data.products.some((p) => `bought:${p.product}` === editor.audience) && <option value={editor.audience}>{audienceLabel(editor.audience)} (0)</option>}
                </select>
              </label>
              <label className={`block ${mutedCls}`}>
                Subject
                <input maxLength={150} value={editor.content.subject} onChange={(e) => set({ subject: e.target.value })} className={`${inputCls} mt-1`} />
              </label>
              <label className={`block ${mutedCls}`}>
                Preview text, shown after the subject (optional)
                <input maxLength={150} value={editor.content.preheader} onChange={(e) => set({ preheader: e.target.value })} className={`${inputCls} mt-1`} />
              </label>
              <label className={`block ${mutedCls}`}>
                Message. {'{name}'} becomes the first name{data.pointsOn && <>, and {'{points}'} the points they have</>}.
                <textarea rows={10} maxLength={5000} value={editor.content.body} onChange={(e) => set({ body: e.target.value })} className={`${inputCls} mt-1`} />
              </label>
              <label className={`block ${mutedCls}`}>
                Button leads to
                <select value={editor.content.pageId ?? ''} onChange={(e) => set({ pageId: e.target.value || null })} className={`${inputCls} mt-1`}>
                  <option value="">No button</option>
                  <option value={REVIEW_BUTTON}>Their own review form</option>
                  {data.pages.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                  {editor.content.pageId && editor.content.pageId !== REVIEW_BUTTON && !data.pages.some((p) => p.id === editor.content.pageId) && <option value={editor.content.pageId}>A page that is not online</option>}
                </select>
              </label>
              {editor.content.pageId && (
                <label className={`block ${mutedCls}`}>
                  Button text
                  <input maxLength={40} value={editor.content.ctaLabel} onChange={(e) => set({ ctaLabel: e.target.value })} className={`${inputCls} mt-1`} />
                </label>
              )}
            </fieldset>
            <section className={`${cardCls} space-y-3`}>
              <h2 className="font-display text-base font-semibold">{data.mode === 'test' ? 'Test it' : 'Send it'}</h2>
              {blockers.length > 0 && (
                <ul className="list-disc pl-5 text-sm text-rose-600 dark:text-rose-400">
                  {blockers.map((b) => <li key={b}>{b}</li>)}
                </ul>
              )}
              {maySend ? (
                <>
                  <label className={`block ${mutedCls}`}>
                    When (leave empty for now)
                    <input type="datetime-local" min={toLocalInput(new Date())} value={later} onChange={(e) => setLater(e.target.value)} className={`${inputCls} mt-1`} />
                  </label>
                  <button type="button" disabled={busy || blockers.length > 0 || data.mode === 'off'} onClick={approve} className={primaryBtnCls}>
                    <Send className="h-3.5 w-3.5" /> {data.mode === 'test' ? `Run test for ${people}` : later ? `Schedule for ${people}` : `Send to ${people}`}
                  </button>
                </>
              ) : (
                <p className={mutedCls}>A manager can approve and send it.</p>
              )}
            </section>
          </div>
          <div className="space-y-5 min-w-0">
            <section className={`${cardCls} space-y-2`}>
              <h2 className="font-display text-base font-semibold">Advice for this email</h2>
              <ul className="space-y-1.5 text-sm">
                {checkEmail(editor.content).map((c) => (
                  <li key={c.key} className="flex gap-2">
                    {c.ok ? <Check aria-label="Done" className="h-4 w-4 mt-0.5 shrink-0 text-emerald-500" /> : <Circle aria-label="Open" className="h-4 w-4 mt-0.5 shrink-0 text-slate-400" />}
                    {c.label}
                  </li>
                ))}
              </ul>
              <p className={mutedCls}>General advice, not a prediction.</p>
            </section>
            <section className={`${cardCls} space-y-2`}>
              <h2 className="font-display text-base font-semibold">Preview</h2>
              <p className={mutedCls}>The name{data.pointsOn && ' and points'} in this preview {data.pointsOn ? 'are examples' : 'is an example'}.</p>
              {previewError && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{previewError}</p>}
              {preview ? (
                <>
                  <p className="text-sm break-words"><span className={mutedCls}>Subject:</span> {preview.subject || '—'}</p>
                  <EmailFrame html={preview.html} />
                </>
              ) : (
                !previewError && <p role="status" className={mutedCls}>Loading the preview…</p>
              )}
            </section>
          </div>
        </div>
      </div>
    );
  }

  const startNew = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const res = await send('/api/customer/email/draft', 'POST', { offer: offer.trim() });
      open({ id: null, version: 1, name: offer.trim().slice(0, 60), audience: 'all', content: res.content, dirty: true });
      notify(res.source === 'ai' ? 'AI wrote a first version. Check that every word is true.' : 'Started from your own words. AI text is not available right now.', 'info');
      setOffer('');
    });
  };
  const edited: Settings = settings ?? data.settings ?? { senderName: data.businessName, replyTo: '', postalAddress: '' };
  const saveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await send('/api/customer/email/settings', 'PUT', edited);
      setSettings(null);
      notify('Sender details saved.', 'success');
      await load();
    });
  };
  const addContact = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await send('/api/customer/email/contacts', 'POST', contact);
      setContact({ clientId: '', evidence: '' });
      notify('Added to your email list.', 'success');
      await load();
    });
  };
  const stopContact = (email: string) => {
    if (!window.confirm(`Take ${email} off your email list? Only they can join again.`)) return;
    void run(async () => {
      await send('/api/customer/email/contacts/stop', 'POST', { email });
      notify('Taken off your email list.', 'success');
      await load();
    });
  };
  const act = (c: Campaign, method: string, path: string, question: string, done: string) => {
    if (!window.confirm(question)) return;
    void run(async () => {
      await send(`/api/customer/email/campaigns/${c.id}${path}`, method);
      notify(done, 'success');
      await load();
    });
  };
  const showMessages = (c: Campaign) => {
    setShown(null);
    if (messages?.campaignId === c.id) return setMessages(null);
    void run(async () => {
      const res = await apiCall(`/api/customer/email/campaigns/${c.id}/messages?workspaceId=${encodeURIComponent(workspaceId)}`);
      setMessages({ campaignId: c.id, list: res.messages });
    });
  };
  const showMessage = (id: string) =>
    run(async () => {
      if (shown?.id === id) return setShown(null);
      setShown({ id, ...(await apiCall(`/api/customer/email/messages/${id}?workspaceId=${encodeURIComponent(workspaceId)}`)) });
    });
  const copyOf = (c: Campaign) => {
    let n = 2;
    const base = c.name.replace(/ \(\d+\)$/, '').slice(0, 54);
    while (data.campaigns.some((x) => x.name === `${base} (${n})`)) n += 1;
    open({ id: null, version: 1, name: `${base} (${n})`, audience: c.audience, content: c.content, dirty: true });
  };
  const statusText = (c: Campaign) => {
    if (c.status === 'draft') return 'Draft';
    if (c.status === 'scheduled') return `${c.testMode ? 'Test planned' : 'Approved'} for ${when(c.sendAt!)}`;
    if (c.status === 'sending') return c.testMode ? 'Test is running' : 'Being sent';
    if (c.status === 'stopped') return `Stopped. ${c.stopReason ?? ''}`;
    return c.testMode ? `Test finished ${when(c.finishedAt!)}. Nothing was sent.` : `Sent ${when(c.finishedAt!)}`;
  };
  const messageRow = (m: { id: string; email: string; status: string; error?: string | null }) => (
    <li key={m.id} className="py-2 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="min-w-0 break-all">{m.email}</span>
        <span className="flex items-center gap-2">
          <span className={mutedCls}>{STATUS_LABELS[m.status] ?? m.status}</span>
          <button type="button" disabled={busy} onClick={() => void showMessage(m.id)} className={secondaryBtnCls}>{shown?.id === m.id ? 'Close' : 'Look at it'}</button>
        </span>
      </div>
      {m.error && <p className={mutedCls}>{m.error}</p>}
      {shown?.id === m.id && (
        <>
          <p className="text-sm break-words"><span className={mutedCls}>Subject:</span> {shown.subject}</p>
          <EmailFrame html={shown.html} />
        </>
      )}
    </li>
  );
  const testConfirmations = data.confirmations.filter((c) => c.status === 'test');

  return (
    <div className="space-y-5">
      {header}
      {banner}
      {mayWrite && (
        <form onSubmit={startNew} className={`${cardCls} space-y-3`}>
          <label className="block text-sm font-medium" htmlFor="email-offer">What do you want to tell people?</label>
          <div className="flex flex-wrap gap-2">
            <input id="email-offer" required maxLength={300} value={offer} onChange={(e) => setOffer(e.target.value)} placeholder="For example: our garden check is free in spring" className={`${inputCls} flex-1 min-w-[12rem]`} />
            <button type="submit" disabled={busy} className={primaryBtnCls}>
              <Plus className="h-3.5 w-3.5" /> {busy ? 'Working…' : 'Write email'}
            </button>
          </div>
          <p className={`${mutedCls} flex items-center gap-1.5`}>
            <Sparkles className="h-3.5 w-3.5" /> AI writes a first version from this and your Brand Kit (2 AI credits). Nothing is sent before a manager approves it.
          </p>
        </form>
      )}
      <SuggestionList workspaceId={workspaceId} suggestions={data.suggestions} canDecide={roleCan(role, 'results')} apiCall={apiCall} notify={notify} onChanged={load} onOpenSection={onOpenSection} />

      <h2 className="font-display text-lg font-semibold">Your emails</h2>
      {data.campaigns.length === 0 && <div className={`${cardCls} text-center text-sm text-slate-500`}>No emails yet.</div>}
      {data.campaigns.map((c) => (
        <section key={c.id} aria-label={c.name} className={`${cardCls} space-y-3`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-display text-base font-semibold">{c.name}</h3>
              <p className={mutedCls}>{statusText(c)} · {audienceLabel(c.audience)}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {c.status === 'draft' && <button type="button" onClick={() => open({ ...c, dirty: false })} className={secondaryBtnCls}>{mayWrite ? 'Edit' : 'View'}</button>}
              {c.status !== 'draft' && mayWrite && <button type="button" onClick={() => copyOf(c)} className={secondaryBtnCls}>Use again</button>}
              {!['draft', 'scheduled'].includes(c.status) && <button type="button" disabled={busy} onClick={() => showMessages(c)} className={secondaryBtnCls}>{messages?.campaignId === c.id ? 'Hide people' : 'People'}</button>}
              {['scheduled', 'sending'].includes(c.status) && maySend && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => act(c, 'POST', '/stop', c.status === 'scheduled' ? 'Cancel this and make it a draft again?' : 'Stop sending? Emails already sent cannot be taken back.', 'Stopped.')}
                  className={secondaryBtnCls}
                >
                  Stop
                </button>
              )}
              {c.status === 'draft' && mayWrite && (
                <button type="button" disabled={busy} aria-label={`Delete ${c.name}`} onClick={() => act(c, 'DELETE', '', `Delete the draft "${c.name}"?`, 'Draft deleted.')} className="p-1.5 text-slate-400 hover:text-rose-500 cursor-pointer">
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
          {!['draft', 'scheduled'].includes(c.status) && (
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              {(c.testMode
                ? ([['Tested, not sent', 'test'], ['Left out', 'skipped']] as const)
                : ([['Sent', 'sent'], ['Delivered', 'delivered'], ['Did not arrive', 'bounced'], ['Failed', 'failed'], ['Waiting', 'waiting'], ['Unsubscribed', 'unsubscribed'], ['Page visits', 'visits'], ['Requests', 'requests']] as const)
              ).map(([label, key]) => (
                <div key={key}>
                  <dt className={mutedCls}>{label}</dt>
                  <dd className="font-mono text-lg tabular-nums">{c.results[key]}</dd>
                </div>
              ))}
            </dl>
          )}
          {messages?.campaignId === c.id && <ul className="divide-y divide-slate-200 dark:divide-slate-800">{messages.list.map(messageRow)}</ul>}
        </section>
      ))}
      {data.campaigns.some((c) => !c.testMode && c.status !== 'draft') && (
        <p className={mutedCls}>
          Actual counts. We do not track who opens an email. Sales that came after an email are in{' '}
          <button type="button" onClick={() => onOpenSection('journey')} className="underline cursor-pointer">Sources &amp; Journeys</button>.
        </p>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        <section aria-label="Your list" className={`${cardCls} min-w-0 space-y-4`}>
          <h2 className="font-display text-base font-semibold">Your list</h2>
          <p className="text-sm">
            {data.consentCounts.subscribed} agreed · {data.consentCounts.pending} still have to confirm · {data.consentCounts.ended} left
          </p>
          <p className={mutedCls}>Turn on “Offer email news” in a landing page to let visitors join. They confirm by email first.</p>
          {roleCan(role, 'leads') && data.withoutConsent.length > 0 && (
            <form onSubmit={addContact} className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
              <label className={`block ${mutedCls}`}>
                Add someone who already agreed
                <select required value={contact.clientId} onChange={(e) => setContact({ ...contact, clientId: e.target.value })} className={`${inputCls} mt-1`}>
                  <option value="">Choose a lead</option>
                  {data.withoutConsent.map((l) => <option key={l.id} value={l.id}>{`${l.name} (${l.email})`}</option>)}
                </select>
              </label>
              <label className={`block ${mutedCls}`}>
                When and how did they agree? This is kept as proof.
                <input required minLength={10} maxLength={300} value={contact.evidence} onChange={(e) => setContact({ ...contact, evidence: e.target.value })} placeholder="For example: signed our newsletter form in the shop on 3 May" className={`${inputCls} mt-1`} />
              </label>
              <button type="submit" disabled={busy} className={secondaryBtnCls}>Add to list</button>
            </form>
          )}
          {data.consents.length > 0 && (
            <ul className="max-h-80 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
              {data.consents.map((c) => (
                <li key={c.email} className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="min-w-0">
                    <span className="break-all">{c.email}</span>
                    {c.evidence && <span className={`block ${mutedCls}`}>{c.source === 'entered' ? 'Entered by your team' : 'Ticked on a page'}: {c.evidence}</span>}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className={mutedCls}>{STATUS_LABELS[c.status] ?? c.status}</span>
                    {['subscribed', 'pending'].includes(c.status) && roleCan(role, 'leads') && (
                      <button type="button" disabled={busy} aria-label={`Take ${c.email} off the list`} onClick={() => stopContact(c.email)} className={secondaryBtnCls}>Take off</button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {testConfirmations.length > 0 && (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
              <p className={mutedCls}>Confirmation emails from test mode. Nobody received these.</p>
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">{testConfirmations.map(messageRow)}</ul>
            </div>
          )}
        </section>
        <form onSubmit={saveSettings} aria-label="Sender details" className={`${cardCls} min-w-0 space-y-3`}>
          <h2 className="font-display text-base font-semibold">Sender details</h2>
          <p className={mutedCls}>
            {data.usage.used.toLocaleString()} of {data.usage.limit.toLocaleString()} emails used this month.
          </p>
          <fieldset disabled={!roleCan(role, 'settings')} className="space-y-3 min-w-0">
            <label className={`block ${mutedCls}`}>
              Sender name
              <input required maxLength={60} value={edited.senderName} onChange={(e) => setSettings({ ...edited, senderName: e.target.value })} className={`${inputCls} mt-1`} />
            </label>
            <label className={`block ${mutedCls}`}>
              Answers go to
              <input required type="email" maxLength={160} value={edited.replyTo} onChange={(e) => setSettings({ ...edited, replyTo: e.target.value })} className={`${inputCls} mt-1`} />
            </label>
            <label className={`block ${mutedCls}`}>
              Postal address, shown in every email. Many countries require it.
              <textarea required rows={3} minLength={10} maxLength={300} value={edited.postalAddress} onChange={(e) => setSettings({ ...edited, postalAddress: e.target.value })} className={`${inputCls} mt-1`} />
            </label>
            {roleCan(role, 'settings') && <button type="submit" disabled={busy || !settings} className={secondaryBtnCls}>{settings || !data.settings ? 'Save details' : 'Saved'}</button>}
          </fieldset>
        </form>
      </div>
    </div>
  );
}
