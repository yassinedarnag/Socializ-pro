import React, { useEffect, useState } from 'react';
import { CalendarDays, CheckCircle2, Loader2, Send } from 'lucide-react';
import { LanguagePicker } from '../../i18n/LanguagePicker.tsx';
import { LegalLinks } from '../LegalLinks.tsx';
import { AgencyMark, useTitle, type ShownBrand } from './AgencyMark.tsx';
import { cardCls, inputCls, mutedCls, primaryBtnCls } from './growthUi.ts';

const EMPTY = { name: '', websiteUrl: '', contactName: '', offer: '', audience: '', avoid: '' };

/** The form an agency sends to a new client. It needs no account and is sent once. */
export function IntakePage({ token }: { token: string }) {
  const [form, setForm] = useState<{ name: string; agency: ShownBrand | null; calendar: boolean } | null>(null);
  const [answers, setAnswers] = useState(EMPTY);
  const [state, setState] = useState<'open' | 'busy' | 'sent' | 'working' | 'ready'>('open');
  const [error, setError] = useState('');
  const url = `/api/public/intake/${encodeURIComponent(token)}`;
  useEffect(() => {
    let active = true;
    fetch(url)
      .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) }))
      .then(({ ok, body }) => {
        if (!active) return;
        if (!ok) return setError(body.error || 'Something went wrong. Please try again.');
        setForm(body);
        setAnswers((a) => ({ ...a, name: body.name }));
      })
      .catch(() => active && setError('Something went wrong. Please try again.'));
    return () => {
      active = false;
    };
  }, [url]);
  useEffect(() => {
    if (state !== 'working') return;
    const timer = window.setInterval(async () => {
      const r = await fetch(`${url}/progress`).then((x) => (x.ok ? x.json() : null), () => null);
      if (r && r.state !== 'working') setState(r.state);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [state, url]);
  useTitle(form ? (form.agency?.name ?? form.name) : 'Tell us about your business');

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setState('busy');
    setError('');
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(answers) });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error || 'Something went wrong. Please try again.');
      setState(body.calendar ? 'working' : 'sent');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
      setState('open');
    }
  };
  const set = (patch: Partial<typeof EMPTY>) => setAnswers((a) => ({ ...a, ...patch }));
  const label = 'block text-sm font-semibold';
  const field = `${inputCls} mt-1.5 font-normal`;

  return (
    <div data-area="customers" className="portal flex min-h-screen items-center justify-center p-4 text-slate-900 dark:text-slate-100">
      <div className={`${cardCls} w-full max-w-xl space-y-5 sm:!p-8`}>
        <div className="flex items-center justify-between gap-3">
          {form?.agency ? <span className="inline-flex min-w-0 items-center gap-2.5 font-semibold"><AgencyMark brand={form.agency} /> <span className="truncate">{form.agency.name}</span></span> : <span />}
          <LanguagePicker />
        </div>
        {state === 'working' ? (
          <div role="status" className="space-y-2">
            <Loader2 className="h-9 w-9 animate-spin text-orange-600 motion-reduce:animate-none" />
            <h1 className="font-display text-2xl font-bold">Your calendar is being written</h1>
            <p className="text-sm">We read your website and write your posts for the next 30 days. This can take a few minutes. Keep this page open.</p>
          </div>
        ) : state === 'ready' ? (
          <div role="status" className="space-y-4">
            <CheckCircle2 className="h-9 w-9 text-emerald-600 dark:text-emerald-400" />
            <h1 className="font-display text-2xl font-bold">Your calendar is ready</h1>
            <p className="text-sm">Look at each post, change what you like and approve it. Nothing goes out before you say yes.</p>
            <a href={`/?approveBoard=${encodeURIComponent(token)}`} className={`${primaryBtnCls} min-h-11 w-full`}><CalendarDays className="h-4 w-4" /> Open my calendar</a>
          </div>
        ) : state === 'sent' ? (
          <div role="status" className="space-y-2">
            <CheckCircle2 className="h-9 w-9 text-emerald-600 dark:text-emerald-400" />
            <h1 className="font-display text-2xl font-bold">Thank you!</h1>
            <p className="text-sm">Your answers are sent. You can close this page.</p>
          </div>
        ) : !form ? (
          <p role={error ? 'alert' : 'status'} className="text-sm">{error || 'Loading…'}</p>
        ) : (
          <form onSubmit={(e) => void send(e)} className="space-y-4">
            <div>
              <h1 className="font-display text-2xl font-bold">Tell us about your business</h1>
              <p className={`mt-1 ${mutedCls}`}>It takes two minutes. Your website helps us most, the rest is optional.</p>
              {form.calendar && <p className="mt-2 text-sm font-semibold">Right after this you see your posts for the next 30 days.</p>}
            </div>
            <label className={label}>Name of your business<input required maxLength={80} value={answers.name} onChange={(e) => set({ name: e.target.value })} className={field} /></label>
            <label className={label}>Website<input inputMode="url" maxLength={300} value={answers.websiteUrl} onChange={(e) => set({ websiteUrl: e.target.value })} placeholder="www.yourbusiness.com" className={field} /></label>
            <label className={label}>Your name<input maxLength={100} autoComplete="name" value={answers.contactName} onChange={(e) => set({ contactName: e.target.value })} className={field} /></label>
            <label className={label}>What do you sell?<textarea rows={2} dir="auto" maxLength={400} value={answers.offer} onChange={(e) => set({ offer: e.target.value })} className={field} /></label>
            <label className={label}>Who are your customers?<textarea rows={2} dir="auto" maxLength={400} value={answers.audience} onChange={(e) => set({ audience: e.target.value })} className={field} /></label>
            <label className={label}>Words we should never use<input dir="auto" maxLength={300} value={answers.avoid} onChange={(e) => set({ avoid: e.target.value })} placeholder="With commas between them" className={field} /></label>
            {error && <p role="alert" className="text-sm font-semibold text-rose-700 dark:text-rose-300">{error}</p>}
            <button type="submit" disabled={state === 'busy'} className={`${primaryBtnCls} min-h-11 w-full`}><Send className="h-4 w-4" /> {state === 'busy' ? 'Sending…' : 'Send'}</button>
            <p className={mutedCls}>We read your website and use your answers to prepare your content, partly with AI.</p>
            <LegalLinks className={mutedCls} />
          </form>
        )}
      </div>
    </div>
  );
}
