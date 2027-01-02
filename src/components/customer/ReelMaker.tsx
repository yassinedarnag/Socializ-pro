import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Clapperboard, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { readableTextOn } from '../../utils/landingPage.ts';
import { MAX_WAITING, MEDIA_SHAPES, type MediaShape } from '../../utils/mediaPrompts.ts';
import { pictureUrl } from '../../utils/pictures.ts';
import { emptyScene, MAX_SCENE_SPEECH, MAX_SCENE_TEXT, MAX_SCENES, readReelPlan, REEL_LOOKS, REEL_VOICES, reelCredits, reelSeconds, SCENE_SECONDS, sceneSeconds, type ReelPlan, type ReelScene } from '../../utils/reels.ts';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { LoadingOrError, MadeList, Options, useMediaJobs, type MediaJob, type Notify } from './MadeMedia.tsx';
import type { ApiCall } from './pictureFiles.ts';
import { PictureChoices, PicturePicker } from './PicturePicker.tsx';
import { VideoUpload } from './VideoUpload.tsx';

export interface ReelDraft {
  name: string;
  shape: MediaShape;
  plan: ReelPlan;
}
export const emptyReel = (): ReelDraft => ({ name: '', shape: 'portrait', plan: { scenes: [], look: 'calm', voice: null, ending: '' } });

interface Props {
  workspaceId: string;
  liveRefreshTick: number;
  brand: { name: string; logoId: string | null; primaryColor: string; secondaryColor: string };
  draft: ReelDraft;
  setDraft: React.Dispatch<React.SetStateAction<ReelDraft>>;
  apiCall: ApiCall;
  notify: Notify;
  onUseInGraphic: (pictureId: string) => void;
  onUseInPost: (videoId: string) => void;
}

const FRAME: Record<MediaShape, string> = { portrait: 'aspect-[9/16] max-w-[260px]', square: 'aspect-square max-w-[340px]', landscape: 'aspect-video' };

