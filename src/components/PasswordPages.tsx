import React, { useState } from 'react';
import { logOut } from '../lib/firebase.ts';
import { MultiverseLogo } from './MultiverseBranding.tsx';
import { inputCls, primaryBtnCls, secondaryBtnCls } from './customer/growthUi.ts';

async function post(url: string, body: object): Promise<void> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || 'Something went wrong. Please try again.');
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="dark portal flex min-h-screen items-center justify-center p-5 text-slate-100">
      <main className="panel w-full max-w-md space-y-4 p-6 sm:p-8">
        <MultiverseLogo className="h-9 w-9" />
        <h1 className="font-display text-2xl font-bold">{title}</h1>
        {children}
      </main>
    </div>
  );
}

function useSend() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const send = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, done, setDone, send };
}

const Problem = ({ text }: { text: string }) => (text ? <p role="alert" className="text-sm font-semibold text-rose-300">{text}</p> : null);
const wide = 'min-h-11 w-full';

export function ForgotPasswordPage({ available, identifier, onBack }: { available: boolean; identifier: string; onBack: () => void }) {
  const [name, setName] = useState(identifier);
  const { busy, error, done, setDone, send } = useSend();
  const back = <button type="button" onClick={onBack} className={`${secondaryBtnCls} ${wide}`}>Back to sign in</button>;
  if (!available) {
    return (
      <Card title="Forgot your password?">
        <p className="text-sm">Password emails are not switched on yet. Please contact the person who runs this site.</p>
        {back}
      </Card>
    );
  }
  if (done) {
    return (
      <Card title="Look in your mailbox">
        <p role="status" className="text-sm">If there is an account for <strong className="break-all">{name.trim()}</strong>, an email with a link is on its way. The link works for 30 minutes.</p>
        <p className="text-sm">Nothing there after a few minutes? Look in your spam folder. If you signed up with Google, you have no password here: use “Continue with Google”.</p>
        {back}
        <button type="button" onClick={() => setDone(false)} className="min-h-9 w-full cursor-pointer text-sm font-semibold underline underline-offset-2">Try another address</button>
      </Card>
    );
  }
  return (
    <Card title="Forgot your password?">
      <form onSubmit={(e) => { e.preventDefault(); void send(() => post('/api/auth/password/forgot', { identifier: name })); }} className="space-y-4">
        <p className="text-sm">We send you a link to choose a new one.</p>
        <label className="block text-sm font-semibold">
          Email or username
          <input required autoFocus maxLength={200} autoComplete="username" value={name} onChange={(e) => setName(e.target.value)} className={`${inputCls} mt-1.5 font-normal`} />
        </label>
        <Problem text={error} />
        <button type="submit" disabled={busy} className={`${primaryBtnCls} ${wide}`}>{busy ? 'One moment…' : 'Send me the link'}</button>
      </form>
      {back}
    </Card>
  );
}

export function ResetPasswordPage({ token, signedIn, onDone }: { token: string; signedIn: boolean; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const { busy, error, setError, done, send } = useSend();
  if (done) {
    return (
      <Card title="Your password is changed">
        <p role="status" className="text-sm">You were signed out on all devices. Sign in with your new password.</p>
        <button type="button" onClick={onDone} className={`${primaryBtnCls} ${wide}`}>Go to sign in</button>
      </Card>
    );
  }
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== again) return setError('The two passwords are not the same.');
    void send(async () => {
      await post('/api/auth/password/reset', { token, password });
      if (signedIn) await logOut();
    });
  };
  const field = (label: string, value: string, set: (v: string) => void) => (
    <label className="block text-sm font-semibold">
      {label}
      <input type={show ? 'text' : 'password'} required minLength={8} maxLength={128} autoComplete="new-password" value={value} onChange={(e) => set(e.target.value)} className={`${inputCls} mt-1.5 font-normal`} />
    </label>
  );
  return (
    <Card title="Choose a new password">
      <form onSubmit={submit} className="space-y-4">
        {field('New password (8 characters or more)', password, setPassword)}
        {field('The same password again', again, setAgain)}
        <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show the password</label>
        <Problem text={error} />
        <button type="submit" disabled={busy} className={`${primaryBtnCls} ${wide}`}>{busy ? 'Saving…' : 'Save new password'}</button>
      </form>
      <button type="button" onClick={onDone} className={`${secondaryBtnCls} ${wide}`}>Back to sign in</button>
    </Card>
  );
}
