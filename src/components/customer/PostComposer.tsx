import { goesOutAlone, type Links } from '../../utils/socialAccounts.ts';
import React, { useState } from 'react';
import { AlertTriangle, CalendarDays, Check, Lightbulb, Sparkles, Undo2 } from 'lucide-react';
import { canCheckWriting, scoreConversionCopy } from '../../utils/marketingGrowthKit.ts';
import { findAvoided } from '../../utils/brandVoice.ts';
import { CONTENT_LANGUAGES } from '../../utils/languages.ts';
import { joinSchedule } from '../../utils/postTime.ts';
import { buildPostText, checkPost, NETWORKS, postLength, rulesOf } from '../../utils/postPreview.ts';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { PicturePicker } from './PicturePicker.tsx';
import { VideoPicker } from './VideoPicker.tsx';
import { PostPreview, type PreviewBrand } from './PostPreview.tsx';

export const EMPTY_POST = { platform: 'Instagram', also: [] as string[], format: 'post', idea: '', caption: '', hashtags: '', imageId: null as string | null, videoId: null as string | null, date: '', time: '10:00', language: '' };
export type PostDraft = typeof EMPTY_POST;

const FORMATS: Array<[string, string]> = [['post', 'Post'], ['carousel', 'Text for several pictures'], ['short_video', 'Video script'], ['ad_copy', 'Ad'], ['thread', 'Thread'], ['story', 'Story']];

interface PostComposerProps {
  links: Links;
  workspaceId: string;
  brand: PreviewBrand;
  /** What the customer chose in the Brand Kit. */
  language: string;
  /** Kept by the page around it, so changing the page does not lose the text. */
  draft: PostDraft;
  setDraft: React.Dispatch<React.SetStateAction<PostDraft>>;
  /** Words this brand does not use. */
  avoid: readonly string[];
  mayDesign: boolean;
  creditsLeft: number;
  postsLeft: number;
  planBusy: boolean;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => Promise<void>;
  onGeneratePlan: () => void;
  onOpenCalendar: () => void;
}

