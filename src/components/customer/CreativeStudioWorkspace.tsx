import React, { useState } from 'react';
import { Copy, Film, Image as ImageIcon, PencilRuler, Sparkles } from 'lucide-react';
import { roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import type { Section } from '../../utils/businessIntelligence.ts';
import type { VideoStoryboardScene } from '../../utils/creativeStudioEngine.ts';
import { FIRST_HEADLINE } from '../../utils/pictures.ts';
import { AiMediaMaker } from './AiMediaMaker.tsx';
import { GraphicMaker, type GraphicDraft } from './GraphicMaker.tsx';
import { cardCls, inputCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { useLibrary, type ApiCall, type Picture } from './pictureFiles.ts';
import { PictureLibrary } from './PictureLibrary.tsx';
import { SuggestionList } from './SuggestionList.tsx';

interface CreativeStudioWorkspaceProps {
  workspaceId: string;
  role: CustomerRole;
  liveRefreshTick: number;
  brandName: string;
  look: { logoId: string | null; primaryColor: string; secondaryColor: string };
  apiCall: ApiCall;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => Promise<void>;
  onCopy: (text: string) => Promise<void>;
  onOpenSection: (section: Section) => void;
}

const MODES = [
  { id: 'library', label: 'Pictures', icon: ImageIcon },
  { id: 'ai', label: 'Make with AI', icon: Sparkles },
  { id: 'graphic', label: 'Make a graphic', icon: PencilRuler },
  { id: 'storyboard', label: 'Video script', icon: Film },
] as const;

export function CreativeStudioWorkspace({ workspaceId, role, liveRefreshTick, brandName, look, apiCall, notify, onRefresh, onCopy, onOpenSection }: CreativeStudioWorkspaceProps) {
  const [mode, setMode] = useState<(typeof MODES)[number]['id']>('library');
  const [busy, setBusy] = useState(false);
  const library = useLibrary(workspaceId, apiCall, liveRefreshTick);
  const mayWork = roleCan(role, 'content');
  // Kept here, so switching to the pictures and back does not lose the work.
  const [draft, setDraft] = useState<GraphicDraft>(() => ({
    look: { size: 'square', color: look.primaryColor, background: look.secondaryColor, showLogo: Boolean(look.logoId) },
    slides: [{ text: { badge: '', headline: FIRST_HEADLINE, body: '', footer: brandName.slice(0, 40) }, photoId: null }],
  }));
  const openDesign = ({ design }: Picture) => {
    if (!design) return;
    const { text, photoId, ...rest } = design;
    setDraft({ look: rest, slides: [{ text, photoId }] });
    setMode('graphic');
  };

  const addTextTo = (photoId: string) => {
    setDraft((d) => ({ ...d, slides: [{ text: { badge: '', headline: FIRST_HEADLINE, body: '', footer: brandName.slice(0, 40) }, photoId }] }));
    setMode('graphic');
  };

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

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Brand &amp; Creative Studio</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Keep your pictures in one place, make graphics in your colors, and use them in posts and landing pages.</p>
        </div>
        <div className="flex flex-wrap lg:flex-nowrap shrink-0 items-center gap-1 p-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 self-start lg:self-auto">
          {MODES.filter((m) => mayWork || m.id === 'library').map((m) => (
            <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setMode(m.id)} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${mode === m.id ? 'seg-on' : 'text-slate-600 dark:text-slate-400'}`}>
              <m.icon className="h-3.5 w-3.5" /> {m.label}
            </button>
          ))}
        </div>
      </div>

      {mode === 'library' && (
        <>
          <PictureLibrary workspaceId={workspaceId} data={library.data} error={library.error} mayWork={mayWork} apiCall={apiCall} notify={notify} reload={library.load} onOpenDesign={openDesign} />
          <SuggestionList workspaceId={workspaceId} suggestions={library.data?.suggestions ?? []} canDecide={roleCan(role, 'results')} apiCall={apiCall} notify={notify} onChanged={library.load} onOpenSection={onOpenSection} />
        </>
      )}
      {mode === 'ai' && <AiMediaMaker workspaceId={workspaceId} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} onUseInGraphic={addTextTo} />}
      {mode === 'graphic' && <GraphicMaker workspaceId={workspaceId} brandName={brandName} logoId={look.logoId} draft={draft} setDraft={setDraft} apiCall={apiCall} notify={notify} onRefresh={library.load} />}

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
    </div>
  );
}
