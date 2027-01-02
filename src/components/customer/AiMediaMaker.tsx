import React, { useState } from 'react';
import { Film, Image as ImageIcon, Scissors, Sparkles, Wand2 } from 'lucide-react';
import { CUTOUT_BACKGROUNDS, isRefusedPrompt, MAX_PROMPT, MAX_WAITING, MEDIA_CREDITS, MEDIA_SHAPES, MEDIA_STYLES, VIDEO_SECONDS, type CutoutBackground, type MediaShape, type MediaStyle } from '../../utils/mediaPrompts.ts';
import { cardCls, inputCls, mutedCls, primaryBtnCls } from './growthUi.ts';
import { LoadingOrError, MadeList, Options, useMediaJobs, type MediaJob, type Notify } from './MadeMedia.tsx';
import type { ApiCall } from './pictureFiles.ts';
import { PicturePicker } from './PicturePicker.tsx';

const KINDS = [
  { id: 'picture', label: 'New picture', icon: ImageIcon, button: 'Make this picture', missing: 'AI pictures are not available yet. You can upload your own pictures or make a graphic.' },
  { id: 'edit', label: 'Change a picture', icon: Wand2, button: 'Change this picture', missing: 'Changing pictures with words is not available yet.' },
  { id: 'cutout', label: 'Remove background', icon: Scissors, button: 'Remove the background', missing: 'Removing backgrounds is not available yet.' },
  { id: 'video', label: 'AI video clip', icon: Film, button: 'Make this clip', missing: 'AI video clips are not available yet. Under “Make a video” you can make one from your own pictures.' },
] as const;
export type AiKind = (typeof KINDS)[number]['id'];
/** What the customer wants to start with, chosen on another screen. */
export interface AiStart {
  kind: AiKind;
  pictureId: string | null;
  pictureName?: string;
  prompt?: string;
}

interface Props {
  workspaceId: string;
  liveRefreshTick: number;
  start: AiStart;
  apiCall: ApiCall;
  notify: Notify;
  onUseInGraphic: (pictureId: string) => void;
  onUseInPost: (videoId: string) => void;
}

const IDEAS = ['Put it on a white marble table', 'Make it a warm evening with candle light', 'Put autumn leaves around it', 'Remove everything from the table except the product'];

