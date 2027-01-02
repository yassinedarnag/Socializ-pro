import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Copy, ExternalLink, Plus, RefreshCw, Send, Settings2, Trash2, UserPlus } from 'lucide-react';
import { roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import { dateLocale } from '../../i18n/index.ts';
import type { Section } from '../../utils/businessIntelligence.ts';
import { INBOX_CHANNELS, MAX_REPLY, type Intent } from '../../utils/inbox.ts';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';

interface Message {
  id: string;
  source: 'form' | 'pasted' | 'tool' | 'network';
  networkKind: 'comment' | 'message' | null;
  channel: string;
  author: string;
  contact: string;
  link: string;
  body: string;
  intent: Intent | null;
  urgent: boolean;
  reason: string;
  sortedBy: 'ai' | 'rules' | 'person' | null;
  reply: string;
  replyBy: 'ai' | 'template' | 'person' | null;
  status: 'open' | 'sending' | 'answered' | 'closed';
  sentVia: 'email' | 'tool' | 'network' | 'person' | null;
  autoReplied: boolean;
  error: string;
  clientId: string | null;
  createdAt: string;
  email: string | null;
  way: 'email' | 'tool' | 'network' | null;
}
interface Data {
  messages: Message[];
  counts: { open: number; urgent: number };
  settings: { autoReply: boolean; autoReplyNote: string; replyUrl: string; connected: boolean; emailMode: 'live' | 'test' | 'off'; networks: string[] };
}
interface InboxWorkspaceProps {
  workspaceId: string;
  role: CustomerRole;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onCopy: (text: string) => Promise<void>;
  onOpenSection: (section: Section) => void;
}

const KINDS = [
  { id: 'lead', label: 'Wants to buy' },
  { id: 'support', label: 'Needs help' },
  { id: 'feedback', label: 'Opinion' },
  { id: 'other', label: 'Something else' },
  { id: 'spam', label: 'Spam' },
] as const;
const FILTERS = [
  { id: 'open', label: 'To answer' },
  { id: 'urgent', label: 'Urgent' },
  { id: 'done', label: 'Done' },
  { id: 'spam', label: 'Spam' },
] as const;
type Filter = (typeof FILTERS)[number]['id'];
const SOURCE = { form: 'Form on your website', pasted: 'Pasted by hand', tool: 'Connected tool', network: 'Message' } as const;
const SORTED = { ai: 'Sorted by AI', rules: 'Sorted by simple words, without AI', person: 'Sorted by your team' } as const;
const isOpen = (m: Message) => m.status === 'open' || m.status === 'sending';
const shows = (f: Filter, m: Message) => (f === 'spam' ? m.intent === 'spam' : m.intent !== 'spam' && (f === 'done' ? !isOpen(m) : isOpen(m) && (f === 'open' || m.urgent)));

export function InboxWorkspace({ workspaceId, role, liveRefreshTick, apiCall, notify, onCopy, onOpenSection }: InboxWorkspaceProps) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('open');
  const [panel, setPanel] = useState<'paste' | 'settings' | null>(null);
  const [busy, setBusy] = useState('');
  const mayAnswer = roleCan(role, 'leads');

  const load = useCallback(async () => {
    try {
      setData(await apiCall(`/api/customer/inbox?workspaceId=${encodeURIComponent(workspaceId)}`));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your messages.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);

  const send = (path: string, method = 'POST', body: object = {}) => apiCall(`/api/customer/inbox${path}`, { method, body: JSON.stringify({ workspaceId, ...body }) });
  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    try {
      await fn();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      await load();
      setBusy('');
    }
  };

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">Message Inbox</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Messages and comments, sorted by what people want, with an answer already drafted.</p>
      </div>
      {data && (
        <div className="flex flex-wrap gap-2">
          {mayAnswer && <button type="button" aria-expanded={panel === 'paste'} onClick={() => setPanel(panel === 'paste' ? null : 'paste')} className={primaryBtnCls}><Plus className="h-3.5 w-3.5" /> Add messages</button>}
          <button type="button" aria-expanded={panel === 'settings'} onClick={() => setPanel(panel === 'settings' ? null : 'settings')} className={secondaryBtnCls}><Settings2 className="h-3.5 w-3.5" /> Connect & settings</button>
        </div>
      )}
    </div>
  );
  if (!data) {
    return (
      <div className="space-y-5">
        {header}
        <div role={error ? 'alert' : 'status'} className={`${cardCls} space-y-3 text-center text-sm`}>
          <p>{error || 'Loading…'}</p>
          {error && <button type="button" onClick={() => void load()} className={secondaryBtnCls}><RefreshCw className="h-3.5 w-3.5" /> Try again</button>}
        </div>
      </div>
    );
  }
  const shown = data.messages.filter((m) => shows(filter, m));
  return (
    <div className="space-y-5">
      {header}
      {panel === 'paste' && <Paste busy={busy} onAdd={(channel, text) => run('paste', async () => {
        const r = await send('', 'POST', { channel, text });
        notify(r.added === 1 ? 'One message added. It is being sorted.' : `${r.added} messages added. They are being sorted.`, 'success');
        setPanel(null);
      })} />}
      {panel === 'settings' && <InboxSettings settings={data.settings} maySave={roleCan(role, 'settings')} busy={busy} run={run} send={send} notify={notify} onCopy={onCopy} />}
      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)} className={`min-h-10 cursor-pointer rounded-xl px-3.5 text-[13px] font-semibold ${filter === f.id ? 'seg-on ring-2 ring-orange-600' : 'btn-quiet'}`}>
            <span>{f.label}</span> <span className="tabular-nums">{data.messages.filter((m) => shows(f.id, m)).length}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 && (
        <div className={`${cardCls} space-y-2 text-center text-sm text-slate-500`}>
          <p>{data.messages.length === 0 ? 'No messages yet. Messages from the forms on your pages appear here by themselves.' : 'Nothing here.'}</p>
          {data.messages.length === 0 && <p className={mutedCls}>{data.settings.networks.length > 0 ? `New comments and messages from ${data.settings.networks.join(' and ')} appear here as well.` : 'Comments and messages from social networks arrive only from connected accounts. Until then, paste them here or connect a tool such as Zapier or Make.'}</p>}
        </div>
      )}
      {shown.map((m) => <MessageCard key={m.id} m={m} mayAnswer={mayAnswer} busy={busy} run={run} send={send} notify={notify} onCopy={onCopy} onOpenLead={() => onOpenSection('leads')} />)}
    </div>
  );
}

