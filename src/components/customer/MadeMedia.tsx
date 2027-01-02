import React, { useCallback, useEffect, useState } from 'react';
import { Download, PencilRuler, Play, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { isPictureKind, type MediaKind, type MediaShape } from '../../utils/mediaPrompts.ts';
import { pictureUrl } from '../../utils/pictures.ts';
import type { ReelPlan } from '../../utils/reels.ts';
import { cardCls, mutedCls, secondaryBtnCls } from './growthUi.ts';
import type { ApiCall } from './pictureFiles.ts';

export interface MediaJob {
  id: string;
  kind: MediaKind;
  prompt: string;
  style: string;
  shape: MediaShape;
  seconds: number | null;
  plan: ReelPlan | null;
  startPictureId: string | null;
  status: 'queued' | 'running' | 'done' | 'failed';
  credits: number;
  error: string | null;
  resultId: string | null;
  resultExists: boolean;
  createdAt: string;
  model: string | null;
  bytes: number | null;
}
export interface MediaData {
  available: Record<MediaKind | 'voice', boolean>;
  creditsLeft: number;
  jobs: MediaJob[];
}
export type Notify = (msg: string, tone?: 'success' | 'error' | 'info') => void;

const RATIO: Record<MediaShape, string> = { square: 'aspect-square', portrait: 'aspect-[3/4]', landscape: 'aspect-[3/2]' };
export const isOpen = (j: MediaJob) => j.status === 'queued' || j.status === 'running';

/** What was made for this workspace, always up to date. */
export function useMediaJobs(workspaceId: string, apiCall: ApiCall, liveRefreshTick: number) {
  const [data, setData] = useState<MediaData | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setData(await apiCall(`/api/customer/media-jobs?workspaceId=${encodeURIComponent(workspaceId)}`));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your pictures and videos.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);
  const open = data?.jobs.filter(isOpen).length ?? 0;
  // Live updates normally bring the news. This is the safety net while something is being made.
  useEffect(() => {
    if (open === 0) return;
    const timer = setInterval(() => void load(), 10_000);
    return () => clearInterval(timer);
  }, [open, load]);
  return { data, error, open, load };
}

export function LoadingOrError({ error, retry }: { error: string; retry: () => Promise<void> }) {
  return error ? (
    <div role="alert" className={`${cardCls} text-center space-y-3`}>
      <p className="text-sm">{error}</p>
      <button type="button" onClick={() => void retry()} className={secondaryBtnCls}><RefreshCw className="h-3.5 w-3.5" /> Try again</button>
    </div>
  ) : (
    <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>Loading…</div>
  );
}