export function AiMediaMaker({ workspaceId, liveRefreshTick, start, apiCall, notify, onUseInGraphic, onUseInPost }: Props) {
  const { data, error, open, load } = useMediaJobs(workspaceId, apiCall, liveRefreshTick);
  const [kind, setKind] = useState<AiKind>(start.kind);
  const [prompt, setPrompt] = useState(start.prompt ?? '');
  const [style, setStyle] = useState<MediaStyle>('photo');
  const [background, setBackground] = useState<CutoutBackground>('transparent');
  const [shape, setShape] = useState<MediaShape>('square');
  const [seconds, setSeconds] = useState<number>(5);
  const [pictureId, setPictureId] = useState<string | null>(start.pictureId);
  const [pictureName, setPictureName] = useState(start.pictureName ?? '');
  const [busy, setBusy] = useState(false);
  if (!data) return <LoadingOrError error={error} retry={load} />;

  const { button, missing } = KINDS.find((k) => k.id === kind)!;
  const cost = MEDIA_CREDITS[kind];
  const words = kind !== 'cutout';
  const needsPicture = kind === 'edit' || kind === 'cutout';
  const refused = words && isRefusedPrompt(prompt);
  const why = open >= MAX_WAITING ? `${MAX_WAITING} are already being made. Please wait until one is ready.` : data.creditsLeft < cost ? `You have ${data.creditsLeft} AI credits left this month. This needs ${cost}.` : '';
  const jobs = data.jobs.filter((j) => j.kind !== 'reel' && j.kind !== 'upload');

  const make = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const wish = {
      picture: { prompt, style, shape },
      edit: { prompt, startPictureId: pictureId },
      cutout: { prompt: `${pictureName.slice(0, 58).trim() || 'Picture'} without background`, style: background, startPictureId: pictureId },
      video: { prompt, style, shape, seconds, startPictureId: pictureId },
    }[kind];
    try {
      await apiCall('/api/customer/media-jobs', { method: 'POST', body: JSON.stringify({ workspaceId, kind, ...wish }) });
      notify(kind === 'video' ? 'Your clip is being made. This takes a few minutes; you can go on working.' : 'Your picture is being made.', 'success');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'This did not work.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const again = (job: MediaJob) => {
    if (job.kind === 'reel' || job.kind === 'upload') return;
    setKind(job.kind);
    setPictureId(job.startPictureId);
    if (job.kind === 'cutout') setBackground(job.style as CutoutBackground);
    else setPrompt(job.prompt);
    if (job.kind === 'picture' || job.kind === 'video') {
      setStyle(job.style as MediaStyle);
      setShape(job.shape);
    }
    if (job.kind === 'video' && job.seconds) setSeconds(job.seconds);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-5">
      <form onSubmit={make} className={`${cardCls} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {KINDS.map((k) => (
              <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)} className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold cursor-pointer border ${kind === k.id ? 'seg-on border-transparent' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}>
                <k.icon className="h-4 w-4" /> {k.label}
              </button>
            ))}
          </div>
          <span className={mutedCls}>{data.creditsLeft.toLocaleString('en-US')} AI credits left this month</span>
        </div>
        {!data.available[kind] ? (
          <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-800 dark:text-amber-200">{missing}</p>
        ) : (
          <>
            {needsPicture && <PicturePicker key={kind} workspaceId={workspaceId} label={kind === 'edit' ? 'Which picture should change?' : 'Which picture?'} value={pictureId} apiCall={apiCall} onChange={(p) => { setPictureId(p?.id ?? null); setPictureName(p?.name ?? ''); }} />}
            {words && (
              <label className={`block ${mutedCls}`}>
                {kind === 'edit' ? 'What should change?' : 'What should it show?'}
                <textarea required rows={3} maxLength={MAX_PROMPT} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={{ picture: 'e.g. A cup of coffee and a croissant on a wooden table by the window, morning sun', edit: 'e.g. Put the cup on a white marble table with a blue wall behind it', video: 'e.g. Steam rises slowly from a cup of coffee, the camera moves closer' }[kind as 'picture' | 'edit' | 'video']} className={`${inputCls} mt-1`} />
              </label>
            )}
            {kind === 'edit' && (
              <div className="flex flex-wrap gap-1.5">
                {IDEAS.map((idea) => <button key={idea} type="button" onClick={() => setPrompt(idea)} className="rounded-full border border-slate-200 dark:border-slate-700 px-3 py-1 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">{idea}</button>)}
              </div>
            )}
            {refused && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">Nudity, sexual content, extreme violence and fake pictures of real people are not allowed.</p>}
            <div className="flex flex-wrap gap-x-8 gap-y-4 empty:hidden">
              {(kind === 'picture' || kind === 'video') && <Options label="Style" value={style} options={MEDIA_STYLES} onChange={setStyle} />}
              {(kind === 'picture' || kind === 'video') && <Options label="Shape" value={shape} options={MEDIA_SHAPES} onChange={setShape} />}
              {kind === 'video' && <Options label="Length" value={seconds} options={VIDEO_SECONDS.map((s) => ({ id: s as number, label: `${s} seconds` }))} onChange={setSeconds} />}
              {kind === 'cutout' && <Options label="New background" value={background} options={CUTOUT_BACKGROUNDS} onChange={setBackground} />}
            </div>
            {kind === 'video' && <PicturePicker workspaceId={workspaceId} label="Start from a picture (not required)" value={pictureId} apiCall={apiCall} onChange={(p) => setPictureId(p?.id ?? null)} />}
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" disabled={busy || refused || (words && !prompt.trim()) || (needsPicture && !pictureId) || why !== ''} className={primaryBtnCls}><Sparkles className="h-3.5 w-3.5" /> {busy ? 'Sending…' : `${button} (${cost} ${cost === 1 ? 'credit' : 'credits'})`}</button>
              {why && <span className="text-sm text-amber-700 dark:text-amber-300">{why}</span>}
            </div>
            <p className={mutedCls}>
              {kind === 'cutout'
                ? 'Credits are used only when it is ready. Your original picture stays as it is. Fine hair and glass can be difficult: look at the edges.'
                : `Credits are used only when it is ready.${kind === 'edit' ? ' Your original picture stays as it is.' : ''} AI can make mistakes, and written words in a picture are often wrong: add your text with “Make a graphic”. Do not show real people, or your products in a way that is not true. In some countries you must tell viewers that AI made it.`}
            </p>
          </>
        )}
      </form>
      {jobs.length > 0 ? (
        <MadeList title="Made with AI" note="Finished pictures are also in your picture library, ready for posts, landing pages and videos. Use clips in a post, as scenes under “Make a video”, or save them to your device." jobs={jobs} workspaceId={workspaceId} apiCall={apiCall} notify={notify} reload={load} onAgain={again} onUseInGraphic={onUseInGraphic} onUseInPost={onUseInPost} />
      ) : (
        data.available[kind] && <div className={`${cardCls} text-center text-sm text-slate-500`}>Nothing here yet.</div>
      )}
    </div>
  );
}