/** Write a post, or let AI write it, and see it as it will look. Nothing is kept before "Save". */
export function PostComposer({ workspaceId, links, brand, language, draft, setDraft, avoid, mayDesign, creditsLeft, postsLeft, planBusy, apiCall, notify, onRefresh, onGeneratePlan, onOpenCalendar }: PostComposerProps) {
  const [busy, setBusy] = useState<'write' | 'save' | null>(null);
  const [before, setBefore] = useState<Pick<PostDraft, 'caption' | 'hashtags'> | null>(null);
  const [source, setSource] = useState<'ai' | 'template' | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const set = (patch: Partial<PostDraft>) => {
    setSaved(null);
    setDraft((d) => ({ ...d, ...patch }));
  };

  const text = buildPostText(draft);
  const length = postLength(draft.platform, text);
  const { max } = rulesOf(draft.platform);
  // The one in the preview first, then the others.
  const chosen = [draft.platform, ...draft.also];
  const checks = text ? [...new Map(chosen.flatMap((n) => checkPost(n, draft)).map((c) => [c.text, c])).values()] : [];
  const press = (n: string) => {
    if (n === draft.platform) {
      if (draft.also.length > 0) set({ platform: draft.also[0], also: draft.also.slice(1) });
    } else if (draft.also.includes(n)) set({ also: draft.also.filter((x) => x !== n) });
    else set({ also: [...draft.also, n] });
  };
  const avoided = findAvoided(text, avoid);
  const tips = canCheckWriting(draft.caption) ? scoreConversionCopy(draft.caption, draft.platform).tips.slice(0, 2) : [];
  const tooLong = checks.some((c) => c.level === 'problem');

  // One text has to fit everywhere, so it is written for the network with the least room.
  const tightest = [...chosen].sort((a, b) => rulesOf(a).max - rulesOf(b).max)[0];

  const write = async () => {
    setBusy('write');
    try {
      const r = await apiCall('/api/customer/posts/write', { method: 'POST', body: JSON.stringify({ workspaceId, platform: tightest, format: draft.format, topic: draft.idea.trim(), language: draft.language || language }) });
      setBefore(draft.caption.trim() ? { caption: draft.caption, hashtags: draft.hashtags } : null);
      set({ caption: r.caption, hashtags: r.hashtags });
      setSource(r.source);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not write the post.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('save');
    try {
      await apiCall('/api/customer/posts/quick-create', {
        method: 'POST',
        body: JSON.stringify({ workspaceId, platforms: chosen, format: draft.format, caption: draft.caption.trim(), hashtags: draft.hashtags.trim(), imageId: draft.imageId, videoId: draft.videoId, scheduledFor: joinSchedule(draft.date, draft.time) || undefined, useAi: false }),
      });
      setDraft({ ...EMPTY_POST, platform: draft.platform, also: draft.also, time: draft.time, language: draft.language });
      setBefore(null);
      setSource(null);
      setSaved(chosen.length > 1 ? `${chosen.length} posts are saved, one for each network.` : `Your ${draft.platform} post is saved.`);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save the post.', 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <form onSubmit={(e) => void save(e)} className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 space-y-5">
        <section aria-label="Your idea" className={`${cardCls} space-y-4`}>
          <div>
          <p className={`mb-2 ${mutedCls}`}>Where should it appear? You can choose several.</p>
          <div role="group" aria-label="Networks" className="flex flex-wrap gap-2">
            {NETWORKS.map((n) => (
              <button key={n} type="button" aria-pressed={chosen.includes(n)} onClick={() => press(n)} className={`min-h-10 cursor-pointer rounded-xl px-3.5 text-[13px] font-semibold ${chosen.includes(n) ? 'seg-on ring-2 ring-orange-600' : 'day-empty'}`}>{chosen.includes(n) && <Check aria-hidden="true" className="me-1 inline h-3.5 w-3.5" />}{n}</button>
            ))}
          </div>
          </div>
          <label className="block text-sm font-semibold">
            What is it about?
            <textarea rows={2} dir="auto" maxLength={500} value={draft.idea} onChange={(e) => set({ idea: e.target.value })} placeholder="For example: 20% off all roses this weekend" className={`${inputCls} mt-1.5 font-normal`} />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <select aria-label="Kind of post" value={draft.format} onChange={(e) => set({ format: e.target.value })} className="field min-h-10 px-3 text-[13px]">
              {FORMATS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <select aria-label="Language" value={draft.language || language} onChange={(e) => set({ language: e.target.value })} className="field min-h-10 max-w-52 px-3 text-[13px]">
              {CONTENT_LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
            <button type="button" disabled={busy !== null || !draft.idea.trim()} onClick={() => void write()} className={`${text ? secondaryBtnCls : primaryBtnCls} min-h-10`}>
              <Sparkles className="h-4 w-4" /> {busy === 'write' ? 'Writing…' : draft.caption.trim() ? 'Write it again' : 'Write it for me'}
            </button>
            <span className={mutedCls}>{creditsLeft >= 4 ? `Uses 4 of your ${creditsLeft.toLocaleString('en-US')} AI credits` : 'No AI credits left: you get a simple template'}</span>
          </div>
        </section>

        <section aria-label="Your post" className={`${cardCls} space-y-4`}>
          <div>
            <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
              <label htmlFor="post-text" className="text-sm font-semibold">Text</label>
              <span className={`text-xs tabular-nums ${tooLong ? 'font-bold text-rose-700 dark:text-rose-300' : 'text-slate-600 dark:text-slate-400'}`}>{length.toLocaleString('en-US')}{max <= 5000 && ` of ${max.toLocaleString('en-US')}`} characters</span>
            </div>
            <textarea id="post-text" dir="auto" rows={8} maxLength={2500} value={draft.caption} onChange={(e) => set({ caption: e.target.value })} placeholder="Write here yourself, or let AI write it above and change what you like." className={inputCls} />
            {source && draft.caption && (
              <div className={`mt-1.5 flex flex-wrap items-center gap-3 ${mutedCls}`}>
                <span>{source === 'ai' ? 'Written by AI. Check that every fact is true.' : 'From a template, without AI. Make it your own.'}</span>
                {before && <button type="button" onClick={() => { set(before); setBefore(null); setSource(null); }} className="inline-flex cursor-pointer items-center gap-1 font-semibold underline"><Undo2 className="h-3.5 w-3.5" /> Bring back my text</button>}
              </div>
            )}
          </div>
          <label className="block text-sm font-semibold">
            Hashtags
            <input dir="auto" maxLength={400} value={draft.hashtags} onChange={(e) => set({ hashtags: e.target.value })} placeholder="#roses #garden" className={`${inputCls} mt-1.5 font-normal`} />
          </label>
          <PicturePicker mayUpload={mayDesign} workspaceId={workspaceId} label="Picture" value={draft.imageId} apiCall={apiCall} onChange={(p) => set({ imageId: p?.id ?? null, ...(p && { videoId: null }) })} />
          <VideoPicker workspaceId={workspaceId} value={draft.videoId} apiCall={apiCall} onChange={(videoId) => set({ videoId, ...(videoId && { imageId: null }) })} />
          {(checks.length > 0 || tips.length > 0 || avoided.length > 0) && (
            <ul aria-label="Good to know" className="space-y-2 text-sm">
              {avoided.length > 0 && <li className="flex gap-2 font-semibold text-rose-700 dark:text-rose-300"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Your Brand Kit says to avoid: {avoided.join(', ')}</li>}
              {checks.map((c) => <li key={c.text} className={`flex gap-2 ${c.level === 'problem' ? 'font-semibold text-rose-700 dark:text-rose-300' : ''}`}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {c.text}</li>)}
              {tips.map((t) => <li key={t} className="flex gap-2"><Lightbulb className="mt-0.5 h-4 w-4 shrink-0" /> {t}</li>)}
            </ul>
          )}
        </section>
      </div>

      <div className="space-y-5 lg:sticky lg:top-5">
        {chosen.length > 1 && (
          <div role="group" aria-label="Show the preview for" className="flex flex-wrap justify-center gap-1.5">
            {NETWORKS.filter((n) => chosen.includes(n)).map((n) => (
              <button key={n} type="button" aria-pressed={n === draft.platform} onClick={() => n !== draft.platform && setDraft((d) => ({ ...d, platform: n, also: [d.platform, ...d.also.filter((x) => x !== n)] }))} className={`min-h-9 cursor-pointer rounded-lg px-2.5 text-xs font-semibold ${n === draft.platform ? 'seg-on' : 'day-empty'}`}>{n}</button>
            ))}
          </div>
        )}
        <PostPreview auto={goesOutAlone(links, draft.platform)} platform={draft.platform} brand={brand} caption={draft.caption} hashtags={draft.hashtags} imageId={draft.imageId} videoId={draft.videoId} workspaceId={workspaceId} />
        <section aria-label="Save" className={`${cardCls} space-y-3`}>
          {saved && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
              {saved}
              <button type="button" onClick={onOpenCalendar} className={secondaryBtnCls}><CalendarDays className="h-3.5 w-3.5" /> See it in the calendar</button>
            </div>
          )}
          <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-3">
            <label className="block text-sm font-semibold">
              Day (or later)
              <input type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} className={`${inputCls} mt-1.5 font-normal`} />
            </label>
            <label className="block text-sm font-semibold">
              Time
              <input type="time" required={draft.date !== ''} disabled={!draft.date} value={draft.time} onChange={(e) => set({ time: e.target.value })} className={`${inputCls} mt-1.5 font-normal disabled:opacity-50`} />
            </label>
          </div>
          <button type="submit" disabled={busy !== null || !draft.caption.trim() || tooLong || postsLeft < chosen.length} className={`${primaryBtnCls} min-h-11 w-full`}>{busy === 'save' ? 'Saving…' : chosen.length > 1 ? `Save ${chosen.length} drafts` : 'Save as draft'}</button>
          <p className={mutedCls}>{postsLeft <= 0 ? 'You used all posts of your plan for this month.' : postsLeft < chosen.length ? `You have ${postsLeft} posts left this month.` : 'Nothing goes out before you approve it in the calendar.'}</p>
          <button type="button" disabled={planBusy || busy !== null} onClick={onGeneratePlan} className={`${secondaryBtnCls} min-h-10 w-full`}>{planBusy ? 'Writing…' : 'Or draft posts for 7 days'}</button>
        </section>
      </div>
    </form>
  );
}
