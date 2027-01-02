import React, { useState } from 'react';
import { AlertTriangle, CalendarDays, Lightbulb, Sparkles, Undo2 } from 'lucide-react';
import { scoreConversionCopy } from '../../utils/marketingGrowthKit.ts';
import { buildPostText, checkPost, NETWORKS, postLength, rulesOf } from '../../utils/postPreview.ts';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { PicturePicker } from './PicturePicker.tsx';
import { VideoPicker } from './VideoPicker.tsx';
import { PostPreview, type PreviewBrand } from './PostPreview.tsx';

export const EMPTY_POST = { platform: 'Instagram', format: 'post', idea: '', caption: '', hashtags: '', imageId: null as string | null, videoId: null as string | null, date: '' };
export type PostDraft = typeof EMPTY_POST;

const FORMATS: Array<[string, string]> = [['post', 'Post'], ['carousel', 'Text for several pictures'], ['short_video', 'Video script'], ['ad_copy', 'Ad'], ['thread', 'Thread'], ['story', 'Story']];

interface PostComposerProps {
  workspaceId: string;
  brand: PreviewBrand;
  /** Kept by the page around it, so changing the page does not lose the text. */
  draft: PostDraft;
  setDraft: React.Dispatch<React.SetStateAction<PostDraft>>;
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
export function PostComposer({ workspaceId, brand, draft, setDraft, creditsLeft, postsLeft, planBusy, apiCall, notify, onRefresh, onGeneratePlan, onOpenCalendar }: PostComposerProps) {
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
  const checks = text ? checkPost(draft.platform, draft) : [];
  const tips = draft.caption.trim() ? scoreConversionCopy(draft.caption, draft.platform).tips.slice(0, 2) : [];
  const tooLong = checks.some((c) => c.level === 'problem');

  const write = async () => {
    setBusy('write');
    try {
      const r = await apiCall('/api/customer/posts/write', { method: 'POST', body: JSON.stringify({ workspaceId, platform: draft.platform, format: draft.format, topic: draft.idea.trim() }) });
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
        body: JSON.stringify({ workspaceId, platform: draft.platform, format: draft.format, caption: draft.caption.trim(), hashtags: draft.hashtags.trim(), imageId: draft.imageId, videoId: draft.videoId, scheduledFor: draft.date || undefined, useAi: false }),
      });
      setDraft({ ...EMPTY_POST, platform: draft.platform });
      setBefore(null);
      setSource(null);
      setSaved(draft.platform);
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
          <div role="group" aria-label="Network" className="flex flex-wrap gap-2">
            {NETWORKS.map((n) => (
              <button key={n} type="button" aria-pressed={draft.platform === n} onClick={() => set({ platform: n })} className={`min-h-10 cursor-pointer rounded-xl px-3.5 text-[13px] font-semibold ${draft.platform === n ? 'seg-on ring-2 ring-orange-600' : 'day-empty'}`}>{n}</button>
            ))}
          </div>
          <label className="block text-sm font-semibold">
            What is it about?
            <textarea rows={2} maxLength={500} value={draft.idea} onChange={(e) => set({ idea: e.target.value })} placeholder="For example: 20% off all roses this weekend" className={`${inputCls} mt-1.5 font-normal`} />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <select aria-label="Kind of post" value={draft.format} onChange={(e) => set({ format: e.target.value })} className="field min-h-10 px-3 text-[13px]">
              {FORMATS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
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
            <textarea id="post-text" rows={8} maxLength={2500} value={draft.caption} onChange={(e) => set({ caption: e.target.value })} placeholder="Write here yourself, or let AI write it above and change what you like." className={inputCls} />
            {source && draft.caption && (
              <div className={`mt-1.5 flex flex-wrap items-center gap-3 ${mutedCls}`}>
                <span>{source === 'ai' ? 'Written by AI. Check that every fact is true.' : 'From a template, without AI. Make it your own.'}</span>
                {before && <button type="button" onClick={() => { set(before); setBefore(null); setSource(null); }} className="inline-flex cursor-pointer items-center gap-1 font-semibold underline"><Undo2 className="h-3.5 w-3.5" /> Bring back my text</button>}
              </div>
            )}
          </div>
          <label className="block text-sm font-semibold">
            Hashtags
            <input maxLength={400} value={draft.hashtags} onChange={(e) => set({ hashtags: e.target.value })} placeholder="#roses #garden" className={`${inputCls} mt-1.5 font-normal`} />
          </label>
          <PicturePicker workspaceId={workspaceId} label="Picture" value={draft.imageId} apiCall={apiCall} onChange={(p) => set({ imageId: p?.id ?? null, ...(p && { videoId: null }) })} />
          <VideoPicker workspaceId={workspaceId} value={draft.videoId} apiCall={apiCall} onChange={(videoId) => set({ videoId, ...(videoId && { imageId: null }) })} />
          {(checks.length > 0 || tips.length > 0) && (
            <ul aria-label="Good to know" className="space-y-2 text-sm">
              {checks.map((c) => <li key={c.text} className={`flex gap-2 ${c.level === 'problem' ? 'font-semibold text-rose-700 dark:text-rose-300' : ''}`}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {c.text}</li>)}
              {tips.map((t) => <li key={t} className="flex gap-2"><Lightbulb className="mt-0.5 h-4 w-4 shrink-0" /> {t}</li>)}
            </ul>
          )}
        </section>
      </div>

      <div className="space-y-5 lg:sticky lg:top-5">
        <PostPreview platform={draft.platform} brand={brand} caption={draft.caption} hashtags={draft.hashtags} imageId={draft.imageId} videoId={draft.videoId} workspaceId={workspaceId} />
        <section aria-label="Save" className={`${cardCls} space-y-3`}>
          {saved && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
              Your {saved} post is saved.
              <button type="button" onClick={onOpenCalendar} className={secondaryBtnCls}><CalendarDays className="h-3.5 w-3.5" /> See it in the calendar</button>
            </div>
          )}
          <label className="block text-sm font-semibold">
            Day (you can choose later)
            <input type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} className={`${inputCls} mt-1.5 font-normal`} />
          </label>
          <button type="submit" disabled={busy !== null || !draft.caption.trim() || tooLong || postsLeft <= 0} className={`${primaryBtnCls} min-h-11 w-full`}>{busy === 'save' ? 'Saving…' : 'Save as draft'}</button>
          <p className={mutedCls}>{postsLeft <= 0 ? 'You used all posts of your plan for this month.' : 'Nothing goes out before you approve it in the calendar.'}</p>
          <button type="button" disabled={planBusy || busy !== null} onClick={onGeneratePlan} className={`${secondaryBtnCls} min-h-10 w-full`}>{planBusy ? 'Writing…' : 'Or draft posts for 7 days'}</button>
        </section>
      </div>
    </form>
  );
}
