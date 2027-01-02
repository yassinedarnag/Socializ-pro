import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, MessageSquare, RotateCcw, Sparkles, Undo2 } from 'lucide-react';
import { scheduleText } from '../../utils/postTime.ts';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import type { ShownBrand } from './AgencyMark.tsx';
import { PostPreview } from './PostPreview.tsx';

interface BoardPost {
  id: string;
  platform: string;
  caption: string;
  hashtags: string;
  scheduledFor: string;
  status: string;
  imageId: string | null;
  hasVideo: boolean;
  /** Changes with the post, so nobody approves something they did not see. */
  stamp: string;
  /** Their own last change by AI can still be taken back. */
  canUndo: boolean;
  comments: Array<{ id: string; authorName: string; body: string; createdAt: string }>;
}
export interface Board {
  businessName: string;
  primaryColor: string;
  logoId: string | null;
  accountNames: Record<string, string>;
  agency: ShownBrand | null;
  reviewer: { name: string | null; canApprove: boolean; aiChanges: boolean; until: string | null };
  posts: BoardPost[];
}
type Action = 'approve' | 'request_changes' | 'comment';

interface ReviewBoardProps {
  load: () => Promise<Board>;
  send: (body: { action: Action; posts: Array<{ id: string; stamp: string }>; comment: string }) => Promise<{ updatedCount: number; changedCount: number }>;
  /** Lets AI make the change at once, or takes the last one back. */
  revise: (postId: string, body: { stamp: string; wish: string }) => Promise<{ done: string; cannot: string }>;
  undo: (postId: string) => Promise<unknown>;
  video: (postId: string) => Promise<Response>;
  onLoaded?: (board: Board) => void;
  refresh?: number;
}

