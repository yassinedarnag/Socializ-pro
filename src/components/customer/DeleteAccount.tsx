import React, { useState } from 'react';
import type { AccountSummary } from '../../services/accountDeletion.ts';
import { clearLocalSession, confirmWithGoogle, removeGoogleSignIn } from '../../lib/firebase.ts';
import { cardCls, inputCls, mutedCls, secondaryBtnCls } from './growthUi.ts';

const some = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** The last step for someone who leaves. Shows exactly what goes before anything happens. */
export function DeleteAccount({ apiCall }: { apiCall: (url: string, init?: RequestInit) => Promise<any> }) {
  const [info, setInfo] = useState<AccountSummary | null>(null);
  const [password, setPassword] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/user-mismatch') setError('That is another Google account. Choose the one you are signed in with.');
      else if (code.startsWith('auth/')) setError('Google did not confirm it is you. Nothing was deleted. Please try again.');
      else setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const open = () => run(async () => setInfo(await apiCall('/api/customer/account')));
  const close = () => {
    setInfo(null);
    setPassword('');
    setUnderstood(false);
    setError('');
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (info!.google) await confirmWithGoogle();
      await apiCall('/api/customer/account/delete', { method: 'POST', body: JSON.stringify({ password, understood }) });
      if (info!.google) await removeGoogleSignIn();
      window.location.replace('/?account=deleted');
      clearLocalSession();
    });
  };

  const problem = error && <p role="alert" className="text-sm font-semibold text-rose-700 dark:text-rose-300">{error}</p>;
  return (
    <section aria-labelledby="delete-account" className={`${cardCls} space-y-3`}>
      <h2 id="delete-account" className="font-display text-base font-semibold">Delete my account</h2>
      {!info ? (
        <>
          <p className="text-sm">Ends your plan and deletes your account with all its data.</p>
          {problem}
          <button type="button" disabled={busy} onClick={() => void open()} className={`${secondaryBtnCls} min-h-11`}>{busy ? 'One moment…' : 'See what will be deleted'}</button>
        </>
      ) : (
        <form onSubmit={submit} className="max-w-2xl space-y-4">
          <div className="space-y-2 text-sm">
            <p className="font-semibold">This will be deleted at once, for good:</p>
            <ul className="list-disc space-y-1.5 ps-5">
              <li>Your sign-in{info.email && <> (<span className="break-all">{info.email}</span>)</>}</li>
              {info.businesses.map((b, i) => (
                <li key={i}>
                  <strong className="break-words">{b.name}</strong> with {some(b.leads, 'lead', 'leads')}, {some(b.posts, 'post', 'posts')}, and all its pages, pictures, emails and results
                  {b.teamMembers > 0 && <>. <strong>{some(b.teamMembers, 'team member loses', 'team members lose')} access</strong></>}
                  {b.paidPlan && <>. The paid plan ends today</>}
                </li>
              ))}
              {info.teams.map((t, i) => <li key={`t${i}`}>Your place in the team of <strong className="break-words">{t}</strong>. What you did there stays with them.</li>)}
            </ul>
            {info.businesses.length > 0 && <p>Your landing pages go offline. Posts that are already on social networks stay there.</p>}
            {info.businesses.some((b) => b.paidPlan) && <p>There is no automatic refund. Need an invoice? Get it first with “Manage card, invoices or cancel”.</p>}
            {info.businesses.some((b) => b.leads > 0) && <p>Want to keep your leads? Download the list under Customers first.</p>}
          </div>
          {info.google ? (
            <p className={mutedCls}>Google will ask you to confirm that it is you.</p>
          ) : (
            <label className="block max-w-sm text-sm font-semibold">
              Your password
              <input type="password" required maxLength={128} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${inputCls} mt-1.5 font-normal`} />
            </label>
          )}
          <label className="flex min-h-10 items-start gap-2 text-sm"><input type="checkbox" required checked={understood} onChange={(e) => setUnderstood(e.target.checked)} className="mt-1" /> I understand that nobody can bring this back.</label>
          {problem}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={close} className={`${secondaryBtnCls} min-h-11`}>Keep my account</button>
            <button type="submit" disabled={busy || !understood} className="min-h-11 cursor-pointer rounded-xl bg-rose-700 px-4 py-2 text-[13px] font-semibold text-white hover:bg-rose-600 disabled:cursor-default disabled:opacity-50">{busy ? 'Deleting…' : 'Delete everything now'}</button>
          </div>
        </form>
      )}
    </section>
  );
}
