import React, { useCallback, useEffect, useState } from 'react';
import { mutedCls, inputCls, secondaryBtnCls } from './growthUi.ts';

interface Comment {
  id: string;
  authorName: string;
  body: string;
  clientVisible: boolean;
  createdAt: string;
}

interface PostDiscussionProps {
  workspaceId: string;
  postId: string;
  canComment: boolean;
  /** Offered to people who approve, while the post can still be stopped. */
  canRequestChanges: boolean;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onSentBack: () => void;
}

/** Team comments on one post. */
export function PostDiscussion({ workspaceId, postId, canComment, canRequestChanges, apiCall, notify, onSentBack }: PostDiscussionProps) {
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [forClient, setForClient] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      setComments((await apiCall(`/api/customer/posts/${postId}/comments?workspaceId=${encodeURIComponent(workspaceId)}`)).comments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the comments.');
    }
  }, [apiCall, postId, workspaceId]);
  useEffect(() => {
    void load();
  }, [load]);

  const send = async (requestChanges: boolean) => {
    if (!text.trim()) {
      notify('Write a comment first.', 'info');
      return;
    }
    setBusy(true);
    try {
      const res = await apiCall(`/api/customer/posts/${postId}/comments`, { method: 'POST', body: JSON.stringify({ workspaceId, body: text.trim(), requestChanges, clientVisible: forClient }) });
      setComments((c) => [...(c ?? []), res.comment]);
      setText('');
      if (requestChanges) {
        notify('Sent back as a draft with your comment.', 'success');
        onSentBack();
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not send the comment.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Comments" className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
      <h4 className="text-xs font-semibold">Comments</h4>
      {error ? (
        <p role="alert" className={mutedCls}>
          {error}{' '}
          <button type="button" onClick={() => void load()} className="underline cursor-pointer">
            Try again
          </button>
        </p>
      ) : !comments ? (
        <p role="status" className={mutedCls}>Loading comments…</p>
      ) : comments.length === 0 ? (
        <p className={mutedCls}>No comments yet.</p>
      ) : (
        <ul className="max-h-40 overflow-y-auto space-y-2">
          {comments.map((c) => (
            <li key={c.id} className="text-sm">
              <span className="font-medium">{c.authorName}</span>{c.clientVisible && <span className="ms-1.5 rounded bg-slate-200 px-1.5 py-0.5 text-[11px] dark:bg-slate-700">Client sees this</span>} <span className={mutedCls}>{new Date(c.createdAt).toLocaleString()}</span>
              <p className="whitespace-pre-wrap">{c.body}</p>
            </li>
          ))}
        </ul>
      )}
      {canComment && (
        <div className="space-y-2">
          <textarea aria-label="Write a comment" rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a comment" className={inputCls} />
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={forClient} onChange={(e) => setForClient(e.target.checked)} className="h-4 w-4" /> The client may read this on the review page</label>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void send(false)} className={secondaryBtnCls}>
              Comment
            </button>
            {canRequestChanges && (
              <button type="button" disabled={busy} onClick={() => void send(true)} className={secondaryBtnCls}>
                Ask for changes
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
