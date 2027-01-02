import { scheduleText } from '../../utils/postTime.ts';
import React, { useEffect, useState } from 'react';
import { CheckCircle2, RotateCcw } from 'lucide-react';
import { pictureUrl } from '../../utils/pictures.ts';
import { VideoFile } from './VideoPicker.tsx';
import { MultiverseLogo } from '../MultiverseBranding.tsx';

interface ApprovalPost {
  id: string;
  platform: string;
  handle: string;
  caption: string;
  hashtags: string;
  scheduledFor: string;
  status: string;
  imageId: string | null;
  imageAlt: string | null;
  hasVideo: boolean;
}

interface BoardPayload {
  businessName: string;
  primaryColor: string;
  posts: ApprovalPost[];
}

export function PublicApprovalBoardPage({ token }: { token: string }) {
  const [board, setBoard] = useState<BoardPayload | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [notice, setNotice] = useState('');

  const loadBoard = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const resp = await fetch(`/api/public/approval-board/${encodeURIComponent(token)}`);
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(body?.error || 'Approval board unavailable.');
      setBoard(body as BoardPayload);
      setSelected(new Set());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load approval board.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBoard();
  }, [token]);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const submitAction = async (action: 'approve' | 'request_changes') => {
    if (selected.size === 0) return;
    setBusy(true);
    setNotice('');
    setErrorMsg('');
    try {
      const resp = await fetch(`/api/public/approval-board/${encodeURIComponent(token)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postIds: [...selected], action }),
      });
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(body?.error || 'Could not submit decision.');
      setNotice(
        action === 'approve'
          ? `Approved ${body.updatedCount ?? selected.size} post(s) to scheduled.`
          : `Sent ${body.updatedCount ?? selected.size} post(s) back to draft for edits.`,
      );
      await loadBoard();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-5 sm:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <MultiverseLogo className="h-8 w-8" />
            <div>
              <h1 className="font-display text-xl font-bold">{board?.businessName || 'Content Approval Board'}</h1>
              <p className="text-xs text-slate-400">Select posts to approve for scheduling or send back to draft.</p>
            </div>
          </div>
          {board && board.posts.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || selected.size === 0}
                onClick={() => void submitAction('request_changes')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-900 disabled:opacity-40 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Request Edits ({selected.size})
              </button>
              <button
                type="button"
                disabled={busy || selected.size === 0}
                onClick={() => void submitAction('approve')}
                style={{ backgroundColor: board.primaryColor || '#f97316' }}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Approve Selected ({selected.size})
              </button>
            </div>
          )}
        </header>

        {notice && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-300">
            {notice}
          </div>
        )}
        {errorMsg && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-300">
            {errorMsg}
          </div>
        )}

        {loading ? (
          <div className="py-16 text-center text-sm text-slate-400">Loading posts…</div>
        ) : !board || board.posts.length === 0 ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-10 text-center text-sm text-slate-400">
            No posts are currently awaiting review.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {board.posts.map((post) => {
              const isChecked = selected.has(post.id);
              return (
                <label
                  key={post.id}
                  className={`block rounded-xl border p-4 cursor-pointer transition-colors ${
                    isChecked ? 'border-orange-500 bg-orange-500/10' : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-xs text-slate-400">
                      <span className="font-semibold text-slate-200">{post.platform}</span> · {scheduleText(post.scheduledFor) || 'Unscheduled'} ·{' '}
                      <span className="capitalize">{post.status}</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggle(post.id)}
                      className="h-4 w-4 accent-orange-500 cursor-pointer"
                    />
                  </div>
                  <p className="mt-2.5 text-sm text-slate-100 whitespace-pre-wrap leading-relaxed">{post.caption}</p>
                  {post.imageId && <img src={pictureUrl(post.imageId)} alt={post.imageAlt || 'Picture of this post'} loading="lazy" className="mt-3 w-full max-h-96 rounded-lg object-contain bg-slate-950" />}
                  {post.hasVideo && <div className="mt-3"><VideoFile load={() => fetch(`/api/public/approval-board/${encodeURIComponent(token)}/posts/${encodeURIComponent(post.id)}/video`)} name="Video of this post" className="aspect-square rounded-lg" /></div>}
                  {post.hashtags && <p className="mt-2 text-xs text-sky-400">{post.hashtags}</p>}
                </label>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
