import React, { useEffect, useRef, useState } from 'react';
import { Upload, X } from 'lucide-react';
import { getActiveBearerToken } from '../../lib/firebase.ts';
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_SECONDS } from '../../utils/mediaPrompts.ts';
import { mutedCls, secondaryBtnCls } from './growthUi.ts';
import type { MediaData, MediaJob } from './MadeMedia.tsx';
import type { ApiCall } from './pictureFiles.ts';

/** fetch cannot tell how much was sent, so this uses the older way. */
async function send(file: File, workspaceId: string, request: XMLHttpRequest, onProgress: (part: number) => void): Promise<{ id: string }> {
  const token = await getActiveBearerToken();
  return new Promise((resolve, reject) => {
    request.open('POST', `/api/customer/videos?${new URLSearchParams({ workspaceId, name: file.name })}`);
    request.setRequestHeader('Authorization', `Bearer ${token}`);
    request.setRequestHeader('Content-Type', 'application/octet-stream');
    request.responseType = 'json';
    request.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    request.onload = () => (request.status === 201 ? resolve(request.response.job) : reject(new Error(request.response?.error || 'The video could not be uploaded.')));
    request.onerror = () => reject(new Error('The connection was lost. Please try again.'));
    request.onabort = () => reject(new DOMException('', 'AbortError'));
    request.send(file);
  });
}

/** Sends a video from this device, waits until it is ready, and hands it over. */
export function VideoUpload({ workspaceId, apiCall, onReady, onStarted }: { workspaceId: string; apiCall: ApiCall; onReady?: (job: MediaJob) => void; onStarted?: () => void }) {
  const input = useRef<HTMLInputElement | null>(null);
  const request = useRef<XMLHttpRequest | null>(null);
  const [state, setState] = useState<{ step: 'idle' } | { step: 'sending'; part: number } | { step: 'preparing'; jobId: string }>({ step: 'idle' });
  const [problem, setProblem] = useState('');
  const ready = useRef(onReady);
  ready.current = onReady;
  useEffect(() => () => request.current?.abort(), []);

  const jobId = state.step === 'preparing' ? state.jobId : null;
  useEffect(() => {
    if (!jobId) return;
    let stopped = false;
    const timer = setInterval(async () => {
      try {
        const { jobs } = (await apiCall(`/api/customer/media-jobs?workspaceId=${encodeURIComponent(workspaceId)}`)) as MediaData;
        const job = jobs.find((j) => j.id === jobId);
        if (stopped || (job && job.status !== 'done' && job.status !== 'failed')) return;
        setState({ step: 'idle' });
        if (job?.status === 'done') ready.current?.(job);
        else if (job) setProblem(job.error ?? 'This video could not be prepared.');
      } catch {
        // tried again in a moment
      }
    }, 2500);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [jobId, apiCall, workspaceId]);

  const start = async (file: File | undefined) => {
    if (!file) return;
    setProblem('');
    if (file.size > MAX_UPLOAD_BYTES) return setProblem(`This video has ${Math.round(file.size / 1_000_000)} MB. Up to ${MAX_UPLOAD_BYTES / 1_000_000} MB is possible. Cut it, or export it smaller.`);
    setState({ step: 'sending', part: 0 });
    request.current = new XMLHttpRequest();
    try {
      const { id } = await send(file, workspaceId, request.current, (part) => setState({ step: 'sending', part }));
      setState({ step: 'preparing', jobId: id });
      onStarted?.();
    } catch (err) {
      setState({ step: 'idle' });
      if (!(err instanceof DOMException)) setProblem(err instanceof Error ? err.message : 'The video could not be uploaded.');
    } finally {
      request.current = null;
    }
  };

  const percent = state.step === 'sending' ? Math.round(state.part * 100) : 0;
  return (
    <div className="space-y-2">
      <input ref={input} type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm" aria-label="Upload a video" className="hidden" onChange={(e) => { void start(e.target.files?.[0]); e.target.value = ''; }} />
      {state.step === 'sending' ? (
        <div className="flex flex-wrap items-center gap-3">
          <div role="progressbar" aria-label="Uploading the video" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="h-2 w-40 overflow-hidden rounded-full bg-slate-300 dark:bg-slate-700"><span className="block h-full rounded-full bg-orange-500" style={{ width: `${percent}%` }} /></div>
          <span className="text-xs tabular-nums">{percent < 100 ? `Uploading… ${percent}%` : 'Checking the video…'}</span>
          <button type="button" onClick={() => request.current?.abort()} className={secondaryBtnCls}><X className="h-3.5 w-3.5" /> Stop</button>
        </div>
      ) : state.step === 'preparing' ? (
        <p role="status" className="text-sm">Your video is being prepared. This can take a few minutes…</p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => input.current?.click()} className={secondaryBtnCls}><Upload className="h-3.5 w-3.5" /> Upload a video</button>
          <span className={mutedCls}>MP4, MOV or WebM, up to {MAX_UPLOAD_SECONDS / 60} minutes and {MAX_UPLOAD_BYTES / 1_000_000} MB</span>
        </div>
      )}
      {problem && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{problem}</p>}
    </div>
  );
}
