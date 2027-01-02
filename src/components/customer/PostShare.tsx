import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, ExternalLink, Share2, X } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { pictureUrl } from '../../utils/pictures.ts';
import { buildPostText } from '../../utils/postPreview.ts';
import { useDialog } from '../useDialog.ts';
import { mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import type { ApiCall } from './pictureFiles.ts';

export interface SharablePost {
  id: string;
  platform: string;
  caption: string;
  hashtags: string;
  imageId: string | null;
  videoId: string | null;
}

const PAGES: Record<string, string> = { Instagram: 'https://www.instagram.com/', TikTok: 'https://www.tiktok.com/upload', Facebook: 'https://www.facebook.com/', YouTube: 'https://studio.youtube.com/', X: 'https://x.com/compose/post', LinkedIn: 'https://www.linkedin.com/feed/' };

interface PostShareProps {
  workspaceId: string;
  post: SharablePost;
  /** May say that it was posted. */
  mayFinish: boolean;
  apiCall: ApiCall;
  onPosted: () => void;
  onClose: () => void;
}

/** For networks this app cannot post to: hands picture or video and text to the app on the phone, or saves them on a computer. */
export function PostShare({ workspaceId, post, mayFinish, apiCall, onPosted, onClose }: PostShareProps) {
  const box = useDialog(onClose);
  const text = buildPostText(post);
  const hasFile = Boolean(post.imageId || post.videoId);
  const [file, setFile] = useState<{ file: File; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  // Fetched before the press: phones open the share window only directly after a press, not after a download.
  useEffect(() => {
    if (!post.imageId && !post.videoId) return;
    let url = '';
    let gone = false;
    void (async () => {
      try {
        const res = post.videoId ? await authFetch(`/api/customer/videos/${post.videoId}/file?workspaceId=${encodeURIComponent(workspaceId)}`) : await fetch(pictureUrl(post.imageId!));
        if (!res.ok) throw new Error();
        const blob = await res.blob();
        if (gone) return;
        const type = blob.type.split(';')[0];
        const ending = { 'image/jpeg': 'jpg', 'image/png': 'png', 'video/mp4': 'mp4', 'video/webm': 'webm' }[type] ?? 'bin';
        url = URL.createObjectURL(blob);
        setFile({ file: new File([blob], `post.${ending}`, { type }), url });
      } catch {
        if (!gone) setFailed(true);
      }
    })();
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [post.imageId, post.videoId, workspaceId]);

  const copy = () => {
    const done = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error());
    return done.then(() => setCopied(true), () => setCopied(false));
  };
  const canShare = typeof navigator.share === 'function' && (!file || Boolean(navigator.canShare?.({ files: [file.file] })));
  const share = async () => {
    setProblem('');
    void copy(); // not waited for: the press would be used up
    try {
      // Instagram and TikTok drop a text that comes with a file, so it waits in the clipboard.
      await navigator.share(file ? { files: [file.file] } : { text });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) setProblem('Your phone could not open the share window. Save the file below and post it from your gallery.');
    }
  };
  const posted = async () => {
    setBusy(true);
    setProblem('');
    try {
      await apiCall(`/api/customer/posts/${post.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId, status: 'published' }) });
      onPosted();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'This could not be saved.');
      setBusy(false);
    }
  };

  const kind = post.videoId ? 'video' : 'picture';
  const waiting = hasFile && !file && !failed;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 backdrop-blur-sm sm:items-center sm:p-4">
      <div ref={box} role="dialog" aria-modal="true" aria-label={`Post it on ${post.platform}`} tabIndex={-1} className="panel max-h-[92dvh] w-full max-w-md space-y-4 overflow-y-auto p-5 shadow-2xl outline-none">
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-display text-lg font-bold">Post it on {post.platform}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-10 w-10 cursor-pointer place-items-center"><X className="h-4 w-4" /></button>
        </div>
        {failed && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">The {kind} could not be loaded. It may have been deleted.</p>}
        {post.imageId && <img src={pictureUrl(post.imageId)} alt="Picture of this post" className="max-h-56 w-full rounded-xl object-contain" />}
        {post.videoId && file && <video controls playsInline src={file.url} aria-label="Video of this post" className="max-h-56 w-full rounded-xl bg-slate-950" />}
        <p dir="auto" className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700">{text}</p>
        {canShare ? (
          <div className="space-y-2">
            <button type="button" disabled={waiting} onClick={() => void share()} className={`${primaryBtnCls} min-h-12 w-full`}><Share2 className="h-4 w-4" /> {waiting ? `Getting the ${kind} ready…` : `Share to ${post.platform}`}</button>
            <p className={mutedCls}>{hasFile ? `Choose ${post.platform} in the list. The text is copied at the same time: press long on the text field and choose “Paste”.` : `Choose ${post.platform} in the list.`}</p>
          </div>
        ) : (
          <p className={mutedCls}>{hasFile ? `Save the ${kind}, copy the text, and put both into ${post.platform}. On a phone this takes one press.` : `Copy the text and paste it into ${post.platform}.`}</p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void copy()} className={`${secondaryBtnCls} min-h-10`}>{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? 'Text is copied' : 'Copy the text'}</button>
          {file && <a href={file.url} download={file.file.name} className={`${secondaryBtnCls} min-h-10`}><Download className="h-3.5 w-3.5" /> Save the {kind}</a>}
          {PAGES[post.platform] && <a href={PAGES[post.platform]} target="_blank" rel="noreferrer" className={`${secondaryBtnCls} min-h-10`}><ExternalLink className="h-3.5 w-3.5" /> Open {post.platform}</a>}
        </div>
        {copied === false && <p role="alert" className="text-sm">Your browser did not allow copying. Select the text above and copy it yourself.</p>}
        {problem && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{problem}</p>}
        {mayFinish && (
          <div className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-700">
            <p className={mutedCls}>We cannot see {post.platform}, so tell us when it is online.</p>
            <button type="button" disabled={busy} onClick={() => void posted()} className={`${secondaryBtnCls} min-h-11 w-full`}><Check className="h-4 w-4" /> {busy ? 'Saving…' : 'I posted it'}</button>
          </div>
        )}
      </div>
    </div>
  );
}
