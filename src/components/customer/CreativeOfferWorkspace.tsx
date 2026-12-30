import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Download,
  Film,
  Layers,
  Radar,
  RefreshCw,
  Save,
} from 'lucide-react';
import {
  buildDefaultCarouselSlides,
  type CarouselSlide,
  type CompetitorAnalysisResult,
  type VideoStoryboardScene,
} from '../../utils/creativeStudioEngine.ts';

interface CreativeOfferWorkspaceProps {
  workspaceId: string;
  brandName: string;
  brandColor: string;
  primaryOffer: string;
  targetAudience: string;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => Promise<void>;
  onCopy: (text: string) => Promise<void>;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number,
): number {
  const words = text.split(/\s+/);
  let line = '';
  let lines = 0;
  let curY = y;

  for (let i = 0; i < words.length; i += 1) {
    const testLine = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(testLine).width > maxWidth && line) {
      ctx.fillText(line, x, curY);
      line = words[i];
      curY += lineHeight;
      lines += 1;
      if (lines >= maxLines - 1) break;
    } else {
      line = testLine;
    }
  }
  if (line && lines < maxLines) {
    ctx.fillText(line, x, curY);
    curY += lineHeight;
  }
  return curY;
}

function drawSlideToCanvas(canvas: HTMLCanvasElement, slide: CarouselSlide, accent: string, brandName: string) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const size = 1080;
  canvas.width = size;
  canvas.height = size;

  const safeAccent = /^#[0-9a-fA-F]{6}$/.test(accent) ? accent : '#f97316';

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#070b15');
  grad.addColorStop(1, '#111a2e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Accent bar top + subtle geometric glow
  ctx.fillStyle = safeAccent;
  ctx.fillRect(0, 0, size, 14);
  ctx.fillStyle = `${safeAccent}22`;
  ctx.beginPath();
  ctx.arc(920, 180, 220, 0, Math.PI * 2);
  ctx.fill();

  // Brand name top left
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 32px Inter, system-ui, sans-serif';
  ctx.fillText(brandName.toUpperCase().slice(0, 28), 88, 118);

  // Badge pill
  ctx.fillStyle = safeAccent;
  const badgeText = slide.badge.toUpperCase().slice(0, 28);
  ctx.font = '700 26px Inter, system-ui, sans-serif';
  const badgeW = Math.min(820, ctx.measureText(badgeText).width + 48);
  ctx.fillRect(88, 210, badgeW, 56);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(badgeText, 112, 248);

  // Headline
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 72px Inter, system-ui, sans-serif';
  const afterHead = wrapCanvasText(ctx, slide.headline, 88, 370, 900, 88, 4);

  // Body
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '400 40px Inter, system-ui, sans-serif';
  wrapCanvasText(ctx, slide.body, 88, Math.max(afterHead + 44, 650), 900, 56, 4);

  // Footer separator + label
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(88, 940);
  ctx.lineTo(992, 940);
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 28px Inter, system-ui, sans-serif';
  ctx.fillText(slide.footer.slice(0, 40), 88, 1002);

  ctx.fillStyle = safeAccent;
  ctx.font = '700 28px Inter, system-ui, sans-serif';
  const num = `0${slide.index}`;
  ctx.fillText(num, 946, 1002);
}

