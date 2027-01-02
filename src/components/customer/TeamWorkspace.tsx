import React, { useCallback, useEffect, useState } from 'react';
import { Copy, ExternalLink, Link2, RefreshCw, Trash2, UserPlus } from 'lucide-react';
import { INVITABLE_ROLES, ROLE_LABEL, ROLE_SUMMARY, roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { ReviewLinks } from './ReviewLinks.tsx';

interface Member {
  id: string;
  email: string;
  displayName: string;
  role: CustomerRole;
  status: string;
  isYou: boolean;
  inviteExpired: boolean;
}
interface Team {
  owner: { displayName: string; email: string; isYou: boolean };
  members: Member[];
  seats: { used: number; limit: number; remaining: number };
}
interface Activity {
  id: string;
  actorName: string;
  details: string;
  createdAt: string;
}

interface TeamWorkspaceProps {
  workspaceId: string;
  /** The agency's own address, or ours. */
  linkBase: string;
  /** In the agency itself: who belongs to a client is invited in that client. */
  hasClients: boolean;
  role: CustomerRole;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onCopy: (text: string) => Promise<void>;
}

export function TeamWorkspace({ workspaceId, linkBase, hasClients, role, liveRefreshTick, apiCall, notify, onCopy }: TeamWorkspaceProps) {
  const [data, setData] = useState<{ team: Team; activity: Activity[] | null } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [newRole, setNewRole] = useState<CustomerRole>('editor');
  /** Shown once: the server keeps only a fingerprint of the key. */
  const [inviteLink, setInviteLink] = useState<{ memberId: string; url: string; name: string } | null>(null);
  const [approvalUrl, setApprovalUrl] = useState('');

  const mayManage = roleCan(role, 'team');
  const mayApprove = roleCan(role, 'approve');
  const mayManageMember = (m: Member) => mayManage && (role === 'owner' || m.role !== 'admin');
  const roles = INVITABLE_ROLES.filter((r) => role === 'owner' || r !== 'admin');

  const load = useCallback(async () => {
    setError('');
    const query = `?workspaceId=${encodeURIComponent(workspaceId)}`;
    try {
      const [team, log] = await Promise.all([apiCall(`/api/customer/team${query}`), roleCan(role, 'business') ? apiCall(`/api/customer/activity${query}`) : { activity: null }]);
      setData({ team, activity: log.activity });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your team.');
    }
  }, [apiCall, role, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);

  const loadApprovalLink = useCallback(
    async (rotate: boolean) => {
      try {
        const res = await apiCall('/api/customer/approval-link', { method: 'POST', body: JSON.stringify({ workspaceId, rotate }) });
        setApprovalUrl(`${linkBase}/?approveBoard=${encodeURIComponent(res.token)}`);
        if (rotate) notify('New link created. The old one no longer works.', 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not load the approval link.', 'error');
      }
    },
    [apiCall, linkBase, notify, workspaceId],
  );
  useEffect(() => {
    if (mayApprove) void loadApprovalLink(false);
  }, [loadApprovalLink, mayApprove]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const showLink = (res: { memberId: string; inviteToken: string }, name: string) => setInviteLink({ memberId: res.memberId, url: `${linkBase}/#invite=${res.inviteToken}`, name });

  const invite = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const res = await apiCall('/api/customer/team', { method: 'POST', body: JSON.stringify({ workspaceId, email: email.trim(), displayName: displayName.trim() || undefined, role: newRole }) });
      // Someone who already works for this agency needs no invitation.
      if (res.inviteToken) showLink(res, displayName.trim() || email.trim());
      else notify('Added. They see this workspace the next time they open the app.', 'success');
      setEmail('');
      setDisplayName('');
    });
  };
  const renew = (m: Member) => run(async () => showLink(await apiCall(`/api/customer/team/${m.id}/invite-link`, { method: 'POST', body: JSON.stringify({ workspaceId }) }), m.displayName));
  const changeRole = (m: Member, r: string) =>
    run(async () => {
      await apiCall(`/api/customer/team/${m.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId, role: r }) });
      notify(`${m.displayName} is now ${ROLE_LABEL[r as CustomerRole]}.`, 'success');
    });
  const remove = (m: Member) => {
    if (!window.confirm(`Remove ${m.displayName}? They lose access right away.${roleCan(m.role, 'approve') ? ' They may know the approval link for clients, so replace that link too.' : ''}`)) return;
    void run(async () => {
      await apiCall(`/api/customer/team/${m.id}?workspaceId=${encodeURIComponent(workspaceId)}`, { method: 'DELETE' });
      if (inviteLink?.memberId === m.id) setInviteLink(null);
      notify(`${m.displayName} was removed.`, 'success');
    });
  };

  const header = (
    <div>
      <h1 className="font-display text-2xl font-bold tracking-tight">Team &amp; Approvals</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Work together: some people write, others design or approve. Each role sees and changes only what it needs.</p>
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
          <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>
            Loading your team…
          </div>
        )}
      </div>
    );
  }

  const { team, activity } = data;
  return (
    <div className="space-y-5">
      {header}
      {inviteLink && (
        <section className={`${cardCls} space-y-2 !border-orange-500/60`} aria-label="Invitation link">
          <h2 className="font-display text-base font-semibold">Send this link to {inviteLink.name}</h2>
          <p className="break-all rounded-lg bg-slate-50 dark:bg-slate-950 p-3 font-mono text-xs">{inviteLink.url}</p>
          <p className={mutedCls}>We do not send emails yet, so please send it yourself. It works once, for 7 days, and is shown only now.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => void onCopy(inviteLink.url)} className={primaryBtnCls}>
              <Copy className="h-3.5 w-3.5" /> Copy link
            </button>
            <button type="button" onClick={() => setInviteLink(null)} className={secondaryBtnCls}>
              Done
            </button>
          </div>
        </section>
      )}

      <section className={`${cardCls} space-y-4`}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold">People</h2>
          <span className={mutedCls}>
            {team.seats.used} of {team.seats.limit} seats
          </span>
        </div>
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          <li className="py-3">
            <div className="text-sm font-medium">
              {team.owner.displayName} {team.owner.isYou && <span className={mutedCls}>(you)</span>}
            </div>
            <div className={mutedCls}>{team.owner.email} · Owner</div>
          </li>
          {team.members.map((m) => (
            <li key={m.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium">
                  {m.displayName} {m.isYou && <span className={mutedCls}>(you)</span>}
                </div>
                <div className={mutedCls}>
                  {m.email} · {ROLE_LABEL[m.role]}
                  {m.status === 'invited' && (m.inviteExpired ? ' · Invitation expired' : ' · Has not joined yet')}
                </div>
              </div>
              {mayManageMember(m) && (
                <span className="flex items-center gap-1.5">
                  {m.status === 'invited' && (
                    <button type="button" disabled={busy} onClick={() => void renew(m)} className={secondaryBtnCls}>
                      <Link2 className="h-3.5 w-3.5" /> New link
                    </button>
                  )}
                  <select aria-label={`Role of ${m.displayName}`} disabled={busy} value={m.role} onChange={(e) => void changeRole(m, e.target.value)} className={`${inputCls} !w-auto`}>
                    {roles.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </option>
                    ))}
                  </select>
                  <button type="button" disabled={busy} aria-label={`Remove ${m.displayName}`} onClick={() => remove(m)} className="p-1.5 text-slate-400 hover:text-rose-500 cursor-pointer">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
        {team.members.length === 0 && <p className={mutedCls}>Nobody else yet.</p>}
        {mayManage && (
          <form onSubmit={invite} className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
            <h3 className="text-sm font-medium">Invite someone</h3>
            {hasClients && <p className={mutedCls}>People you invite here work in your own workspace. Admins also open every client. To let someone work for one client only, open that client and invite them there. They still need only one seat.</p>}
            {team.seats.remaining === 0 && <p className={mutedCls}>All seats on your plan are taken. You can still invite client approvers, and people who already work for you. Choose a bigger plan under Plan &amp; Usage to invite more people.</p>}
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input aria-label="Email" type="email" required maxLength={160} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className={inputCls} />
                  <input aria-label="Name" maxLength={80} value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Name (optional)" className={inputCls} />
                  <select aria-label="Role" value={newRole} onChange={(e) => setNewRole(e.target.value as CustomerRole)} className={inputCls}>
                    {roles.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button type="submit" disabled={busy} className={primaryBtnCls}>
                    <UserPlus className="h-3.5 w-3.5" /> Create invitation
                  </button>
                  <span className={mutedCls}>
                    {ROLE_LABEL[newRole]}: {ROLE_SUMMARY[newRole]}.
                  </span>
                </div>
              </>
          </form>
        )}
      </section>

      {mayApprove && <ReviewLinks workspaceId={workspaceId} linkBase={linkBase} apiCall={apiCall} notify={notify} onCopy={onCopy} />}

      {mayApprove && (
        <section className={`${cardCls} space-y-3`}>
          <h2 className="font-display text-base font-semibold">One link for everyone</h2>
          <p className="truncate rounded-lg bg-slate-50 dark:bg-slate-950 p-3 font-mono text-xs">{approvalUrl || '…'}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!approvalUrl} onClick={() => void onCopy(approvalUrl)} className={secondaryBtnCls}>
              <Copy className="h-3.5 w-3.5" /> Copy link
            </button>
            <a href={approvalUrl || undefined} target="_blank" rel="noreferrer" className={secondaryBtnCls}>
              <ExternalLink className="h-3.5 w-3.5" /> Preview
            </a>
            <button
              type="button"
              onClick={() => {
                if (window.confirm('Create a new link? Anyone using the old link will lose access.')) void loadApprovalLink(true);
              }}
              className={secondaryBtnCls}
            >
              Replace link
            </button>
          </div>
          <p className={mutedCls}>
            Without a name, and without an end date. Anyone with this link can see and approve your drafts and scheduled posts, and approved posts are published on their date where an account is connected. Share it only with people you trust to decide.
            If someone who saw this link leaves the team, replace it.
          </p>
        </section>
      )}

      {activity && <section className={`${cardCls} space-y-3`}>
        <h2 className="font-display text-base font-semibold">Recent activity</h2>
        {activity.length === 0 ? (
          <p className={mutedCls}>Nothing yet. Changes your team makes appear here.</p>
        ) : (
          <ul className="max-h-80 overflow-y-auto space-y-2 text-sm">
            {activity.map((a) => (
              <li key={a.id}>
                <span className="font-medium">{a.actorName}</span>: {a.details} <span className={mutedCls}>{new Date(a.createdAt).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        )}
      </section>}
    </div>
  );
}
