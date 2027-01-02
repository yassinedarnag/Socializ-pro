import { AUTO_NETWORKS, liveNetworks, type Links } from '../../utils/socialAccounts.ts';
import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, Building2, Copy, Globe, Link2, ListPlus, RefreshCw, Trash2, X } from 'lucide-react';
import { roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import { parsePersonas, parseVoice, type BrandProposal, type IntakeAnswers } from '../../utils/brandVoice.ts';
import type { CalendarStart } from '../../services/calendarStartService.ts';
import { CONTENT_LANGUAGES } from '../../utils/languages.ts';
import { useDialog } from '../useDialog.ts';
import { AgencyMark } from './AgencyMark.tsx';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { whatsApp } from './ReviewLinks.tsx';
import { fromDraft, toDraft, VoiceForm } from './VoiceForm.tsx';

interface Client {
  id: string;
  name: string;
  businessName: string;
  logoId: string | null;
  color: string | null;
  websiteUrl: string | null;
  links: Links;
  posts: { drafts: number; waiting: number; sentBack: number; approved: number; failed: number; published: number };
}
interface Intake {
  id: string;
  name: string;
  websiteUrl: string;
  status: 'waiting' | 'received' | 'ready';
  expired: boolean;
  answers: IntakeAnswers | null;
  proposal: BrandProposal | null;
  note: string;
}
export interface AgencyData {
  limits: { plan: string; used: number; limit: number; remaining: number };
  clients: Client[];
  intakes: Intake[];
  starts: CalendarStart[];
}
type ApiCall = (url: string, init?: RequestInit) => Promise<any>;
type Notify = (msg: string, tone?: 'success' | 'error' | 'info') => void;

export function useAgency(workspaceId: string, apiCall: ApiCall, refresh: number) {
  const [data, setData] = useState<AgencyData | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try {
      setData(await apiCall(`/api/customer/agency?workspaceId=${encodeURIComponent(workspaceId)}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your clients.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, refresh]);
  return { data, error, load };
}

interface AgencyClientsProps {
  workspaceId: string;
  role: CustomerRole;
  linkBase: string;
  liveRefreshTick: number;
  apiCall: ApiCall;
  notify: Notify;
  onCopy: (text: string) => Promise<void>;
  onOpenClient: (workspaceId: string) => void;
}

/** Every client at a glance, and the way in for new ones. */
export function AgencyClients({ workspaceId, role, linkBase, liveRefreshTick, apiCall, notify, onCopy, onOpenClient }: AgencyClientsProps) {
  const { data, error, load } = useAgency(workspaceId, apiCall, liveRefreshTick);
  const [way, setWay] = useState<'website' | 'form' | 'list'>('website');
  const [name, setName] = useState('');
  const [site, setSite] = useState('');
  const [lines, setLines] = useState('');
  const [busy, setBusy] = useState('');
  const [formLink, setFormLink] = useState<{ name: string; url: string; kind: 'form' | 'calendar' } | null>(null);
  /** Make 30 days of posts at once, without a check in between. And who sees them first. */
  const [auto, setAuto] = useState(false);
  const [toClient, setToClient] = useState(false);
  const [checking, setChecking] = useState<Intake | null>(null);
  const [deleting, setDeleting] = useState<Client | null>(null);
  const post = (path: string, body: object = {}) => apiCall(`/api/customer/agency${path}`, { method: 'POST', body: JSON.stringify({ workspaceId, ...body }) });

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      await load();
      setBusy('');
    }
  };
  const working = data?.starts.some((s) => s.status === 'working');
  useEffect(() => {
    if (!working) return;
    const timer = window.setInterval(() => void load(), 3000);
    return () => window.clearInterval(timer);
  }, [working, load]);
  /** One after the other: each reads a website and asks AI once. */
  const read = async (intakes: Array<{ id: string; name: string }>) => {
    const failed: string[] = [];
    for (const [i, intake] of intakes.entries()) {
      setBusy(intakes.length > 1 ? `Reading ${i + 1} of ${intakes.length}…` : 'Reading…');
      try {
        await post(`/intakes/${intake.id}/read`);
      } catch {
        failed.push(intake.name);
      }
    }
    if (failed.length > 0) notify(`Could not read: ${failed.join(', ')}. Try again below.`, 'error');
  };
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    void run('Reading…', async () => {
      if (way === 'form') {
        const r = await post('/intake-link', { name: name.trim(), autoStart: auto ? (toClient ? 'client' : 'team') : '' });
        setFormLink({ name: name.trim(), url: `${linkBase}/?intake=${encodeURIComponent(r.token)}`, kind: 'form' });
        setName('');
        return;
      }
      if (way === 'website' && auto) {
        const r = await post('/start', { name: name.trim(), websiteUrl: site.trim(), toClient });
        setFormLink(r.token ? { name: name.trim(), url: `${linkBase}/?approveBoard=${encodeURIComponent(r.token)}`, kind: 'calendar' } : null);
        setName('');
        setSite('');
        return;
      }
      const clean = (s: string) => s.replace(/[,;\t\n]/g, ' ').trim();
      const r = await post('/intakes', { lines: way === 'list' ? lines : [clean(name), clean(site)].filter(Boolean).join(', ') });
      if (r.problems.length > 0) notify(`Not understood: ${r.problems.join(' | ')}`, 'error');
      setName('');
      setSite('');
      setLines('');
      await load();
      await read(r.intakes);
    });
  };

  const header = (
    <div>
      <h1 className="font-display text-2xl font-bold tracking-tight">Agency clients</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Every client has a workspace of its own: brand, voice, pictures, accounts, posts and customers. Nothing is shared between them. They use your plan.</p>
    </div>
  );
  if (!data) return <div className="space-y-5">{header}{error ? <p role="alert" className={`${cardCls} text-sm`}>{error} <button type="button" onClick={() => void load()} className="cursor-pointer underline">Try again</button></p> : <p role="status" className={`${cardCls} text-sm`}>Loading your clients…</p>}</div>;
  const { limits } = data;
  const tabs = [['website', 'From a website', Globe], ['form', 'Send a form', Link2], ['list', 'Several at once', ListPlus]] as const;

  return (
    <div className="space-y-6">
      {header}
      <section className={`${cardCls} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-semibold">New client</h2>
          <span className={`${mutedCls} tabular-nums`}>{limits.used} of {limits.limit} clients on your plan</span>
        </div>
        {limits.remaining === 0 && <p className="flex gap-2 text-sm"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Your plan has no room for another client. You can prepare new ones, and add them after choosing a bigger plan under Plan &amp; Usage.</p>}
        <div role="group" aria-label="How to add a client" className="flex flex-wrap gap-2">
          {tabs.map(([id, label, Icon]) => <button key={id} type="button" aria-pressed={way === id} onClick={() => setWay(id)} className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl px-3.5 text-[13px] font-semibold ${way === id ? 'seg-on' : 'day-empty'}`}><Icon className="h-4 w-4" /> {label}</button>)}
        </div>
        <form onSubmit={add} className="space-y-3">
          <p className={mutedCls}>
            {way === 'website' && 'We read the website, and AI proposes the brand voice, typical customers and topics. You check everything before the client is added. Uses 5 AI credits.'}
            {way === 'form' && 'Your client fills in a short form. As soon as it arrives, we read the website and prepare the proposal. The link works for 30 days.'}
            {way === 'list' && 'One client on each line: name, website. Up to 20 at once. Uses 5 AI credits for each website.'}
          </p>
          {way === 'list' ? (
            <textarea aria-label="Clients" required rows={5} maxLength={6000} value={lines} onChange={(e) => setLines(e.target.value)} placeholder={'Atlas Bakery, www.atlasbakery.com\nNour Clinic, www.nourclinic.com'} className={`${inputCls} font-mono`} dir="ltr" />
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input aria-label="Name of the client" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name of the client" className={inputCls} />
              {way === 'website' && <input aria-label="Website" inputMode="url" maxLength={300} value={site} onChange={(e) => setSite(e.target.value)} placeholder="www.example.com" className={inputCls} />}
            </div>
          )}
          {way !== 'list' && (
            <div className="space-y-2">
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0" /> <span>Add the client and write 30 days of posts at once, without my check. Uses up to 125 AI credits and 30 posts of your plan.</span></label>
              {auto && <label className="ms-6 flex items-start gap-2 text-sm"><input type="checkbox" checked={toClient} onChange={(e) => setToClient(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0" /> <span>Show them to the client at once. They can approve them and change them with AI.</span></label>}
            </div>
          )}
          <button type="submit" disabled={busy !== ''} className={`${primaryBtnCls} min-h-10`}>{busy || (way === 'website' && auto ? 'Create the calendar' : way === 'form' ? 'Create the form link' : 'Read and prepare')}</button>
        </form>
        {formLink && (
          <div role="status" className="space-y-2 rounded-xl border border-orange-500/60 p-3">
            <p className="text-sm font-semibold">{formLink.kind === 'form' ? `Send this form to ${formLink.name}` : `The calendar of ${formLink.name}`}</p>
            {formLink.kind === 'calendar' && <p className={mutedCls}>This link opens as soon as the calendar is ready. It is shown only now.</p>}
            <p className="break-all font-mono text-xs">{formLink.url}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void onCopy(formLink.url)} className={primaryBtnCls}><Copy className="h-3.5 w-3.5" /> Copy link</button>
              <a href={whatsApp(formLink.url)} target="_blank" rel="noreferrer" className={secondaryBtnCls}>Send with WhatsApp</a>
              <button type="button" onClick={() => setFormLink(null)} className={secondaryBtnCls}>Done</button>
            </div>
          </div>
        )}
      </section>

      {data.starts.length > 0 && (
        <section aria-label="Calendars" className={`${cardCls} space-y-3`}>
          <h2 className="font-display text-base font-semibold">30-day calendars</h2>
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {data.starts.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="truncate text-sm font-medium">{s.name}</p>
                  {s.status === 'working' ? <p role="status" className={mutedCls}>AI is reading the website and writing the posts…</p> : s.status === 'failed' ? <p className="text-sm font-semibold text-rose-700 dark:text-rose-300">{s.note}</p> : <p className={mutedCls}><span>{s.saved} posts, ready in {s.seconds} seconds.</span> <span>{s.toClient ? 'The client can look at them.' : 'They wait as drafts for you.'}</span> {s.note.split('\n').map((n) => <span key={n}>{n} </span>)}</p>}
                </div>
                {s.status === 'failed' && <button type="button" disabled={busy !== ''} onClick={() => void run('…', () => post(`/starts/${s.id}/retry`))} className={secondaryBtnCls}><RefreshCw className="h-3.5 w-3.5" /> Try again</button>}
                {s.status === 'ready' && s.clientId && <button type="button" onClick={() => onOpenClient(s.clientId!)} className={secondaryBtnCls}>Open <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" /></button>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.intakes.length > 0 && (
        <section className={`${cardCls} space-y-3`}>
          <h2 className="font-display text-base font-semibold">Being prepared ({data.intakes.length})</h2>
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {data.intakes.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="truncate text-sm font-medium">{i.name}</p>
                  <p className={`${mutedCls} break-words`}>{i.expired ? 'The form link has expired.' : i.status === 'waiting' ? 'Waiting for the form' : i.status === 'received' ? 'Not read yet' : i.note}</p>
                </div>
                <div className="flex gap-2">
                  {i.status !== 'waiting' && <button type="button" disabled={busy !== ''} onClick={() => void run('Reading…', () => read([i]))} className={secondaryBtnCls}><RefreshCw className="h-3.5 w-3.5" /> {i.status === 'ready' ? 'Read again' : 'Read now'}</button>}
                  {i.status === 'ready' && <button type="button" onClick={() => setChecking(i)} className={primaryBtnCls}>Check and add</button>}
                  <button type="button" disabled={busy !== ''} aria-label={`Remove ${i.name}`} onClick={() => { if (window.confirm(`Remove ${i.name} from this list?`)) void run('…', () => apiCall(`/api/customer/agency/intakes/${i.id}?workspaceId=${encodeURIComponent(workspaceId)}`, { method: 'DELETE' })); }} className="cursor-pointer p-2 text-slate-500 hover:text-rose-500"><Trash2 className="h-4 w-4" /></button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.clients.length === 0 ? (
        <div className={`${cardCls} space-y-2 text-center`}>
          <Building2 className="mx-auto h-8 w-8 opacity-60" />
          <p className="text-sm font-medium">No clients yet.</p>
          <p className={mutedCls}>Your own workspace stays as it is. Add the first business you work for above.</p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.clients.map((c) => (
            <li key={c.id} className={`${cardCls} flex flex-col gap-4`}>
              <div className="flex items-center gap-3">
                <AgencyMark brand={{ name: c.businessName, logoId: c.logoId, color: c.color ?? '#1c4b80' }} className="h-12 w-12" />
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-base font-semibold">{c.businessName}</h3>
                  <p className={`truncate ${mutedCls}`}>{Object.values(c.links).includes('expired') ? `Connect again: ${AUTO_NETWORKS.filter((n) => c.links[n] === 'expired').join(', ')}` : liveNetworks(c.links).length > 0 ? `Connected: ${liveNetworks(c.links).join(', ')}` : 'No network connected'}</p>
                </div>
                {role === 'owner' && <button type="button" aria-label={`Delete ${c.name}`} onClick={() => setDeleting(c)} className="cursor-pointer p-2 text-slate-500 hover:text-rose-500"><Trash2 className="h-4 w-4" /></button>}
              </div>
              {(c.posts.sentBack > 0 || c.posts.failed > 0) && (
                <p className="flex gap-2 text-sm font-semibold text-rose-700 dark:text-rose-300"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{[c.posts.sentBack > 0 && `Changes wanted: ${c.posts.sentBack}`, c.posts.failed > 0 && `Not published: ${c.posts.failed}`].filter(Boolean).join(' · ')}</span></p>
              )}
              <dl className="grid grid-cols-4 gap-2 text-center">
                {[{ label: 'Drafts', n: c.posts.drafts }, { label: 'With client', n: c.posts.waiting }, { label: 'Approved', n: c.posts.approved }, { label: 'Out this month', n: c.posts.published }].map(({ label, n }) => (
                  <div key={label} className="flex flex-col-reverse justify-end"><dt className="text-xs">{label}</dt><dd className="text-xl font-bold tabular-nums">{n}</dd></div>
                ))}
              </dl>
              <button type="button" onClick={() => onOpenClient(c.id)} className={`${secondaryBtnCls} mt-auto min-h-10 w-full`}>Open {c.businessName} <ArrowRight className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      )}

      {checking && <ProposalDialog key={checking.id} intake={checking} full={limits.remaining === 0} onClose={() => setChecking(null)} onAdd={async (proposal) => { const r = await post(`/intakes/${checking.id}/accept`, { proposal }); setChecking(null); notify(`${r.client.name} is added.`, 'success'); await load(); }} />}
      {deleting && roleCan(role, 'billing') && <DeleteDialog client={deleting} onClose={() => setDeleting(null)} onDelete={async (confirmName) => { await apiCall(`/api/customer/agency/clients/${deleting.id}`, { method: 'DELETE', body: JSON.stringify({ workspaceId, confirmName }) }); setDeleting(null); notify('The client is deleted.', 'success'); await load(); }} />}
    </div>
  );
}

function Dialog({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const box = useDialog(onClose);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6">
      <div ref={box} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} className="panel max-h-full w-full max-w-3xl space-y-5 overflow-y-auto p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold">{label}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="cursor-pointer p-2"><X className="h-4 w-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function useSend() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setBusy(false);
    }
  };
  return { busy, send, problem: error && <p role="alert" className="text-sm font-semibold text-rose-700 dark:text-rose-300">{error}</p> };
}

/** What AI made of the website. A person reads and changes it before it becomes the brand of a client. */
function ProposalDialog({ intake, full, onClose, onAdd }: { intake: Intake; full: boolean; onClose: () => void; onAdd: (proposal: object) => Promise<void> }) {
  const p = intake.proposal!;
  const [kit, setKit] = useState({ ...p, contentPillars: p.contentPillars.join(', ') });
  const [voice, setVoice] = useState(() => toDraft(parseVoice(p.voiceProfile), parsePersonas(p.personas)));
  const { busy, send, problem } = useSend();
  const set = (patch: Partial<typeof kit>) => setKit((k) => ({ ...k, ...patch }));
  const label = 'block text-sm font-semibold';
  const field = `${inputCls} mt-1.5 font-normal`;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void send(() => onAdd({ ...kit, contentPillars: kit.contentPillars.split(/[,،]/).map((x) => x.trim()).filter(Boolean), ...fromDraft(voice) }));
  };
  return (
    <Dialog label="Check the new client" onClose={onClose}>
      <p className="text-sm">{intake.note}</p>
      {intake.answers?.contactName && <p className={mutedCls}>Form sent by {intake.answers.contactName}</p>}
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className={label}>Business name<input required maxLength={100} value={kit.businessName} onChange={(e) => set({ businessName: e.target.value })} className={field} /></label>
          <label className={label}>Industry<input maxLength={80} dir="auto" value={kit.industry} onChange={(e) => set({ industry: e.target.value })} className={field} /></label>
          <label className={label}>Ideal customer audience<textarea rows={3} dir="auto" maxLength={400} value={kit.targetAudience} onChange={(e) => set({ targetAudience: e.target.value })} className={field} /></label>
          <label className={label}>Main offer<textarea rows={3} dir="auto" maxLength={400} value={kit.primaryOffer} onChange={(e) => set({ primaryOffer: e.target.value })} className={field} /></label>
          <label className={label}>Brand voice<textarea rows={2} dir="auto" maxLength={300} value={kit.brandVoice} onChange={(e) => set({ brandVoice: e.target.value })} className={field} /></label>
          <label className={label}>Topics to post about, with commas<textarea rows={2} dir="auto" maxLength={600} value={kit.contentPillars} onChange={(e) => set({ contentPillars: e.target.value })} className={field} /></label>
          <label className={label}>Language AI writes in<select value={kit.contentLanguage} onChange={(e) => set({ contentLanguage: e.target.value })} className={field}>{CONTENT_LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></label>
        </div>
        <VoiceForm draft={voice} onChange={setVoice} />
        {problem}
        {full && <p className="text-sm font-semibold">Your plan has no room for another client.</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy || full || !kit.businessName.trim()} className={`${primaryBtnCls} min-h-11`}>{busy ? 'Saving…' : 'Add this client'}</button>
          <button type="button" onClick={onClose} className={`${secondaryBtnCls} min-h-11`}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}

function DeleteDialog({ client, onClose, onDelete }: { client: Client; onClose: () => void; onDelete: (confirmName: string) => Promise<void> }) {
  const [typed, setTyped] = useState('');
  const { busy, send, problem } = useSend();
  return (
    <Dialog label="Delete this client?" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void send(() => onDelete(typed)); }} className="space-y-4">
        <p className="text-sm">This deletes all posts, pictures, videos, customers and results of {client.name} for good. Nobody can bring them back.</p>
        <label className="block text-sm font-semibold">Type {client.name} to confirm<input value={typed} onChange={(e) => setTyped(e.target.value)} className={`${inputCls} mt-1.5 font-normal`} /></label>
        {problem}
        <div className="flex gap-2">
          <button type="submit" data-area="loss" disabled={busy || typed.trim() !== client.name} className={`${primaryBtnCls} min-h-11`}>{busy ? 'Deleting…' : 'Delete for good'}</button>
          <button type="button" onClick={onClose} className={`${secondaryBtnCls} min-h-11`}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}