/** Where a client looks at each post as it will appear, and answers. With a link or a login. */
export function ReviewBoard({ load, send, revise, undo, video, onLoaded, refresh = 0 }: ReviewBoardProps) {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState('');

  const reload = useCallback(async () => {
    try {
      const b = await load();
      setBoard(b);
      onLoaded?.(b);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The posts could not be loaded.');
    }
  }, [load, onLoaded]);
  useEffect(() => {
    void reload();
  }, [reload, refresh]);

  const [working, setWorking] = useState<string | null>(null);
  /** The message stays at the post, because that is where the client looks. */
  const [said, setSaid] = useState<{ id: string; text: string; bad: boolean } | null>(null);
  const withAi = async (p: BoardPost, fn: () => Promise<string>) => {
    setBusy(true);
    setWorking(p.id);
    setSaid(null);
    setNotice('');
    setError('');
    try {
      setSaid({ id: p.id, text: await fn(), bad: false });
      setOpen(null);
      setText('');
    } catch (err) {
      setSaid({ id: p.id, text: err instanceof Error ? err.message : 'Something went wrong. Please try again.', bad: true });
    } finally {
      await reload();
      setWorking(null);
      setBusy(false);
    }
  };
  const change = (p: BoardPost) =>
    void withAi(p, async () => {
      await revise(p.id, { stamp: p.stamp, wish: text.trim() });
      return 'This is the new version.'; // what AI did stands in the comments
    });
  const answer = async (action: Action, posts: BoardPost[], comment = '') => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const r = await send({ action, posts: posts.map(({ id, stamp }) => ({ id, stamp })), comment });
      setNotice(
        r.changedCount > 0 ? 'Some posts changed while you were looking. Please look at them again.'
          : action === 'approve' ? 'Thank you. This is approved.'
            : action === 'comment' ? 'Your comment is sent.'
              : 'Thank you. Your wish is sent, and you get a new version.',
      );
      setOpen(null);
      setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      await reload();
      setBusy(false);
    }
  };

  if (!board) return error ? <p role="alert" className={`${cardCls} text-sm`}>{error}</p> : <p role="status" className={`${cardCls} text-sm`}>Loading posts…</p>;
  const waiting = board.posts.filter((p) => p.status !== 'scheduled');
  const approved = board.posts.filter((p) => p.status === 'scheduled');
  const brand = { name: board.businessName, logoId: board.logoId, color: board.primaryColor, accountNames: board.accountNames };

  const post = (p: BoardPost) => (
    <article key={p.id} aria-label={`${p.platform}, ${scheduleText(p.scheduledFor) || 'without a date'}`} className={`${cardCls} flex flex-col gap-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span><strong>{p.platform}</strong> · {scheduleText(p.scheduledFor) || 'without a date'}</span>
        {p.status === 'scheduled' && <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-4 w-4" /> Approved</span>}
      </div>
      <PostPreview forReview platform={p.platform} brand={brand} caption={p.caption} hashtags={p.hashtags} imageId={p.imageId} videoId={p.hasVideo ? p.id : null} openVideo={() => video(p.id)} />
      {p.comments.length > 0 && (
        <ul aria-label="Comments" className="space-y-2">
          {p.comments.map((c) => (
            <li key={c.id} className="text-sm">
              <bdi className="font-medium">{c.authorName}</bdi>{' '}<bdi className={mutedCls}>{new Date(c.createdAt).toLocaleString()}</bdi>
              <p dir="auto" className="whitespace-pre-wrap break-words">{c.body}</p>
            </li>
          ))}
        </ul>
      )}
      {said?.id === p.id && <p role={said.bad ? 'alert' : 'status'} dir="auto" className={`text-sm font-semibold ${said.bad ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'}`}>{said.text}</p>}
      {p.canUndo && open !== p.id && <button type="button" disabled={busy} onClick={() => void withAi(p, async () => { await undo(p.id); return 'The version before is back.'; })} className={`${secondaryBtnCls} min-h-11 self-start`}><Undo2 className="h-4 w-4" /> Back to the version before</button>}
      {open === p.id ? (
        <form onSubmit={(e) => e.preventDefault()} className="mt-auto space-y-2">
          <label className="block text-sm font-semibold">
            What should change?
            <textarea autoFocus rows={3} dir="auto" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} className={`${inputCls} mt-1.5 font-normal`} />
          </label>
          {board.reviewer.aiChanges && (
            <div className="space-y-1.5">
              <button type="button" disabled={busy || !text.trim() || text.trim().length > 500} onClick={() => change(p)} className={`${primaryBtnCls} min-h-11 w-full`}><Sparkles className="h-4 w-4" /> {working === p.id ? 'AI is changing it…' : 'Let AI change it now'}</button>
              <p className={mutedCls}>For example: “Make this punchier and swap the picture”. It takes a few seconds, and you still approve it after.</p>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || !text.trim()} onClick={() => void answer('request_changes', [p], text.trim())} className={`${board.reviewer.aiChanges ? secondaryBtnCls : primaryBtnCls} min-h-11`}><RotateCcw className="h-4 w-4" /> {board.reviewer.aiChanges ? 'Send to the team' : 'Ask for changes'}</button>
            <button type="button" disabled={busy || !text.trim()} onClick={() => void answer('comment', [p], text.trim())} className={`${secondaryBtnCls} min-h-11`}><MessageSquare className="h-4 w-4" /> Only comment</button>
            <button type="button" disabled={busy} onClick={() => setOpen(null)} className={`${secondaryBtnCls} min-h-11`}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="mt-auto flex flex-wrap gap-2">
          {board.reviewer.canApprove && p.status !== 'scheduled' && <button type="button" disabled={busy} onClick={() => void answer('approve', [p])} className={`${primaryBtnCls} min-h-11 flex-1`}><CheckCircle2 className="h-4 w-4" /> Approve</button>}
          <button type="button" disabled={busy} onClick={() => { setOpen(p.id); setText(''); setSaid(null); }} className={`${secondaryBtnCls} min-h-11 flex-1`}>{board.reviewer.aiChanges ? <Sparkles className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />} {board.reviewer.aiChanges ? 'Change this post' : 'Ask for changes'}</button>
        </div>
      )}
    </article>
  );
  const grid = 'grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3';

  return (
    <div className="space-y-6">
      {notice && <p role="status" className={`${cardCls} text-sm font-semibold`}>{notice}</p>}
      {error && <p role="alert" className={`${cardCls} text-sm font-semibold text-rose-700 dark:text-rose-300`}>{error}</p>}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-semibold">Waiting for your answer ({waiting.length})</h2>
          {board.reviewer.canApprove && waiting.length > 1 && (
            <button type="button" disabled={busy} onClick={() => { if (window.confirm(`Approve all ${waiting.length} posts?`)) void answer('approve', waiting); }} className={`${secondaryBtnCls} min-h-11`}><CheckCircle2 className="h-4 w-4" /> Approve all</button>
          )}
        </div>
        {waiting.length === 0 ? <p className={`${cardCls} text-sm`}>Nothing is waiting for you. New posts appear here.</p> : <div className={grid}>{waiting.map(post)}</div>}
      </section>
      {approved.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-xl font-semibold">Approved ({approved.length})</h2>
          <div className={grid}>{approved.map(post)}</div>
        </section>
      )}
    </div>
  );
}