/** A picture of how a scene will look. The finished video is made on the server, so small differences are possible. */
function Preview({ scene, clip, ending, shape, brand, playing }: { scene: ReelScene | null; clip: MediaJob | undefined; ending: string; shape: MediaShape; brand: Props['brand']; playing: boolean }) {
  const ink = readableTextOn(brand.secondaryColor) === '#ffffff' ? '#ffffff' : '#0f172a';
  const text = scene?.text ?? ending;
  const filled = Boolean(scene?.pictureId || scene?.clipId);
  return (
    <div aria-label="Preview" role="img" className={`relative mx-auto w-full ${FRAME[shape]} overflow-hidden rounded-2xl shadow-xl [container-type:inline-size]`} style={{ background: `radial-gradient(circle at 85% 12%, color-mix(in srgb, ${brand.primaryColor} 55%, transparent), transparent 90%), ${brand.secondaryColor}` }}>
      {scene?.pictureId && <img key={scene.pictureId} src={pictureUrl(scene.pictureId)} alt="" className={`absolute inset-0 h-full w-full object-cover ${playing ? 'reel-zoom' : ''}`} />}
      {scene?.clipId && (clip?.poster ? <img src={clip.poster} alt="" className="absolute inset-0 h-full w-full object-cover" /> : <span className="absolute inset-0 grid place-content-center bg-slate-800 text-sm text-slate-200">{clip ? 'Video' : 'This video was deleted'}</span>)}
      {filled && text && <span className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/40 via-30% to-transparent to-55%" />}
      {scene ? (
        text && (
          <span dir="auto" className={`absolute inset-x-[8%] font-display font-extrabold leading-tight break-words ${filled ? (shape === 'portrait' ? 'bottom-[20%]' : 'bottom-[10%]') : 'top-1/2 -translate-y-1/2'}`} style={{ color: filled ? '#fff' : ink, fontSize: shape === 'landscape' ? '4cqw' : filled ? '7.4cqw' : '8.7cqw' }}>
            <span className="mb-[3cqw] block h-[1.1cqw] w-[13cqw] rounded-full" style={{ background: brand.primaryColor }} />
            {text}
          </span>
        )
      ) : (
        <span className="absolute inset-[8%] flex flex-col items-center justify-center gap-[5cqw] text-center font-display font-extrabold leading-tight" style={{ color: ink }}>
          {brand.logoId && <span className="rounded-[3cqw] bg-white p-[3cqw]"><img src={pictureUrl(brand.logoId, true)} alt="" className="max-h-[22cqw] max-w-[40cqw] object-contain" /></span>}
          <span style={{ fontSize: shape === 'landscape' ? '2.9cqw' : '5cqw' }}>{brand.name}</span>
          <span dir="auto" style={{ fontSize: shape === 'landscape' ? '4.3cqw' : '7.2cqw' }}>{text}</span>
        </span>
      )}
    </div>
  );
}

/** The longest scene that the video fills, so nothing is shown twice. */
const bestLength = (clip: MediaJob) => SCENE_SECONDS.filter((n) => n <= (clip.seconds ?? 3) && n <= 15).at(-1) ?? 2;

function ClipChoices({ clips, onPick }: { clips: MediaJob[]; onPick: (clip: MediaJob) => void }) {
  if (clips.length === 0) return <p className={mutedCls}>You have no videos yet.</p>;
  return (
    <div className="grid max-h-64 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-5">
      {clips.map((c) => (
        <button key={c.id} type="button" title={c.prompt} aria-label={`Use the video ${c.prompt}`} onClick={() => onPick(c)} className="relative grid aspect-square cursor-pointer place-items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-900 text-slate-100 hover:border-orange-500 dark:border-slate-700">
          {c.poster ? <img src={c.poster} alt="" className="h-full w-full object-cover" /> : <Clapperboard className="h-5 w-5" />}
          {c.seconds && <span className="absolute bottom-1 end-1 rounded bg-black/70 px-1 text-[11px] font-semibold">{c.seconds} s</span>}
        </button>
      ))}
    </div>
  );
}

export function ReelMaker({ workspaceId, liveRefreshTick, brand, draft, setDraft, apiCall, notify, onUseInGraphic, onUseInPost }: Props) {
  const { data, error, open, load } = useMediaJobs(workspaceId, apiCall, liveRefreshTick);
  const [at, setAt] = useState(0);
  const [adding, setAdding] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const { name, shape, plan } = draft;
  const { scenes } = plan;
  const steps = scenes.length + (plan.ending ? 1 : 0);
  const current = Math.min(at, Math.max(0, steps - 1));
  const length = scenes[current] ? sceneSeconds(scenes[current]) : 3;
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      if (current + 1 < steps) setAt(current + 1);
      else setPlaying(false);
    }, length * 1000);
    return () => clearTimeout(timer);
  }, [playing, current, steps, length]);
  if (!data) return <LoadingOrError error={error} retry={load} />;

  const setPlan = (patch: Partial<ReelPlan>) => setDraft((d) => ({ ...d, plan: { ...d.plan, ...patch } }));
  const change = (i: number, patch: Partial<ReelScene>) => setPlan({ scenes: scenes.map((s, n) => (n === i ? { ...s, ...patch } : s)) });
  const addScene = (pictureId: string | null, clip?: MediaJob) => {
    setDraft((d) => (d.plan.scenes.length >= MAX_SCENES ? d : { ...d, plan: { ...d.plan, scenes: [...d.plan.scenes, { ...emptyScene(pictureId), ...(clip && { clipId: clip.id, clipSound: clip.kind === 'upload', seconds: bestLength(clip) }) }] } }));
    setAt(scenes.length);
    setAdding(true); // until "Done"
  };
  const move = (i: number, by: number) => {
    const next = [...scenes];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setPlan({ scenes: next });
    setAt(i + by);
  };
  const clips = data.jobs.filter((j) => (j.kind === 'video' || j.kind === 'upload') && j.status === 'done' && j.resultExists);
  const clipOf = (s: ReelScene | undefined) => clips.find((c) => c.id === s?.clipId);
  const reels = data.jobs.filter((j) => j.kind === 'reel' || j.kind === 'upload');
  const checked = scenes.length > 0 ? readReelPlan(plan) : '';
  const cost = reelCredits(plan.voice);
  const why = typeof checked === 'string' ? checked : open >= MAX_WAITING ? `${MAX_WAITING} are already being made. Please wait until one is ready.` : data.creditsLeft < cost ? `You have ${data.creditsLeft} AI credits left this month. This needs ${cost}.` : '';
  const scene = scenes[current] as ReelScene | undefined;

  const make = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiCall('/api/customer/media-jobs', { method: 'POST', body: JSON.stringify({ workspaceId, kind: 'reel', prompt: name.trim() || scenes.find((s) => s.text)?.text.slice(0, 80) || 'My video', shape, plan }) });
      notify('Your video is being made. This takes about a minute.', 'success');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'This did not work.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {!data.available.reel ? (
        <p role="status" className={`${cardCls} text-center text-sm`}>Making videos is not available yet. You can write a video script and film it with your phone.</p>
      ) : (
        <form onSubmit={make} className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
          <div className={`${cardCls} space-y-5`}>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <label className={`block grow max-w-sm ${mutedCls}`}>Name of the video<input maxLength={80} value={name} placeholder="e.g. Autumn offer" onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} className={`${inputCls} mt-1`} /></label>
              <span className={mutedCls}>{data.creditsLeft.toLocaleString('en-US')} AI credits left this month</span>
            </div>
            <div className="flex flex-wrap gap-x-8 gap-y-4">
              <Options label="Shape" value={shape} options={MEDIA_SHAPES} onChange={(v) => setDraft((d) => ({ ...d, shape: v }))} />
              <Options label="Movement" value={plan.look} options={REEL_LOOKS} onChange={(look) => setPlan({ look })} />
            </div>

            <div className="space-y-2">
              <p className={mutedCls}>Scenes ({scenes.length} of {MAX_SCENES})</p>
              <ol className="flex flex-wrap gap-2">
                {scenes.map((s, i) => (
                  <li key={i}>
                    <button type="button" aria-pressed={i === current} aria-label={`Scene ${i + 1}`} onClick={() => { setPlaying(false); setAt(i); }} style={s.pictureId ? undefined : { background: brand.secondaryColor }} className={`relative block h-20 w-16 overflow-hidden rounded-lg border-2 cursor-pointer ${i === current ? 'border-orange-500' : 'border-slate-300 dark:border-slate-700'}`}>
                      {s.pictureId && <img src={pictureUrl(s.pictureId, true)} alt="" className="h-full w-full object-cover" />}
                      {s.clipId && (clipOf(s)?.poster ? <img src={clipOf(s)!.poster!} alt="" className="h-full w-full object-cover" /> : <Clapperboard className="mx-auto h-5 w-5 text-white" />)}
                      <span className="absolute bottom-0.5 left-0.5 rounded bg-black/70 px-1 text-[11px] font-semibold text-white">{i + 1}</span>
                    </button>
                  </li>
                ))}
                {scenes.length < MAX_SCENES && (
                  <li>
                    <button type="button" aria-expanded={adding} onClick={() => setAdding(!adding)} className="grid h-20 w-16 place-content-center justify-items-center gap-1 rounded-lg border-2 border-dashed border-slate-400 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer"><Plus className="h-5 w-5" /> Add</button>
                  </li>
                )}
              </ol>
              {(adding || scenes.length === 0) && scenes.length < MAX_SCENES && (
                <div className="space-y-2">
                  <p className={mutedCls}>Each picture or video you press becomes a scene.</p>
                  <PictureChoices workspaceId={workspaceId} apiCall={apiCall} onPick={(p) => addScene(p.id)} stayOpen />
                  <div className="space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                    <VideoUpload workspaceId={workspaceId} apiCall={apiCall} onStarted={() => void load()} onReady={(job) => { void load(); addScene(null, job); }} />
                    <ClipChoices clips={clips} onPick={(c) => addScene(null, c)} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => addScene(null)} className={secondaryBtnCls}><Plus className="h-3.5 w-3.5" /> Scene with only text</button>
                    {scenes.length > 0 && <button type="button" onClick={() => setAdding(false)} className={secondaryBtnCls}>Done</button>}
                  </div>
                </div>
              )}
            </div>

            {scene && (
              <fieldset key={current} className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
                <legend className="px-1 text-sm font-semibold">Scene {current + 1}</legend>
                <label className={`block ${mutedCls}`}>Text in the picture<input dir="auto" maxLength={MAX_SCENE_TEXT} value={scene.text} placeholder="Short and clear, e.g. Fresh bread every morning" onChange={(e) => change(current, { text: e.target.value })} className={`${inputCls} mt-1`} /></label>
                {plan.voice && <label className={`block ${mutedCls}`}>What the voice says<textarea rows={2} dir="auto" maxLength={MAX_SCENE_SPEECH} value={scene.speech} onChange={(e) => change(current, { speech: e.target.value })} className={`${inputCls} mt-1`} /></label>}
                <Options label={scene.speech && plan.voice ? 'Length (longer if the voice needs it)' : 'Length'} value={scene.seconds} options={SCENE_SECONDS.filter((n) => n <= 6 || scene.clipId || n === scene.seconds).map((n) => ({ id: n as number, label: `${n} s` }))} onChange={(seconds) => change(current, { seconds })} />
                <PicturePicker workspaceId={workspaceId} label="Picture" value={scene.pictureId} apiCall={apiCall} onChange={(p) => change(current, { pictureId: p?.id ?? null, clipId: null })} />
                {clips.length > 0 && (
                  <label className={`block ${mutedCls}`}>Or a video
                    <select value={scene.clipId ?? ''} onChange={(e) => { const c = clips.find((x) => x.id === e.target.value); change(current, { clipId: c?.id ?? null, clipFrom: 0, clipSound: c?.kind === 'upload', ...(c && { pictureId: null }) }); }} className={`${inputCls} mt-1`}>
                      <option value="">No video</option>
                      {clips.map((c) => <option key={c.id} value={c.id}>{c.prompt.slice(0, 70)}{c.seconds ? ` (${c.seconds} seconds)` : ''}</option>)}
                    </select>
                  </label>
                )}
                {clipOf(scene)?.kind === 'upload' && (
                  <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
                    <label className={`block ${mutedCls}`}>Start at second<input type="number" inputMode="decimal" min={0} max={Math.max(0, (clipOf(scene)!.seconds ?? 1) - 1)} step={0.5} value={scene.clipFrom} onChange={(e) => change(current, { clipFrom: Math.min(Math.max(0, (clipOf(scene)!.seconds ?? 1) - 1), Math.max(0, Number(e.target.value) || 0)) })} className={`${inputCls} mt-1 max-w-28`} /></label>
                    <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={scene.clipSound} onChange={(e) => change(current, { clipSound: e.target.checked })} className="h-4 w-4 accent-orange-500" /> Keep the sound of this video</label>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={current === 0} onClick={() => move(current, -1)} className={secondaryBtnCls}><ArrowUp className="h-3.5 w-3.5" /> Earlier</button>
                  <button type="button" disabled={current >= scenes.length - 1} onClick={() => move(current, 1)} className={secondaryBtnCls}><ArrowDown className="h-3.5 w-3.5" /> Later</button>
                  <button type="button" onClick={() => setPlan({ scenes: scenes.filter((_, n) => n !== current) })} className={secondaryBtnCls}><Trash2 className="h-3.5 w-3.5" /> Remove scene</button>
                </div>
              </fieldset>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className={`block ${mutedCls}`}>Last words, with your logo (not required)<input dir="auto" maxLength={MAX_SCENE_TEXT} value={plan.ending} placeholder="e.g. Order today at our shop" onChange={(e) => setPlan({ ending: e.target.value })} className={`${inputCls} mt-1`} /></label>
              {data.available.voice ? (
                <label className={`block ${mutedCls}`}>Voice
                  <select value={plan.voice ?? ''} onChange={(e) => setPlan({ voice: (e.target.value || null) as ReelPlan['voice'] })} className={`${inputCls} mt-1`}>
                    <option value="">No voice</option>
                    {REEL_VOICES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                  </select>
                </label>
              ) : (
                <p className={`self-end ${mutedCls}`}>A spoken voice is not available yet. Pictures are silent; you can add music in Instagram or TikTok.</p>
              )}
            </div>
          </div>

          <div className={`${cardCls} space-y-4 lg:sticky lg:top-4`}>
            <Preview scene={scene ?? (scenes.length === 0 && !plan.ending ? emptyScene() : null)} clip={clipOf(scene)} ending={plan.ending} shape={shape} brand={brand} playing={playing} />
            <div className="flex items-center justify-between gap-2">
              <button type="button" disabled={steps === 0} onClick={() => { if (!playing) setAt(0); setPlaying(!playing); }} className={secondaryBtnCls}>{playing ? <><Pause className="h-3.5 w-3.5" /> Stop</> : <><Play className="h-3.5 w-3.5" /> Preview</>}</button>
              <span className={mutedCls}>{scenes.length > 0 ? `${plan.voice ? 'about ' : ''}${Math.round(reelSeconds({ scenes: plan.voice ? scenes : scenes.map((s) => ({ ...s, speech: '' })), ending: plan.ending }))} seconds` : ''}</span>
            </div>
            <button type="submit" disabled={busy || scenes.length === 0 || why !== ''} className={`${primaryBtnCls} w-full`}><Clapperboard className="h-3.5 w-3.5" /> {busy ? 'Sending…' : `Make this video (${cost} credits)`}</button>
            <p className={mutedCls}>{why || 'Full HD, ready for Reels, TikTok, Shorts and your website. Credits are used only when it is ready.'}</p>
          </div>
        </form>
      )}
      {reels.length > 0 && (
        <MadeList title="Your videos" note="LinkedIn, Facebook and Instagram: once connected, use a video in a post and publish it from here. Other networks: save it to your device and post it there. If you use AI pictures, clips or the AI voice, you must tell viewers in some countries." jobs={reels} workspaceId={workspaceId} apiCall={apiCall} notify={notify} reload={load} onUseInGraphic={onUseInGraphic} onUseInPost={onUseInPost}
          onAgain={(job) => { if (job.plan) { setDraft({ name: job.prompt, shape: job.shape, plan: job.plan }); setAt(0); window.scrollTo({ top: 0, behavior: 'smooth' }); } }} />
      )}
    </div>
  );
}