export function CreativeOfferWorkspace({
  workspaceId,
  brandName,
  brandColor,
  primaryOffer,
  targetAudience,
  apiCall,
  notify,
  onRefresh,
  onCopy,
}: CreativeOfferWorkspaceProps) {
  const [mode, setMode] = useState<'carousel' | 'storyboard' | 'competitor'>('carousel');
  const [busy, setBusy] = useState(false);

  // Carousel Builder state
  const [carouselTopic, setCarouselTopic] = useState('3 mistakes slowing your social lead growth');
  const [accentHex, setAccentHex] = useState(/^#[0-9a-fA-F]{6}$/.test(brandColor) ? brandColor : '#f97316');
  const [slides, setSlides] = useState<CarouselSlide[]>(() =>
    buildDefaultCarouselSlides({
      topic: '3 mistakes slowing your social lead growth',
      businessName: brandName,
      primaryOffer,
      audience: targetAudience,
    }),
  );
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Storyboard state
  const [sbTopic, setSbTopic] = useState('');
  const [sbDuration, setSbDuration] = useState(30);
  const [storyboard, setStoryboard] = useState<{
    hook: string;
    caption: string;
    totalDurationSec: number;
    scenes: VideoStoryboardScene[];
    source: string;
  } | null>(null);

  // Competitor Analyzer state
  const [compUrl, setCompUrl] = useState('');
  const [compResult, setCompResult] = useState<CompetitorAnalysisResult | null>(null);

  const activeSlide = slides[activeSlideIdx] ?? slides[0];

  useEffect(() => {
    if (mode !== 'carousel' || !canvasRef.current || !activeSlide) return;
    drawSlideToCanvas(canvasRef.current, activeSlide, accentHex, brandName || 'Your Brand');
  }, [activeSlide, accentHex, brandName, mode]);

  const rebuildCarousel = () => {
    setSlides(
      buildDefaultCarouselSlides({
        topic: carouselTopic,
        businessName: brandName,
        primaryOffer,
        audience: targetAudience,
      }),
    );
    setActiveSlideIdx(0);
    notify('Generated 5 branded carousel slides.', 'success');
  };

  const updateSlideField = (field: keyof Pick<CarouselSlide, 'badge' | 'headline' | 'body' | 'footer'>, value: string) => {
    setSlides((prev) => prev.map((s, idx) => (idx === activeSlideIdx ? { ...s, [field]: value } : s)));
  };

  const handleDownloadSlidePng = () => {
    if (!canvasRef.current || !activeSlide) return;
    drawSlideToCanvas(canvasRef.current, activeSlide, accentHex, brandName || 'Your Brand');
    const url = canvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(brandName || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-slide-${activeSlide.index}.png`;
    a.click();
    notify(`Downloaded slide ${activeSlide.index} (1080×1080 PNG).`, 'success');
  };

  const handleSaveCarouselDraft = async () => {
    setBusy(true);
    try {
      const caption = slides.map((s) => `Slide ${s.index}: ${s.headline}\n${s.body}`).join('\n\n');
      await apiCall('/api/customer/posts/quick-create', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId,
          platform: 'Instagram',
          format: 'carousel',
          caption,
          useAi: false,
        }),
      });
      notify('Carousel outline saved to Content Calendar.', 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save carousel draft.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateStoryboard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sbTopic.trim()) return;
    setBusy(true);
    try {
      const res = await apiCall('/api/customer/studio/storyboard', {
        method: 'POST',
        body: JSON.stringify({ workspaceId, topic: sbTopic.trim(), durationSec: sbDuration }),
      });
      setStoryboard(res);
      notify(
        res.source === 'ai'
          ? 'Reel storyboard generated via live AI.'
          : 'Storyboard built from template (0 AI credits charged).',
        'success',
      );
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Storyboard failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAnalyzeCompetitor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!compUrl.trim()) return;
    setBusy(true);
    try {
      const res = (await apiCall('/api/customer/competitors/analyze', {
        method: 'POST',
        body: JSON.stringify({ workspaceId, url: compUrl.trim() }),
      })) as CompetitorAnalysisResult;
      setCompResult(res);
      notify(
        res.source === 'ai'
          ? 'Competitor page analyzed via live AI.'
          : res.note || 'Generated counter-angle template (0 AI credits charged).',
        'success',
      );
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Competitor analysis failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const cardCls = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-5';
  const inputCls =
    'w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-orange-500';
  const primaryBtnCls =
    'inline-flex items-center justify-center gap-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer';
  const secondaryBtnCls =
    'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer disabled:opacity-50';

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Creative &amp; Offer Lab</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Export 1080×1080 PNG carousel slides locally, script short-form Reels, and reverse-engineer public competitor pages.
          </p>
        </div>
        <div className="inline-flex items-center gap-1 p-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
          <button
            type="button"
            onClick={() => setMode('carousel')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
              mode === 'carousel' ? 'bg-orange-500 text-white' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Carousel PNG
          </button>
          <button
            type="button"
            onClick={() => setMode('storyboard')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
              mode === 'storyboard' ? 'bg-orange-500 text-white' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Film className="h-3.5 w-3.5" />
            Reel Storyboard
          </button>
          <button
            type="button"
            onClick={() => setMode('competitor')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
              mode === 'competitor' ? 'bg-orange-500 text-white' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Radar className="h-3.5 w-3.5" />
            Offer Analyzer
          </button>
        </div>
      </div>

      {/* MODE 1: Brand Carousel PNG Exporter */}
      {mode === 'carousel' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className={`${cardCls} lg:col-span-6 space-y-4`}>
            <div className="flex gap-2">
              <input
                value={carouselTopic}
                onChange={(e) => setCarouselTopic(e.target.value)}
                placeholder="Carousel headline topic"
                className={inputCls}
              />
              <button type="button" onClick={rebuildCarousel} className={secondaryBtnCls}>
                <RefreshCw className="h-3.5 w-3.5" />
                Reset
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {slides.map((s, idx) => (
                <button
                  key={s.index}
                  type="button"
                  onClick={() => setActiveSlideIdx(idx)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    idx === activeSlideIdx
                      ? 'bg-orange-500 text-white'
                      : 'border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Slide {s.index}
                </button>
              ))}
              <label className="ml-auto inline-flex items-center gap-1.5 text-xs text-slate-500">
                Accent
                <input
                  type="color"
                  value={accentHex}
                  onChange={(e) => setAccentHex(e.target.value)}
                  className="h-7 w-9 rounded cursor-pointer border border-slate-300 dark:border-slate-700"
                />
              </label>
            </div>

            {activeSlide && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Badge</label>
                  <input value={activeSlide.badge} onChange={(e) => updateSlideField('badge', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Headline</label>
                  <input value={activeSlide.headline} onChange={(e) => updateSlideField('headline', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Body copy</label>
                  <textarea rows={3} value={activeSlide.body} onChange={(e) => updateSlideField('body', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Footer</label>
                  <input value={activeSlide.footer} onChange={(e) => updateSlideField('footer', e.target.value)} className={inputCls} />
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-2">
              <button type="button" onClick={handleDownloadSlidePng} className={primaryBtnCls}>
                <Download className="h-3.5 w-3.5" />
                Download Slide PNG (1080×1080)
              </button>
              <button type="button" disabled={busy} onClick={() => void handleSaveCarouselDraft()} className={secondaryBtnCls}>
                <Save className="h-3.5 w-3.5" />
                Save Outline to Calendar
              </button>
            </div>
          </div>

          <div className={`${cardCls} lg:col-span-6 flex flex-col items-center gap-3`}>
            <div className="w-full flex items-center justify-between text-xs text-slate-500">
              <span>Live Canvas Preview (rendered locally in your browser)</span>
              <span className="font-mono">1080 × 1080 px</span>
            </div>
            <canvas
              ref={canvasRef}
              className="w-full max-w-[420px] aspect-square rounded-xl border border-slate-200 dark:border-slate-700 shadow-lg"
            />
          </div>
        </div>
      )}

      {/* MODE 2: Reel / Short-Video Storyboard */}
      {mode === 'storyboard' && (
        <div className="space-y-4">
          <form onSubmit={handleGenerateStoryboard} className={`${cardCls} space-y-4`}>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-3">
                <label className="block text-xs text-slate-500 mb-1">Video topic or offer</label>
                <input
                  required
                  value={sbTopic}
                  onChange={(e) => setSbTopic(e.target.value)}
                  placeholder="e.g. Why most clinics lose repeat patients after visit #1"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Length (sec)</label>
                <select value={sbDuration} onChange={(e) => setSbDuration(Number(e.target.value))} className={inputCls}>
                  <option value={15}>15 seconds</option>
                  <option value={30}>30 seconds</option>
                  <option value={45}>45 seconds</option>
                  <option value={60}>60 seconds</option>
                </select>
              </div>
            </div>
            <button type="submit" disabled={busy} className={primaryBtnCls}>
              <Film className="h-3.5 w-3.5" />
              {busy ? 'Writing storyboard…' : 'Generate Reel Storyboard'}
            </button>
          </form>

          {storyboard && (
            <div className={`${cardCls} space-y-4`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold">
                    {storyboard.totalDurationSec}s Shot List{' '}
                    <span className="text-xs font-mono font-normal text-slate-500">
                      ({storyboard.source === 'ai' ? 'live AI' : 'template · 0 credits'})
                    </span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">Hook: {storyboard.hook}</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void onCopy(
                      `${storyboard.hook}\n\n${storyboard.scenes
                        .map((s) => `[Scene ${s.scene} · ${s.durationSec}s] Visual: ${s.visual}\nVO: ${s.voiceover}\nText: ${s.onScreenText}`)
                        .join('\n\n')}\n\nCaption: ${storyboard.caption}`,
                    )
                  }
                  className={secondaryBtnCls}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Script
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {storyboard.scenes.map((sc) => (
                  <div key={sc.scene} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 text-xs space-y-1.5">
                    <div className="flex justify-between font-semibold text-orange-500">
                      <span>Scene {sc.scene}</span>
                      <span className="font-mono">{sc.durationSec}s</span>
                    </div>
                    <div><strong>Visual:</strong> <span className="text-slate-600 dark:text-slate-300">{sc.visual}</span></div>
                    <div><strong>Voiceover:</strong> <span className="text-slate-700 dark:text-slate-200">{sc.voiceover}</span></div>
                    <div><strong>On-screen text:</strong> <span className="font-mono text-sky-600 dark:text-sky-400">{sc.onScreenText}</span></div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODE 3: Competitor Offer Analyzer */}
      {mode === 'competitor' && (
        <div className="space-y-4">
          <form onSubmit={handleAnalyzeCompetitor} className={`${cardCls} space-y-3`}>
            <label className="block text-xs text-slate-500">Public competitor landing page URL (SSRF-protected)</label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="url"
                required
                value={compUrl}
                onChange={(e) => setCompUrl(e.target.value)}
                placeholder="https://competitor.com"
                className={inputCls}
              />
              <button type="submit" disabled={busy} className={primaryBtnCls}>
                <Radar className="h-3.5 w-3.5" />
                {busy ? 'Analyzing…' : 'Analyze Offer'}
              </button>
            </div>
          </form>

          {compResult && (
            <div className="space-y-4">
              <div className={`${cardCls} space-y-2`}>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="font-semibold text-slate-900 dark:text-white">{compResult.pageTitle || compResult.url}</span>
                  <span className="font-mono">
                    {compResult.fetched ? 'page fetched' : 'URL only'} · {compResult.source === 'ai' ? 'live AI' : 'template · 0 credits'}
                  </span>
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-300">{compResult.detectedPositioning}</p>
                <p className="text-xs text-slate-500">{compResult.note}</p>
                <ul className="pt-2 space-y-1 text-xs text-slate-600 dark:text-slate-400 list-disc pl-5">
                  {compResult.weaknesses.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {compResult.counterAngles.map((a) => (
                  <div key={a.angle} className={`${cardCls} flex flex-col justify-between gap-3`}>
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-orange-500">{a.angle}</div>
                      <h3 className="font-display text-sm font-bold leading-snug">{a.hook}</h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400">{a.differentiator}</p>
                    </div>
                    <button type="button" onClick={() => void onCopy(`${a.hook}\n\n${a.differentiator}`)} className={secondaryBtnCls}>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Angle
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