export function Options<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: ReadonlyArray<{ id: T; label: string; hint?: string }>; onChange: (v: T) => void }) {
  return (
    <fieldset>
      <legend className={`${mutedCls} mb-1.5`}>{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button key={o.id} type="button" aria-pressed={value === o.id} title={o.hint} onClick={() => onChange(o.id)} className={`px-3 py-1.5 rounded-lg text-[13px] font-medium cursor-pointer border ${value === o.id ? 'seg-on border-transparent' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Loaded only when someone wants to see it, because videos are large. */
function MadeVideo({ job, workspaceId }: { job: MediaJob; workspaceId: string }) {
  const [url, setUrl] = useState('');
  const poster = job.plan?.scenes.find((s) => s.pictureId)?.pictureId ?? job.startPictureId;
  const [ending, setEnding] = useState('mp4');
  const [state, setState] = useState<'closed' | 'loading' | 'failed'>('closed');
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const open = async () => {
    setState('loading');
    try {
      const res = await authFetch(`/api/customer/media-jobs/${job.id}/file?workspaceId=${encodeURIComponent(workspaceId)}`);
      if (!res.ok) throw new Error();
      const file = await res.blob();
      setEnding(file.type === 'video/webm' ? 'webm' : 'mp4');
      setUrl(URL.createObjectURL(file));
    } catch {
      setState('failed');
    }
  };
  if (url) {
    return (
      <div className="space-y-2">
        <video controls autoPlay loop={!job.plan} muted={!job.plan?.voice} playsInline src={url} aria-label={job.prompt} className={`w-full ${RATIO[job.shape]} rounded-lg bg-slate-950 object-contain`} />
        <a href={url} download={`${job.prompt.slice(0, 40).replace(/[^\p{L}\p{N} -]/gu, '').trim() || 'video'}.${ending}`} className={secondaryBtnCls}><Download className="h-3.5 w-3.5" /> Save to my device</a>
      </div>
    );
  }
  return (
    <button type="button" disabled={state === 'loading'} onClick={() => void open()} style={poster ? { backgroundImage: `linear-gradient(rgb(2 6 23 / .45), rgb(2 6 23 / .45)), url(${pictureUrl(poster, true)})` } : undefined} className={`w-full ${RATIO[job.shape]} grid place-content-center justify-items-center gap-2 rounded-lg bg-slate-900 bg-cover bg-center text-slate-100 text-sm cursor-pointer`}>
      <Play className="h-8 w-8" />
      {state === 'loading' ? 'Opening…' : state === 'failed' ? 'Could not open it. Try again' : `Watch${job.bytes ? ` (${(job.bytes / 1024 / 1024).toFixed(1)} MB)` : ''}`}
    </button>
  );
}

export function MadeList({ title, note, jobs, workspaceId, apiCall, notify, reload, onAgain, onUseInGraphic }: { title: string; note: string; jobs: MediaJob[]; workspaceId: string; apiCall: ApiCall; notify: Notify; reload: () => Promise<void>; onAgain: (job: MediaJob) => void; onUseInGraphic: (pictureId: string) => void }) {
  const remove = async (job: MediaJob) => {
    if (job.status === 'done' && !isPictureKind(job.kind) && !window.confirm('Delete this video for good?')) return;
    try {
      await apiCall(`/api/customer/media-jobs/${job.id}`, { method: 'DELETE', body: JSON.stringify({ workspaceId }) });
      await reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'This did not work.', 'error');
    }
  };
  return (
    <section aria-label={title} className={`${cardCls} space-y-4`}>
      <h2 className="font-display text-base font-semibold">{title}</h2>
      <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
            {jobs.map((job) => (
              <li key={job.id} className="min-w-0 space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                {isOpen(job) && (
                  <div role="status" className={`${RATIO[job.shape]} grid place-content-center justify-items-center gap-2 rounded-lg bg-slate-100 dark:bg-slate-900 text-sm text-slate-500`}>
                    <Sparkles className="h-6 w-6 motion-safe:animate-pulse text-orange-500" />
                    {job.status === 'queued' ? 'Waiting for its turn…' : job.kind === 'video' ? 'Being made. This takes minutes…' : job.kind === 'reel' ? 'Being made. This takes about a minute…' : 'Being made…'}
                  </div>
                )}
                {job.status === 'failed' && <p className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">{job.error}</p>}
                {job.status === 'done' && !job.resultExists && <p className="rounded-lg bg-slate-100 dark:bg-slate-900 p-3 text-sm text-slate-500">You deleted this {isPictureKind(job.kind) ? 'picture' : 'video'}.</p>}
                {job.status === 'done' && job.resultExists && isPictureKind(job.kind) && (
                  <a href={pictureUrl(job.resultId!)} target="_blank" rel="noreferrer" className={`block ${RATIO[job.shape]} overflow-hidden rounded-lg ${job.kind === 'cutout' ? 'see-through' : 'bg-slate-300'}`}>
                    <img src={pictureUrl(job.resultId!)} alt={job.prompt} loading="lazy" className={`h-full w-full ${job.kind === 'cutout' ? 'object-contain' : 'object-cover'}`} />
                  </a>
                )}
                {job.status === 'done' && job.resultExists && !isPictureKind(job.kind) && <MadeVideo job={job} workspaceId={workspaceId} />}
                <p className="text-sm line-clamp-3 break-words" title={job.prompt}>{job.prompt}</p>
                <p className={mutedCls}>
                  {new Date(job.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                  {job.status === 'done' && ` · ${job.credits} ${job.credits === 1 ? 'credit' : 'credits'}`}
                  {job.kind === 'reel' && job.status === 'done' && job.seconds && ` · ${job.seconds} seconds`}
                  {job.model && ` · ${job.model.split('/').pop()}`}
                </p>
                <div className="flex flex-wrap gap-2">
                  {job.status === 'done' && job.resultExists && isPictureKind(job.kind) && <button type="button" onClick={() => onUseInGraphic(job.resultId!)} className={secondaryBtnCls}><PencilRuler className="h-3.5 w-3.5" /> Add text</button>}
                  {!isOpen(job) && <button type="button" onClick={() => onAgain(job)} className={secondaryBtnCls}><RefreshCw className="h-3.5 w-3.5" /> {job.kind === 'reel' ? 'Change and make again' : 'Use again'}</button>}
                  <button type="button" onClick={() => void remove(job)} className={secondaryBtnCls}>
                    {isOpen(job) ? <><X className="h-3.5 w-3.5" /> Stop</> : <><Trash2 className="h-3.5 w-3.5" /> {!isPictureKind(job.kind) && job.status === 'done' ? 'Delete' : 'Remove from list'}</>}
                  </button>
                </div>
              </li>
            ))}
          </ul>
      <p className={mutedCls}>{note}</p>
    </section>
  );
}
