import React, { useCallback, useEffect, useState } from 'react';
import { Download, Film, Image as ImageIcon, PencilRuler, Play, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { isRefusedPrompt, MAX_PROMPT, MAX_WAITING, MEDIA_CREDITS, MEDIA_SHAPES, MEDIA_STYLES, VIDEO_SECONDS, type MediaKind, type MediaShape, type MediaStyle } from '../../utils/mediaPrompts.ts';
import { pictureUrl } from '../../utils/pictures.ts';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import type { ApiCall } from './pictureFiles.ts';
import { PicturePicker } from './PicturePicker.tsx';

interface MediaJob {
  id: string;
  kind: MediaKind;
  prompt: string;
  style: string;
  shape: MediaShape;
  seconds: number | null;
  status: 'queued' | 'running' | 'done' | 'failed';
  credits: number;
  error: string | null;
  resultId: string | null;
  resultExists: boolean;
  createdAt: string;
  model: string | null;
  bytes: number | null;
}
interface MediaData {
  available: Record<MediaKind, boolean>;
  creditsLeft: number;
  jobs: MediaJob[];
}
interface Props {
  workspaceId: string;
  liveRefreshTick: number;
  apiCall: ApiCall;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onUseInGraphic: (pictureId: string) => void;
}

const KINDS = [
  { id: 'picture', label: 'Picture', icon: ImageIcon },
  { id: 'video', label: 'Short video', icon: Film },
] as const;
const RATIO: Record<MediaShape, string> = { square: 'aspect-square', portrait: 'aspect-[3/4]', landscape: 'aspect-[3/2]' };
const isOpen = (j: MediaJob) => j.status === 'queued' || j.status === 'running';

function Options<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: ReadonlyArray<{ id: T; label: string; hint?: string }>; onChange: (v: T) => void }) {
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
        <video controls autoPlay loop muted playsInline src={url} aria-label={job.prompt} className={`w-full ${RATIO[job.shape]} rounded-lg bg-slate-950 object-contain`} />
        <a href={url} download={`${job.prompt.slice(0, 40).replace(/[^\p{L}\p{N} -]/gu, '').trim() || 'video'}.${ending}`} className={secondaryBtnCls}><Download className="h-3.5 w-3.5" /> Save to my device</a>
      </div>
    );
  }
  return (
    <button type="button" disabled={state === 'loading'} onClick={() => void open()} className={`w-full ${RATIO[job.shape]} grid place-content-center justify-items-center gap-2 rounded-lg bg-slate-900 text-slate-100 text-sm cursor-pointer`}>
      <Play className="h-8 w-8" />
      {state === 'loading' ? 'Opening…' : state === 'failed' ? 'Could not open it. Try again' : `Watch${job.bytes ? ` (${(job.bytes / 1024 / 1024).toFixed(1)} MB)` : ''}`}
    </button>
  );
}