interface Work {
  busy: string;
  run: (what: string, fn: () => Promise<void>) => Promise<void>;
  send: (path: string, method?: string, body?: object) => Promise<any>;
  notify: InboxWorkspaceProps['notify'];
  onCopy: (text: string) => Promise<void>;
}

function MessageCard({ m, mayAnswer, busy, run, send, notify, onCopy, onOpenLead }: Work & { m: Message; mayAnswer: boolean; onOpenLead: () => void }) {
  // What the person typed wins over what arrives later.
  const [typed, setTyped] = useState<string | null>(null);
  const reply = typed ?? m.reply;
  const open = isOpen(m);
  const off = busy !== '' || m.status === 'sending';
  const answer = () =>
    void run(m.id, async () => {
      const r = await send(`/${m.id}/reply`, 'POST', { text: reply.trim() });
      notify(r.way === 'email' ? 'Your answer is on its way by email.' : r.way === 'network' ? `Your answer is on ${m.channel}.` : 'Your tool has the answer.', 'success');
    });
  const change = (patch: object) => void run(m.id, async () => void (await send(`/${m.id}`, 'PATCH', patch)));
  const byHand = () =>
    void run(m.id, async () => {
      await onCopy(reply.trim());
      if (m.link) window.open(m.link, '_blank', 'noreferrer');
    });
  const remove = () => {
    if (!window.confirm('Delete this message?')) return;
    void run(m.id, async () => void (await send(`/${m.id}`, 'DELETE')));
  };
  const lead = () =>
    void run(m.id, async () => {
      await send(`/${m.id}/lead`);
      notify('Added to your leads.', 'success');
    });
  return (
    <article aria-label={m.author || m.contact || m.channel} className={`${cardCls} space-y-3 ${m.urgent && open ? 'ring-2 ring-rose-600' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm font-bold">
            {m.urgent && <span className="inline-flex items-center gap-1 rounded-full bg-rose-700 px-2 py-0.5 text-xs text-white"><AlertTriangle className="h-3 w-3" /> <span>Urgent</span></span>}
            <span dir="auto">{m.author || m.contact || 'Someone'}</span>
            {m.author && m.contact && <span dir="ltr" className={`font-normal ${mutedCls}`}>{m.contact}</span>}
          </p>
          <p className={mutedCls}><span>{m.channel}</span>{' · '}<span>{m.networkKind === 'comment' ? 'Public comment' : SOURCE[m.source]}</span>{' · '}<span dir="auto">{new Date(m.createdAt).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' })}</span></p>
        </div>
        {m.intent === null ? <span role="status" className={mutedCls}>Being sorted…</span> : (
          <select aria-label="What this person wants" disabled={!mayAnswer || off} value={m.intent} onChange={(e) => change({ intent: e.target.value })} className="field min-h-9 px-2.5 text-[13px]">
            {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
        )}
      </div>
      <p dir="auto" className="text-sm whitespace-pre-wrap break-words">{m.body}</p>
      {m.sortedBy && <p className={mutedCls}><span>{SORTED[m.sortedBy]}</span>{m.reason && <>{': '}<span dir="auto">{m.reason}</span></>}</p>}
      {open && m.intent && m.intent !== 'spam' && (
        <div className="space-y-2">
          <label className="block text-sm font-semibold">
            Your answer
            <textarea dir="auto" rows={3} maxLength={MAX_REPLY} readOnly={!mayAnswer} value={reply} onChange={(e) => setTyped(e.target.value)} className={`${inputCls} mt-1.5 font-normal`} />
          </label>
          {typed === null && m.replyBy !== 'person' && reply && <p className={mutedCls}>{m.replyBy === 'ai' ? 'Written by AI from your Brand Kit. Read it before you send it.' : 'A simple text that promises nothing. Make it your own.'}</p>}
          {m.source === 'network' && m.networkKind === 'message' && !m.way && <p className={mutedCls}>{`${m.channel} lets a business answer only within 24 hours. Open ${m.channel} to answer there.`}</p>}
          {m.error && <p role="alert" className="text-sm font-semibold text-rose-700 dark:text-rose-300">{m.error}</p>}
        </div>
      )}
      {!open && m.reply && m.status === 'answered' && m.sentVia !== 'person' && <p dir="auto" className="rounded-xl bg-slate-100 p-3.5 text-sm whitespace-pre-wrap dark:bg-slate-800/60">{m.reply}</p>}
      {m.status === 'answered' && (
        <p className={mutedCls}>
          <span>{m.sentVia === 'person' ? 'Answered by your team in the app of the network' : m.sentVia === 'network' ? `Answered on ${m.channel}` : m.sentVia === 'tool' ? 'Answered through your tool' : m.email === 'sent' || m.email === 'delivered' ? 'Answered by email' : m.email === 'failed' || m.email === 'bounced' || m.email === 'complained' || m.email === 'skipped' ? 'The email could not be delivered' : m.email === 'test' ? 'Test mode: the email was not sent' : 'The email is waiting to be sent'}</span>
          {m.autoReplied && <>{' · '}<span>Automatic answer</span></>}
        </p>
      )}
      {mayAnswer && (
        <div className="flex flex-wrap items-center gap-2">
          {open && m.intent && m.intent !== 'spam' && (m.way ? (
            <button type="button" disabled={off || !reply.trim()} onClick={answer} className={primaryBtnCls}><Send className="h-3.5 w-3.5 rtl:-scale-x-100" /> {m.status === 'sending' ? 'Sending…' : m.way === 'email' ? 'Send by email' : m.way === 'network' ? (m.networkKind === 'comment' ? 'Answer publicly' : `Send on ${m.channel}`) : 'Send through your tool'}</button>
          ) : (
            <button type="button" disabled={off || !reply.trim()} onClick={byHand} className={primaryBtnCls}><Copy className="h-3.5 w-3.5" /> {m.link ? 'Copy and open' : 'Copy the answer'}</button>
          ))}
          {open && m.intent !== 'spam' && <button type="button" disabled={off} onClick={() => change({ status: 'answered' })} className={secondaryBtnCls}>I answered it</button>}
          {open && <button type="button" disabled={off} onClick={() => change({ status: 'closed' })} className={secondaryBtnCls}>No answer needed</button>}
          {!open && <button type="button" disabled={off} onClick={() => change({ status: 'open' })} className={secondaryBtnCls}>Open again</button>}
          {m.clientId ? <button type="button" onClick={onOpenLead} className={secondaryBtnCls}><UserPlus className="h-3.5 w-3.5" /> See the lead</button> : m.intent !== 'spam' && <button type="button" disabled={off} onClick={lead} className={secondaryBtnCls}><UserPlus className="h-3.5 w-3.5" /> Make it a lead</button>}
          {open && m.intent && m.intent !== 'spam' && <button type="button" disabled={off} onClick={() => change({ urgent: !m.urgent })} className={secondaryBtnCls}>{m.urgent ? 'Not urgent' : 'Mark as urgent'}</button>}
          {m.link && <a href={m.link} target="_blank" rel="noreferrer" className={secondaryBtnCls}><ExternalLink className="h-3.5 w-3.5" /> Open</a>}
          <button type="button" aria-label="Delete this message" disabled={off} onClick={remove} className={`${secondaryBtnCls} ms-auto min-h-8`}><Trash2 className="h-4 w-4" /></button>
        </div>
      )}
    </article>
  );
}

function Paste({ busy, onAdd }: { busy: string; onAdd: (channel: string, text: string) => Promise<void> }) {
  const [channel, setChannel] = useState<string>('Instagram');
  const [text, setText] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); void onAdd(channel, text); }} className={`${cardCls} space-y-3`}>
      <label className="block text-sm font-semibold">
        Where from?
        <select value={channel} onChange={(e) => setChannel(e.target.value)} className={`${inputCls} mt-1.5 max-w-60 font-normal`}>{INBOX_CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}</select>
      </label>
      <label className="block text-sm font-semibold">
        Messages
        <textarea required dir="auto" rows={5} maxLength={20000} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Nadia: How much is the cake?\n\nYassin: Are you open on Sunday?'} className={`${inputCls} mt-1.5 font-normal`} />
        <span className={`mt-1 block font-normal ${mutedCls}`}>Leave an empty line between two messages. The name in front is optional.</span>
      </label>
      <button type="submit" disabled={busy !== '' || !text.trim()} className={primaryBtnCls}>{busy === 'paste' ? 'Adding…' : 'Add and sort'}</button>
    </form>
  );
}

function InboxSettings({ settings, maySave, busy, run, send, notify, onCopy }: Work & { settings: Data['settings']; maySave: boolean }) {
  const [form, setForm] = useState(() => ({ autoReply: settings.autoReply, autoReplyNote: settings.autoReplyNote, replyUrl: settings.replyUrl }));
  const [address, setAddress] = useState('');
  const create = () => {
    if (settings.connected && !window.confirm('Make a new address? The old one stops working at once.')) return;
    void run('address', async () => setAddress(`${window.location.origin}${(await send('/address')).path}`));
  };
  const disconnect = () => {
    if (!window.confirm('Switch this address off? Your tool can no longer send messages here.')) return;
    void run('address', async () => {
      await send('/address', 'DELETE');
      setAddress('');
    });
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void run('settings', async () => {
      await send('/settings', 'PATCH', form);
      notify('Saved.', 'success');
    });
  };
  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
      <section aria-label="Connect a tool" className={`${cardCls} space-y-3`}>
        <h2 className="font-display text-base font-bold">Connect a tool</h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">A tool such as Zapier or Make can send new comments and messages to your secret address. What it can read depends on that tool and on the network.</p>
        {address ? (
          <>
            <p dir="ltr" className="rounded-xl bg-slate-100 p-3 font-mono text-xs break-all dark:bg-slate-800/60">{address}</p>
            <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">Copy it now. It is shown only once. Whoever has it can put messages into your inbox.</p>
            <button type="button" onClick={() => void onCopy(address)} className={secondaryBtnCls}><Copy className="h-3.5 w-3.5" /> Copy the address</button>
          </>
        ) : <p className={mutedCls}>{settings.connected ? 'An address is active.' : 'No address yet.'}</p>}
        <p className={mutedCls}>Send a POST request with JSON:</p>
        <pre dir="ltr" className="overflow-x-auto rounded-xl bg-slate-100 p-3 text-xs dark:bg-slate-800/60">{'{ "id": "123", "channel": "Instagram",\n  "author": "@nadia", "text": "How much?",\n  "link": "https://…" }'}</pre>
        {maySave && (
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy !== ''} onClick={create} className={settings.connected ? secondaryBtnCls : primaryBtnCls}>{settings.connected ? 'New address' : 'Make my address'}</button>
            {settings.connected && <button type="button" disabled={busy !== ''} onClick={disconnect} className={secondaryBtnCls}>Switch it off</button>}
          </div>
        )}
      </section>
      <form onSubmit={save} aria-label="Answers" className={`${cardCls} space-y-4`}>
        <fieldset disabled={!maySave} className="space-y-4">
          <h2 className="font-display text-base font-bold">Answers</h2>
          <label className="block text-sm font-semibold">
            Address for answers (optional)
            <input dir="ltr" type="url" maxLength={500} value={form.replyUrl} onChange={(e) => setForm({ ...form, replyUrl: e.target.value })} placeholder="https://hooks.zapier.com/…" className={`${inputCls} mt-1.5 font-normal`} />
            <span className={`mt-1 block font-normal ${mutedCls}`}>Your answers to messages from the tool are sent there, and the tool posts them.</span>
          </label>
          <label className="flex cursor-pointer items-start gap-3 text-sm">
            <input type="checkbox" checked={form.autoReply} onChange={(e) => setForm({ ...form, autoReply: e.target.checked })} className="mt-0.5 h-5 w-5 shrink-0 accent-orange-600" />
            <span><span className="block font-semibold">Answer automatically</span><span className={mutedCls}>AI answers people who want to buy, need help or give an opinion, at most once a day each. Urgent messages always wait for a person. Answers to comments can be seen by everyone.</span></span>
          </label>
          {form.autoReply && (
            <label className="block text-sm font-semibold">
              Note under every automatic answer
              <input dir="auto" required maxLength={200} value={form.autoReplyNote} onChange={(e) => setForm({ ...form, autoReplyNote: e.target.value })} className={`${inputCls} mt-1.5 font-normal`} />
            </label>
          )}
          {settings.emailMode !== 'live' && <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">{settings.emailMode === 'off' ? 'Emails cannot be sent yet, so messages from your website cannot be answered from here.' : 'Emails are in test mode: nobody receives them.'}</p>}
        </fieldset>
        {maySave ? <button type="submit" disabled={busy !== ''} className={primaryBtnCls}>{busy === 'settings' ? 'Saving…' : 'Save'}</button> : <p className={mutedCls}>Your role can look at this, but not change it.</p>}
      </form>
    </div>
  );
}
