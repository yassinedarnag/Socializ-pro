import React, { useCallback, useEffect, useState } from 'react';
import { Clapperboard, Download, Film, Play, X } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import type { MediaShape } from '../../utils/mediaPrompts.ts';
import { pictureUrl } from '../../utils/pictures.ts';
import { mutedCls, secondaryBtnCls } from './growthUi.ts';
import type { ApiCall } from './pictureFiles.ts';
import { VideoUpload } from './VideoUpload.tsx';

export interface PostVideo {
  id: string;
  name: string;
  shape: MediaShape;
  seconds: number | null;
  bytes: number;
  type: string;
  posterId: string | null;
  poster: string | null;
  ai: boolean;
}

/** Opens a video on a click, because videos are large. `load` fetches the file. */
export function VideoFile({ load, name, poster = null, className, hint, withDownload = false }: { load: () => Promise<Response>; name: string; poster?: string | null; className: string; hint?: string; withDownload?: boolean }) {
  const [file, setFile] = useState<{ url: string; ending: string } | null>(null);
  const [state, setState] = useState<'closed' | 'loading' | 'failed'>('closed');
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url); }, [file]);
  const open = async () => {
    setState('loading');
    try {
      const res = await load();
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      setFile({ url: URL.createObjectURL(blob), ending: blob.type === 'video/webm' ? 'webm' : 'mp4' });
    } catch {
      setState('failed');
    }
  };
  if (file) {
    return (
      <>
        <video controls autoPlay playsInline src={file.url} aria-label={name || 'Video'} className={`w-full bg-slate-950 object-contain ${className}`} />
        {withDownload && <a href={file.url} download={`${name.slice(0, 40).replace(/[^\p{L}\p{N} -]/gu, '').trim() || 'video'}.${file.ending}`} className={`${secondaryBtnCls} mt-2`}><Download className="h-3.5 w-3.5" /> Save to my device</a>}
      </>
    );
  }
  return (
    <button type="button" disabled={state === 'loading'} onClick={() => void open()} style={poster ? { backgroundImage: `linear-gradient(rgb(2 6 23 / .45), rgb(2 6 23 / .45)), url(${poster})` } : undefined} className={`w-full ${className} grid place-content-center justify-items-center gap-2 bg-slate-900 bg-cover bg-center text-slate-100 text-sm cursor-pointer`}>
      <Play aria-hidden="true" className="h-8 w-8" />
      {state === 'loading' ? 'Opening…' : state === 'failed' ? 'Could not open it. Try again' : `Watch${hint ? ` (${hint})` : ''}`}
    </button>
  );
}

export const loadVideoFile = (workspaceId: string, id: string) => () => authFetch(`/api/customer/videos/${id}/file?workspaceId=${encodeURIComponent(workspaceId)}`);

/** A still of the video itself, or else the first picture in it. */
export const posterOf = (v: { poster: string | null; posterId: string | null }) => v.poster ?? (v.posterId ? pictureUrl(v.posterId, true) : null);

const length = (v: PostVideo) => (v.seconds ? `${v.seconds} seconds` : '');

/** Finished videos, for a post: made here or uploaded. */
export function VideoPicker({ workspaceId, value, apiCall, onChange }: { workspaceId: string; value: string | null; apiCall: ApiCall; onChange: (id: string | null) => void }) {
  const [videos, setVideos] = useState<PostVideo[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => {
    try {
      setVideos((await apiCall(`/api/customer/videos?workspaceId=${encodeURIComponent(workspaceId)}`)).videos);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your videos.');
    }
  }, [apiCall, workspaceId]);
  const needed = open || value !== null;
  useEffect(() => {
    if (needed) void load();
  }, [needed, load]);
  const chosen = videos?.find((v) => v.id === value);
  return (
    <div role="group" aria-label="Video" className="space-y-2">
      <p className={mutedCls}>Video</p>
      <div className="flex flex-wrap items-center gap-3">
        {value && (
          <span className="flex min-w-0 items-center gap-2 text-sm">
            <Film aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span className="truncate font-semibold">{chosen ? chosen.name : videos ? 'This video was deleted' : 'Your video'}</span>
            {chosen && <span className={mutedCls}>{length(chosen)}</span>}
          </span>
        )}
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={secondaryBtnCls}><Clapperboard className="h-3.5 w-3.5" /> {open ? 'Close' : value ? 'Change' : 'Choose a video'}</button>
        {value && <button type="button" onClick={() => onChange(null)} className={secondaryBtnCls}><X className="h-3.5 w-3.5" /> No video</button>}
      </div>
      {chosen?.ai && <p className={mutedCls}>AI was used for this video. Some countries require you to say so. You can write it in your text, for example “Made with AI”.</p>}
      {open && (
        <div className="space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3">
          <VideoUpload workspaceId={workspaceId} apiCall={apiCall} onReady={(job) => { if ((job.seconds ?? 0) < 3) { setError('Your video is saved, but a post needs at least 3 seconds.'); return; } onChange(job.resultId); setOpen(false); void load(); }} />
          {error ? (
            <p role="alert" className="text-sm">{error} <button type="button" onClick={() => void load()} className="underline cursor-pointer">Try again</button></p>
          ) : !videos ? (
            <p role="status" className={mutedCls}>Loading your videos…</p>
          ) : videos.length === 0 ? (
            <p className="text-sm">You have no videos yet. Upload one, or make one in Brand &amp; Creative Studio, under “Make a video”.</p>
          ) : (
            <ul className="grid max-h-72 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
              {videos.filter((v) => v.seconds === null || v.seconds >= 3).map((v) => (
                <li key={v.id}>
                  <button type="button" aria-label={`Use ${v.name}`} aria-pressed={v.id === value} onClick={() => { onChange(v.id); setOpen(false); }} className={`w-full cursor-pointer overflow-hidden rounded-lg border text-start hover:border-orange-500 ${v.id === value ? 'border-orange-500' : 'border-slate-200 dark:border-slate-700'}`}>
                    <span className="grid aspect-video place-items-center bg-slate-900 bg-cover bg-center text-slate-100" style={posterOf(v) ? { backgroundImage: `url(${posterOf(v)})` } : undefined}>{!posterOf(v) && <Film aria-hidden="true" className="h-6 w-6" />}</span>
                    <span className="block p-2 text-xs"><span className="line-clamp-2 font-semibold">{v.name}</span>{length(v)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