export function AiMediaMaker({ workspaceId, liveRefreshTick, apiCall, notify, onUseInGraphic }: Props) {
  const [data, setData] = useState<MediaData | null>(null);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<MediaKind>('picture');
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState<MediaStyle>('photo');
  const [shape, setShape] = useState<MediaShape>('square');
  const [seconds, setSeconds] = useState<number>(5);
  const [startPictureId, setStartPictureId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await apiCall(`/api/customer/media-jobs?workspaceId=${encodeURIComponent(workspaceId)}`));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your AI pictures and videos.');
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

  if (!data) {
    return error ? (
      <div role="alert" className={`${cardCls} text-center space-y-3`}>
        <p className="text-sm">{error}</p>
        <button type="button" onClick={() => void load()} className={secondaryBtnCls}><RefreshCw className="h-3.5 w-3.5" /> Try again</button>
      </div>
    ) : (
      <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>Loading…</div>
    );
  }

  const cost = MEDIA_CREDITS[kind];
  const ready = data.available[kind];
  const refused = isRefusedPrompt(prompt);
  const why = open >= MAX_WAITING ? `${MAX_WAITING} are already being made. Please wait until one is ready.` : data.creditsLeft < cost ? `You have ${data.creditsLeft} AI credits left this month. This needs ${cost}.` : '';

  const make = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiCall('/api/customer/media-jobs', { method: 'POST', body: JSON.stringify({ workspaceId, kind, prompt, style, shape, ...(kind === 'video' ? { seconds, startPictureId } : {}) }) });
      notify(kind === 'picture' ? 'Your picture is being made.' : 'Your video is being made. This takes a few minutes; you can go on working.', 'success');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'This did not work.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const remove = async (job: MediaJob) => {
    if (job.status === 'done' && job.kind === 'video' && !window.confirm('Delete this video for good?')) return;
    try {
      await apiCall(`/api/customer/media-jobs/${job.id}`, { method: 'DELETE', body: JSON.stringify({ workspaceId }) });
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'This did not work.', 'error');
    }
  };
  const again = (job: MediaJob) => {
    setKind(job.kind);
    setPrompt(job.prompt);
    setStyle(job.style as MediaStyle);
    setShape(job.shape);
    if (job.seconds) setSeconds(job.seconds);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-5">
      <form onSubmit={make} className={`${cardCls} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1.5">
            {KINDS.map((k) => (
              <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)} className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold cursor-pointer border ${kind === k.id ? 'seg-on border-transparent' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}>
                <k.icon className="h-4 w-4" /> {k.label}
              </button>
            ))}
          </div>
          <span className={mutedCls}>{data.creditsLeft.toLocaleString('en-US')} AI credits left this month</span>
        </div>
        {!ready ? (
          <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-800 dark:text-amber-200">
            {kind === 'picture' ? 'AI pictures are not available yet. You can upload your own pictures or make a graphic.' : 'AI videos are not available yet. You can write a video script and film it with your phone.'}
          </p>
        ) : (
          <>
            <label className={`block ${mutedCls}`}>
              What should it show?
              <textarea required rows={3} maxLength={MAX_PROMPT} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={kind === 'picture' ? 'e.g. A cup of coffee and a croissant on a wooden table by the window, morning sun' : 'e.g. Steam rises slowly from a cup of coffee, the camera moves closer'} className={`${inputCls} mt-1`} />
            </label>
            {refused && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">Nudity, sexual content, extreme violence and fake pictures of real people are not allowed.</p>}
            <div className="flex flex-wrap gap-x-8 gap-y-4">
              <Options label="Style" value={style} options={MEDIA_STYLES} onChange={setStyle} />
              <Options label="Shape" value={shape} options={MEDIA_SHAPES} onChange={setShape} />
              {kind === 'video' && <Options label="Length" value={seconds} options={VIDEO_SECONDS.map((s) => ({ id: s as number, label: `${s} seconds` }))} onChange={setSeconds} />}
            </div>
            {kind === 'video' && <PicturePicker workspaceId={workspaceId} label="Start from a picture (not required)" value={startPictureId} apiCall={apiCall} onChange={(p) => setStartPictureId(p?.id ?? null)} />}
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" disabled={busy || refused || !prompt.trim() || why !== ''} className={primaryBtnCls}><Sparkles className="h-3.5 w-3.5" /> {busy ? 'Sending…' : `Make this ${kind} (${cost} credits)`}</button>
              {why && <span className="text-sm text-amber-700 dark:text-amber-300">{why}</span>}
            </div>
            <p className={mutedCls}>Credits are used only when it is ready. AI can make mistakes, and written words in a picture are often wrong: add your text with “Make a graphic”. Do not show real people, or your products in a way that is not true. In some countries you must tell viewers that AI made it.</p>
          </>
        )}
      </form>

      {data.jobs.length === 0 ? (
        ready && <div className={`${cardCls} text-center text-sm text-slate-500`}>Nothing here yet. Describe your first {kind} above.</div>
      ) : (
        <section aria-label="Made with AI" className={`${cardCls} space-y-4`}>
          <h2 className="font-display text-base font-semibold">Made with AI</h2>
          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
            {data.jobs.map((job) => (
              <li key={job.id} className="min-w-0 space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                {isOpen(job) && (
                  <div role="status" className={`${RATIO[job.shape]} grid place-content-center justify-items-center gap-2 rounded-lg bg-slate-100 dark:bg-slate-900 text-sm text-slate-500`}>
                    <Sparkles className="h-6 w-6 motion-safe:animate-pulse text-orange-500" />
                    {job.status === 'queued' ? 'Waiting for its turn…' : job.kind === 'video' ? 'Being made. This takes minutes…' : 'Being made…'}
                  </div>
                )}
                {job.status === 'failed' && <p className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">{job.error}</p>}
                {job.status === 'done' && !job.resultExists && <p className="rounded-lg bg-slate-100 dark:bg-slate-900 p-3 text-sm text-slate-500">You deleted this {job.kind}.</p>}
                {job.status === 'done' && job.resultExists && job.kind === 'picture' && (
                  <a href={pictureUrl(job.resultId!)} target="_blank" rel="noreferrer" className={`block ${RATIO[job.shape]} overflow-hidden rounded-lg bg-slate-300`}>
                    <img src={pictureUrl(job.resultId!)} alt={job.prompt} loading="lazy" className="h-full w-full object-cover" />
                  </a>
                )}
                {job.status === 'done' && job.resultExists && job.kind === 'video' && <MadeVideo job={job} workspaceId={workspaceId} />}
                <p className="text-sm line-clamp-3 break-words" title={job.prompt}>{job.prompt}</p>
                <p className={mutedCls}>
                  {new Date(job.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                  {job.status === 'done' && ` · ${job.credits} credits`}
                  {job.model && ` · ${job.model.split('/').pop()}`}
                </p>
                <div className="flex flex-wrap gap-2">
                  {job.status === 'done' && job.resultExists && job.kind === 'picture' && <button type="button" onClick={() => onUseInGraphic(job.resultId!)} className={secondaryBtnCls}><PencilRuler className="h-3.5 w-3.5" /> Add text</button>}
                  {!isOpen(job) && <button type="button" onClick={() => again(job)} className={secondaryBtnCls}><RefreshCw className="h-3.5 w-3.5" /> Use these words again</button>}
                  <button type="button" onClick={() => void remove(job)} className={secondaryBtnCls}>
                    {isOpen(job) ? <><X className="h-3.5 w-3.5" /> Stop</> : <><Trash2 className="h-3.5 w-3.5" /> {job.kind === 'video' && job.status === 'done' ? 'Delete' : 'Remove from list'}</>}
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <p className={mutedCls}>Finished pictures are also in your picture library, ready for posts and landing pages. Videos can be saved to your device and posted from there; publishing them from here is not possible yet.</p>
        </section>
      )}
    </div>
  );
}
