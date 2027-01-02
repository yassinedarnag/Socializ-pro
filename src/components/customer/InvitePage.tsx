import React, { useEffect, useState } from 'react';
import type { CustomerRole } from '../../config/customerRoles.ts';
import { ROLE_LABEL, ROLE_SUMMARY } from '../../config/customerRoles.ts';
import { authFetch, logOut, setLocalSession, signInWithGoogle, type LocalSessionUser } from '../../lib/firebase.ts';
import { LegalLinks } from '../LegalLinks.tsx';
import { MultiverseLogo } from '../MultiverseBranding.tsx';
import { AgencyMark, useHostBrand } from './AgencyMark.tsx';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';

interface Invitation {
  email: string;
  displayName: string;
  role: CustomerRole;
  workspaceName: string;
  hasAccount: boolean;
}

interface InvitePageProps {
  token: string;
  signedInEmail: string | null;
  /** Leaves the invitation. With a workspace id, opens that workspace. */
  onDone: (workspaceId?: string) => void;
}

async function post(url: string, body: unknown, send: (url: string, init: RequestInit) => Promise<Response> = fetch): Promise<any> {
  const res = await send(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || 'Something went wrong. Please try again.');
  return json;
}

export function InvitePage({ token, signedInEmail, onDone }: InvitePageProps) {
  const host = useHostBrand();
  const [invite, setInvite] = useState<Invitation | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    let active = true;
    post('/api/auth/invitation', { token })
      .then((i: Invitation) => {
        if (!active) return;
        setInvite(i);
        setName(i.displayName);
      })
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [token]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const accept = async () => onDone((await post('/api/customer/invitations/accept', { token }, authFetch)).workspaceId);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (invite!.hasAccount) {
        const session = await post('/api/auth/login', { identifier: invite!.email, password });
        setLocalSession(session.token, session.user as LocalSessionUser);
        await accept();
      } else {
        const session = await post('/api/auth/invitation/register', { token, displayName: name, password });
        setLocalSession(session.token, session.user as LocalSessionUser);
        onDone(session.workspaceId);
      }
    });
  };

  const matches = invite && signedInEmail?.toLowerCase() === invite.email;
  return (
    <div className="portal min-h-screen flex items-center justify-center p-5 text-slate-900 dark:text-slate-100">
      <div className={`${cardCls} w-full max-w-md space-y-4`}>
        {host === undefined ? null : host ? <span className="flex items-center gap-2.5 font-semibold"><AgencyMark brand={host} /> {host.name}</span> : <MultiverseLogo className="h-9 w-9" />}
        {!invite ? (
          error ? (
            <>
              <h1 className="font-display text-xl font-bold">This invitation does not work</h1>
              <p role="alert" className="text-sm">{error}</p>
              <button type="button" onClick={() => onDone()} className={secondaryBtnCls}>
                Go to sign in
              </button>
            </>
          ) : (
            <p role="status" className="text-sm">Opening your invitation…</p>
          )
        ) : (
          <>
            <div>
              <h1 className="font-display text-xl font-bold">Join {invite.workspaceName}</h1>
              <p className={`mt-1 ${mutedCls}`}>
                Invited: {invite.email} as {ROLE_LABEL[invite.role]}. {ROLE_SUMMARY[invite.role]}.
              </p>
            </div>
            {signedInEmail ? (
              matches ? (
                <button type="button" disabled={busy} onClick={() => void run(accept)} className={`${primaryBtnCls} w-full`}>
                  Accept invitation
                </button>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm">You are signed in as {signedInEmail}. Sign out to accept this invitation with the right account.</p>
                  <div className="flex gap-2">
                    <button type="button" disabled={busy} onClick={() => void run(logOut)} className={primaryBtnCls}>
                      Sign out
                    </button>
                    <button type="button" onClick={() => onDone()} className={secondaryBtnCls}>
                      Not now
                    </button>
                  </div>
                </div>
              )
            ) : (
              <>
                <form onSubmit={submit} className="space-y-3">
                  {!invite.hasAccount && (
                    <label className={`block ${mutedCls}`}>
                      Your name
                      <input required maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={`${inputCls} mt-1`} />
                    </label>
                  )}
                  <label className={`block ${mutedCls}`}>
                    {invite.hasAccount ? 'Your password' : 'Choose a password (8 characters or more)'}
                    <input
                      type="password"
                      required
                      minLength={invite.hasAccount ? undefined : 8}
                      maxLength={128}
                      autoComplete={invite.hasAccount ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={`${inputCls} mt-1`}
                    />
                  </label>
                  {!invite.hasAccount && <LegalLinks agree className="text-sm" />}
                  <button type="submit" disabled={busy} className={`${primaryBtnCls} w-full`}>
                    {invite.hasAccount ? 'Sign in and join' : 'Create account and join'}
                  </button>
                </form>
                {/* Google only knows the address of the platform. */}
                {host === null && <button type="button" disabled={busy} onClick={() => void run(async () => void (await signInWithGoogle()))} className={`${secondaryBtnCls} w-full`}>
                  Use Google instead
                </button>}
              </>
            )}
            {error && (
              <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
                {error}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
