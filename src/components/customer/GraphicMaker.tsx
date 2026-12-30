import React, { useEffect, useRef, useState } from 'react';
import { Copy, Download, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import { DESIGN_SIZES, isUnfinished, SLIDE_LIMITS, type DesignSize, type PictureDesign, type SlideText } from '../../utils/pictures.ts';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { drawDesign, loadDesignImages, saveGraphic, type ApiCall } from './pictureFiles.ts';
import { PicturePicker } from './PicturePicker.tsx';

export interface GraphicDraft {
  /** Look shared by all slides. The photo belongs to each slide. */
  look: Omit<PictureDesign, 'text' | 'photoId'>;
  slides: Array<{ text: SlideText; photoId: string | null }>;
}
interface GraphicMakerProps {
  workspaceId: string;
  brandName: string;
  logoId: string | null;
  draft: GraphicDraft;
  setDraft: (draft: GraphicDraft) => void;
  apiCall: ApiCall;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => Promise<void>;
}

const MAX_SLIDES = 10;
const FIELDS: Array<[keyof SlideText, string]> = [['badge', 'Small label'], ['headline', 'Headline'], ['body', 'Text'], ['footer', 'Bottom line']];

/** Draws graphics in the browser, from the customer's words, photos, logo and colors. */
export function GraphicMaker({ workspaceId, brandName, logoId, draft, setDraft, apiCall, notify, onRefresh }: GraphicMakerProps) {
  const { look, slides } = draft;
  const [at, setAt] = useState(0);
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const slide = slides[at] ?? slides[0];
  const current = slides[at] ? at : 0;

  const render = async (canvas: HTMLCanvasElement, s: GraphicDraft['slides'][number], isCurrent = () => true) => {
    const images = await loadDesignImages(s.photoId, look.showLogo ? logoId : null);
    if (isCurrent()) drawDesign(canvas, { ...look, ...s }, brandName, images);
  };
  useEffect(() => {
    let active = true;
    if (canvasRef.current) void render(canvasRef.current, slide, () => active);
    return () => {
      active = false;
    };
  }, [look, slide, logoId, brandName]);

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    try {
      await fn();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy('');
    }
  };
  const setLook = (patch: Partial<GraphicDraft['look']>) => setDraft({ ...draft, look: { ...look, ...patch } });
  const setSlide = (patch: Partial<GraphicDraft['slides'][number]>) => setDraft({ ...draft, slides: slides.map((s, i) => (i === current ? { ...s, ...patch } : s)) });

  const write = (e: React.FormEvent) => {
    e.preventDefault();
    void run('write', async () => {
      const res = await apiCall('/api/customer/pictures/slides', { method: 'POST', body: JSON.stringify({ workspaceId, topic: topic.trim() }) });
      setDraft({ ...draft, slides: res.slides.map((text: SlideText) => ({ text, photoId: slide.photoId })) });
      setAt(0);
      notify(res.source === 'ai' ? 'AI wrote 5 slides. Check that every word is true.' : 'AI text is not available right now. We made 5 slides for you to fill in.', 'info');
    });
  };
  /** Draws each slide again, so what is saved is never an older version of the screen. */
  const eachSlide = async (list: GraphicDraft['slides'], fn: (canvas: HTMLCanvasElement, s: GraphicDraft['slides'][number], n: number) => Promise<unknown>) => {
    if (list.some((s) => isUnfinished(s.text))) throw new Error('Some slides still have example text. Write your own words first.');
    for (const s of list) {
      const canvas = document.createElement('canvas');
      await render(canvas, s);
      await fn(canvas, s, slides.indexOf(s) + 1);
    }
  };
  const save = (list: GraphicDraft['slides']) =>
    void run('save', async () => {
      const saved: string[] = [];
      await eachSlide(list, async (canvas, s, n) => {
        const base = s.text.headline || slides[0].text.headline || 'Graphic';
        const name = `${base.slice(0, 66)}${slides.length > 1 ? ` (${n} of ${slides.length})` : ''}`;
        const alt = [s.text.headline, s.text.body].filter(Boolean).join('. ').slice(0, 200);
        const { picture } = await saveGraphic(canvas, { name, alt, design: { ...look, ...s } }, workspaceId, apiCall);
        saved.push(picture.id);
      });
      await onRefresh();
      notify(saved.length === 1 ? 'Saved in your library.' : `${saved.length} graphics saved in your library.`, 'success');
    });
  const download = () =>
    void run('download', () =>
      eachSlide(slides, async (canvas, _s, n) => {
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = `${brandName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${n}.png`;
        a.click();
        await new Promise((r) => setTimeout(r, 250)); // browsers drop downloads that start together
      }),
    );

  return (
    <div className="space-y-5">
      <form onSubmit={write} aria-label="Write slides" className={`${cardCls} space-y-2`}>
        <div className="flex flex-wrap gap-2">
          <input aria-label="Topic" required maxLength={140} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="What is it about? e.g. How to prepare your garden for winter" className={`${inputCls} flex-1 min-w-[14rem]`} />
          <button type="submit" disabled={busy !== ''} className={secondaryBtnCls}><Sparkles className="h-3.5 w-3.5" /> {busy === 'write' ? 'Writing…' : 'Write 5 slides (3 AI credits)'}</button>
        </div>
        <p className={mutedCls}>This replaces the texts below. Or write your own.</p>
      </form>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <div className={`${cardCls} min-w-0 space-y-4`}>
          <div className="flex flex-wrap items-center gap-2">
            {slides.map((_, i) => (
              <button key={i} type="button" aria-pressed={i === current} onClick={() => setAt(i)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${i === current ? 'bg-orange-500 text-white' : 'border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'}`}>{slides.length > 1 ? `Slide ${i + 1}` : 'Graphic'}</button>
            ))}
            {slides.length < MAX_SLIDES && <button type="button" onClick={() => { setDraft({ ...draft, slides: [...slides, { ...slide, text: { ...slide.text } }] }); setAt(slides.length); }} className={secondaryBtnCls}>{slides.length > 1 ? <Copy className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />} Copy slide</button>}
            {slides.length > 1 && <button type="button" aria-label={`Remove slide ${current + 1}`} onClick={() => { setDraft({ ...draft, slides: slides.filter((_, i) => i !== current) }); setAt(Math.max(0, current - 1)); }} className="p-1.5 text-slate-400 hover:text-rose-500 cursor-pointer"><Trash2 className="h-4 w-4" /></button>}
          </div>
          {FIELDS.map(([key, label]) => (
            <label key={key} className={`block ${mutedCls}`}>
              {label}
              <textarea rows={key === 'body' ? 3 : key === 'headline' ? 2 : 1} maxLength={SLIDE_LIMITS[key]} value={slide.text[key]} onChange={(e) => setSlide({ text: { ...slide.text, [key]: e.target.value.replace(/\n/g, ' ') } })} className={`${inputCls} mt-1`} />
            </label>
          ))}
          <PicturePicker workspaceId={workspaceId} label="Photo behind the text" value={slide.photoId} apiCall={apiCall} onChange={(p) => setSlide({ photoId: p?.id ?? null })} />
          <div className="flex flex-wrap items-center gap-4 border-t border-slate-200 dark:border-slate-800 pt-4">
            <select aria-label="Size" value={look.size} onChange={(e) => setLook({ size: e.target.value as DesignSize })} className={`${inputCls} !w-auto`}>
              {Object.entries(DESIGN_SIZES).map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}
            </select>
            {([['Main color', 'color'], ['Background', 'background']] as const).map(([label, key]) => (
              <label key={key} className={`flex items-center gap-2 ${mutedCls}`}><input type="color" value={look[key]} onChange={(e) => setLook({ [key]: e.target.value })} className="h-8 w-10 rounded cursor-pointer border border-slate-300 dark:border-slate-700" />{label}</label>
            ))}
            {logoId ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={look.showLogo} onChange={(e) => setLook({ showLogo: e.target.checked })} /> Show my logo</label> : <span className={mutedCls}>Add your logo in the Brand Kit to show it here.</span>}
          </div>
        </div>
        <div className={`${cardCls} min-w-0 space-y-4`}>
          <canvas ref={canvasRef} role="img" aria-label="Preview of the graphic" className="mx-auto block max-w-full max-h-[560px] rounded-lg border border-slate-200 dark:border-slate-700" />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy !== ''} onClick={() => save([slide])} className={primaryBtnCls}><Save className="h-3.5 w-3.5" /> {busy === 'save' ? 'Saving…' : 'Save in library'}</button>
            {slides.length > 1 && <button type="button" disabled={busy !== ''} onClick={() => save(slides)} className={secondaryBtnCls}>Save all {slides.length}</button>}
            <button type="button" disabled={busy !== ''} onClick={download} className={secondaryBtnCls}><Download className="h-3.5 w-3.5" /> {slides.length > 1 ? `Download all ${slides.length}` : 'Download'}</button>
          </div>
          <p className={mutedCls}>Saved graphics can be added to posts and landing pages. A post can have one picture. For a series, download all and upload them to the network yourself.</p>
        </div>
      </div>
    </div>
  );
}
