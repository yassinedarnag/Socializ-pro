import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Share2,
  Trash2,
  UserPlus,
} from 'lucide-react';

interface TeamMember {
  id: string;
  email: string;
  displayName: string;
  role: string;
  status: string;
  createdAt: string;
}

interface TeamWorkspaceProps {
  workspaceId: string;
  planName: string;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onCopy: (text: string) => Promise<void>;
}

const INTEGRATIONS_STATUS = [
  { name: 'AI Copy, Plans & Coaching (Gemini / Router)', state: 'Operational', note: 'Live when provider key or local Ollama endpoint is active; honest 0-credit template fallback otherwise.' },
  { name: 'Public Lead-Capture & Client Approval Links', state: 'Operational', note: 'Live on this app with rate limits and real-time workspace updates.' },
  { name: '1080×1080 PNG Carousel Studio', state: 'Operational', note: 'Renders and exports locally in your browser with zero external GPU dependency.' },
  { name: 'LinkedIn Publishing', state: 'Operational', note: 'Connect your profile in the Calendar tab. Text posts only.' },
  { name: 'Instagram, TikTok, Facebook, YouTube and X Publishing', state: 'Not Available', note: 'Copy these posts and share them yourself.' },
  { name: 'Paid Ads Sync (Meta/Google)', state: 'Not Available', note: 'Log spend and revenue yourself, or let won leads add revenue.' },
  { name: 'Teammate Sign-In & Email Invites', state: 'Not Available', note: 'Only the account owner can sign in to this workspace.' },
] as const;

export function TeamWorkspace({
  workspaceId,
  planName,
  apiCall,
  notify,
  onCopy,
}: TeamWorkspaceProps) {
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [seats, setSeats] = useState({ used: 1, limit: 2, remaining: 1 });
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<'admin' | 'manager' | 'editor' | 'viewer'>('editor');
  const [busy, setBusy] = useState(false);

  const [approvalUrl, setApprovalUrl] = useState('');

  const loadApprovalLink = useCallback(
    async (rotate: boolean) => {
      try {
        const res = await apiCall('/api/customer/approval-link', { method: 'POST', body: JSON.stringify({ workspaceId, rotate }) });
        setApprovalUrl(`${window.location.origin}/?approveBoard=${encodeURIComponent(res.token)}`);
        if (rotate) notify('New link created. The old one no longer works.', 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not load the approval link.', 'error');
      }
    },
    [apiCall, notify, workspaceId],
  );

  useEffect(() => {
    void loadApprovalLink(false);
  }, [loadApprovalLink]);

  const loadTeam = useCallback(async () => {
    try {
      const res = await apiCall(`/api/customer/team?workspaceId=${encodeURIComponent(workspaceId)}`);
      setMembers(Array.isArray(res.members) ? res.members : []);
      if (res.seats) setSeats(res.seats);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load team roster.', 'error');
    }
  }, [apiCall, notify, workspaceId]);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    try {
      const res = await apiCall('/api/customer/team', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId,
          email: email.trim(),
          displayName: displayName.trim() || undefined,
          role,
        }),
      });
      setEmail('');
      setDisplayName('');
      notify(res.notice || 'Team member added.', 'success');
      await loadTeam();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not invite teammate.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (id: string) => {
    setBusy(true);
    try {
      await apiCall(`/api/customer/team/${id}?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: 'DELETE',
      });
      notify('Team member removed.', 'success');
      await loadTeam();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not remove member.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const cardCls = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-5';
  const inputCls =
    'w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-orange-500';
  const primaryBtnCls =
    'inline-flex items-center justify-center gap-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer';
  const secondaryBtnCls =
    'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer';

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">Team &amp; Client Approvals</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Manage seats on your {planName} plan and share a no-login approval link so stakeholders can sign off on scheduled content.
        </p>
      </div>

      {/* Shareable Client Approval Board */}
      <div className={`${cardCls} space-y-3`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Share2 className="h-4 w-4 text-orange-500" />
            <h2 className="font-display text-base font-semibold">Shareable Client Approval Board</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!approvalUrl} onClick={() => void onCopy(approvalUrl)} className={secondaryBtnCls}>
              <Copy className="h-3.5 w-3.5" />
              Copy Link
            </button>
            <button
              type="button"
              onClick={() => {
                if (window.confirm('Create a new link? Anyone using the old link will lose access.')) void loadApprovalLink(true);
              }}
              className={secondaryBtnCls}
            >
              New Link
            </button>
            <a href={approvalUrl} target="_blank" rel="noreferrer" className={secondaryBtnCls}>
              <ExternalLink className="h-3.5 w-3.5" />
              Preview Board
            </a>
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs text-slate-600 dark:text-slate-300 truncate">
          {approvalUrl}
        </div>
        <p className="text-xs text-slate-500">
          Anyone with this link can see your brand name and draft or scheduled posts, and approve them. Approved LinkedIn posts are published on their date. Share it only with people you trust to decide.
        </p>
      </div>

      {/* Team Seat Usage & Invite Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form onSubmit={handleInvite} className={`${cardCls} lg:col-span-5 space-y-3`}>
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold">Add Team Member</h2>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {seats.used}/{seats.limit} seats
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-orange-500 transition-all"
              style={{ width: `${Math.min(100, Math.round((seats.used / Math.max(1, seats.limit)) * 100))}%` }}
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Email address</label>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="editor@brand.com" className={inputCls} />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Display name</label>
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Alex Rivera" className={inputCls} />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Role</label>
            <select value={role} onChange={(e) => setRole(e.target.value as typeof role)} className={inputCls}>
              <option value="editor">Editor (content &amp; calendar)</option>
              <option value="manager">Manager (content, leads &amp; ROI)</option>
              <option value="viewer">Viewer (read-only)</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <button type="submit" disabled={busy || seats.remaining <= 0} className={`${primaryBtnCls} w-full`}>
            <UserPlus className="h-3.5 w-3.5" />
            {seats.remaining <= 0 ? 'Seat Limit Reached' : 'Add to Workspace Roster'}
          </button>
          <p className="text-[11px] text-slate-500">
            This keeps a list of your team. Teammates cannot sign in to this workspace yet: use the approval link above to get their sign-off.
          </p>
        </form>

        <div className={`${cardCls} lg:col-span-7 overflow-x-auto p-0`}>
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 font-display text-base font-semibold">
            Workspace Roster ({members.length} invited)
          </div>
          {members.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No teammates invited yet. You currently occupy 1 of {seats.limit} seat(s).
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Name</th>
                  <th className="py-2.5 px-4 font-medium">Email</th>
                  <th className="py-2.5 px-4 font-medium">Role</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {members.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 px-4 font-medium">{m.displayName || '—'}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-500">{m.email}</td>
                    <td className="py-2.5 px-4 capitalize text-xs">{m.role}</td>
                    <td className="py-2.5 px-4 capitalize text-xs">{m.status}</td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        aria-label={`Remove ${m.email}`}
                        onClick={() => void handleRemove(m.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Honest Integration Status Matrix */}
      <div className={`${cardCls} space-y-3`}>
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          <h2 className="font-display text-base font-semibold">Platform Capability Transparency</h2>
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {INTEGRATIONS_STATUS.map((item) => (
            <div key={item.name} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div>
                <div className="font-semibold text-slate-900 dark:text-white">{item.name}</div>
                <div className="text-slate-500 dark:text-slate-400 mt-0.5">{item.note}</div>
              </div>
              <span
                className={`font-mono whitespace-nowrap px-2.5 py-1 rounded-md border text-[11px] self-start sm:self-center ${
                  item.state === 'Operational'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                }`}
              >
                {item.state}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
