import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Cpu,
  Download,
  Copy,
  HardDrive,
  MousePointerClick,
  Wand2,
  AudioLines,
  ServerCog,
  Sparkles,
  CheckCircle2,
  ShieldAlert,
} from 'lucide-react';
import {
  estimateOpenSourceHardware,
  generateSovereignComposeStack,
} from '../../utils/aiModelsCatalog.ts';
import { Panel, btnPrimaryCls, btnSecondaryCls, inputCls, type ModuleProps } from './shared.tsx';

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed reading image file.'));
    reader.readAsDataURL(file);
  });
}

export function Wave4FrontierTab({
  data,
  onRefresh,
  apiCall,
  notify,
}: Pick<ModuleProps, 'data' | 'onRefresh' | 'apiCall' | 'notify'>) {
  // 1. Autonomous Deep Research Agent
  const [researchTopic, setResearchTopic] = useState(
    'Q1 revenue trajectory, top client retention risks, and AI automation ROI priorities',
  );
  const [includeWeb, setIncludeWeb] = useState(false);
  const [researchBusy, setResearchBusy] = useState(false);
  const [researchOut, setResearchOut] = useState<{
    title: string;
    markdownReport: string;
    subQueries: string[];
    citations: Array<{ citationId: string; documentTitle: string; heading: string; score: number; excerpt: string }>;
    sqlSignals: Record<string, number>;
    webSources: Array<{ url: string; title?: string }>;
    coveragePct: number;
    modelUsed: string;
  } | null>(null);

  // 2. Browser Edge AI (WebGPU / Built-in Prompt API) + VRAM Calculator
  const [edgeProbe, setEdgeProbe] = useState<{
    probed: boolean;
    webGpuAvailable: boolean;
    adapterLabel: string;
    builtinAiState: string;
  }>({ probed: false, webGpuAvailable: false, adapterLabel: '', builtinAiState: 'Not checked yet' });
  const [edgePrompt, setEdgePrompt] = useState('Summarize the 3 biggest benefits of running local open-source AI inside an enterprise workspace.');
  const [edgeAnswer, setEdgeAnswer] = useState('');
  const [edgeRunning, setEdgeRunning] = useState(false);

  const [hwParamsB, setHwParamsB] = useState<number>(32);
  const [hwQuant, setHwQuant] = useState<'q4_k_m' | 'fp8' | 'fp16'>('q4_k_m');
  const [hwCtx, setHwCtx] = useState<number>(32768);
  const hwEstimate = useMemo(
    () => estimateOpenSourceHardware({ paramsBillion: hwParamsB, quantization: hwQuant, contextLength: hwCtx }),
    [hwParamsB, hwQuant, hwCtx],
  );

  // 3. Sovereign Open-Source Docker Compose Stack
  const [stackTier, setStackTier] = useState<'edge_8gb' | 'workstation_24gb' | 'enterprise_80gb'>('workstation_24gb');
  const stackOut = useMemo(() => generateSovereignComposeStack(stackTier), [stackTier]);

  // 4. Browser-Use / UI-TARS Workflow Planner
  const [cuGoal, setCuGoal] = useState('Open the billing portal, download overdue invoice statements, and verify total receivable amount.');
  const [cuUrl, setCuUrl] = useState('https://billing.example.com/invoices');
  const [cuBusy, setCuBusy] = useState(false);
  const [cuOut, setCuOut] = useState<{
    steps: Array<{ step: number; action: string; selectorHint: string; valueHint: string; safetyNote: string }>;
    playwrightScript: string;
    safetyWarnings: string[];
    modelUsed: string;
  } | null>(null);

  // 5. Image Edit / Upscale / Cutout & Expressive Dubbing
  const [editOp, setEditOp] = useState<'edit' | 'upscale' | 'remove_bg'>('edit');
  const [editInstr, setEditInstr] = useState('Place product cleanly on a subtle obsidian studio pedestal with warm rim lighting');
  const [editImgDataUrl, setEditImgDataUrl] = useState('');
  const [editImgMime, setEditImgMime] = useState('image/png');
  const [editBusy, setEditBusy] = useState(false);
  const [editOut, setEditOut] = useState<{
    mode: string;
    contentUrl: string;
    recipe: Record<string, unknown> | null;
    provider: string;
    model: string;
    notice: string;
  } | null>(null);

  const [dubText, setDubText] = useState('Welcome to MULTIVERSE ADVANCE. Q1 margins expanded 14% across automated enterprise pipelines.');
  const [dubEmotion, setDubEmotion] = useState<'executive' | 'enthusiastic' | 'calm' | 'urgent'>('executive');
  const [dubVoice, setDubVoice] = useState('Kore');
  const [dubNote, setDubNote] = useState('');
  const [dubBusy, setDubBusy] = useState(false);
  const [dubAudioUrl, setDubAudioUrl] = useState<string | null>(null);

  const probeBrowserEdgeCapabilities = async () => {
    let webGpuAvailable = false;
    let adapterLabel = 'Unavailable in current browser';
    let builtinAiState = 'Not exposed by browser';

    try {
      const navGpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<{ info?: { vendor?: string; architecture?: string; description?: string } } | null> } }).gpu;
      if (navGpu) {
        const adapter = await navGpu.requestAdapter();
        if (adapter) {
          webGpuAvailable = true;
          const info = adapter.info;
          adapterLabel = [info?.vendor, info?.architecture, info?.description].filter(Boolean).join(' · ') || 'WebGPU Hardware/Software Adapter Ready';
        }
      }
    } catch {
      adapterLabel = 'WebGPU probe blocked by browser policy';
    }

    try {
      const g = globalThis as unknown as {
        LanguageModel?: { availability?: () => Promise<string> };
        ai?: { languageModel?: { capabilities?: () => Promise<{ available?: string }> } };
      };
      if (g.LanguageModel?.availability) {
        builtinAiState = `Chrome LanguageModel API: ${await g.LanguageModel.availability()}`;
      } else if (g.ai?.languageModel?.capabilities) {
        const cap = await g.ai.languageModel.capabilities();
        builtinAiState = `window.ai.languageModel: ${cap.available || 'unknown'}`;
      }
    } catch {
      builtinAiState = 'Browser built-in AI API unavailable';
    }

    setEdgeProbe({ probed: true, webGpuAvailable, adapterLabel, builtinAiState });
    notify('Browser Edge & WebGPU capabilities inspected.', 'info');
  };

  const runOnDeviceEdgePrompt = async () => {
    setEdgeRunning(true);
    setEdgeAnswer('');
    try {
      const g = globalThis as unknown as {
        LanguageModel?: { create: () => Promise<{ prompt: (s: string) => Promise<string> }> };
        ai?: { languageModel?: { create: () => Promise<{ prompt: (s: string) => Promise<string> }> } };
      };
      if (g.LanguageModel?.create) {
        const session = await g.LanguageModel.create();
        const out = await session.prompt(edgePrompt);
        setEdgeAnswer(out);
        notify('Completed 100% on-device via Chrome LanguageModel.', 'success');
      } else if (g.ai?.languageModel?.create) {
        const session = await g.ai.languageModel.create();
        const out = await session.prompt(edgePrompt);
        setEdgeAnswer(out);
        notify('Completed 100% on-device via window.ai.languageModel.', 'success');
      } else {
        notify('Chrome Built-in Gemini Nano / WebGPU Prompt API is not enabled in this browser. Use Ollama/WebLLM on your device or enable chrome://flags/#prompt-api-for-gemini-nano.', 'info');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'On-device Edge AI invocation failed', 'error');
    } finally {
      setEdgeRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Autonomous Deep Research Agent */}
      <Panel className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-orange-400" /> Autonomous Deep Research Agent (DeerFlow / Open Deep Research)
            </h3>
            <p className="text-[11px] text-slate-400">
              Decomposes any executive brief into multi-step sub-queries across Hybrid pgvector KB, live PostgreSQL ledger/CRM signals, and optional web grounding.
            </p>
          </div>
          {researchOut && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiCall('/api/knowledge/documents', {
                      method: 'POST',
                      body: JSON.stringify({
                        workspaceId: data.activeWorkspaceId,
                        title: researchOut.title,
                        scope: 'Research',
                        category: 'research_dossier',
                        summary: researchOut.markdownReport.slice(0, 180),
                        content: researchOut.markdownReport,
                      }),
                    });
                    notify('Research dossier saved & indexed into Knowledge Base.', 'success');
                    await onRefresh();
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Save to KB failed', 'error');
                  }
                }}
                className={btnSecondaryCls}
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Save to KB
              </button>
              <button
                type="button"
                onClick={() => {
                  const blob = new Blob([researchOut.markdownReport], { type: 'text/markdown' });
                  const u = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = u;
                  a.download = 'deep-research-dossier.md';
                  a.click();
                  URL.revokeObjectURL(u);
                }}
                className={btnSecondaryCls}
              >
                <Download className="h-3.5 w-3.5" /> .md
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2 items-center">
          <input
            aria-label="Deep research topic"
            value={researchTopic}
            onChange={(e) => setResearchTopic(e.target.value)}
            className={`${inputCls} flex-1 min-w-[260px]`}
            placeholder="Enter strategic topic or due-diligence question…"
          />
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 px-2">
            <input type="checkbox" checked={includeWeb} onChange={(e) => setIncludeWeb(e.target.checked)} />
            Web Grounding
          </label>
          <button
            type="button"
            disabled={researchBusy}
            onClick={async () => {
              setResearchBusy(true);
              try {
                const res = await apiCall('/api/ai/deep-research', {
                  method: 'POST',
                  body: JSON.stringify({ workspaceId: data.activeWorkspaceId, topic: researchTopic, includeWeb }),
                });
                setResearchOut(res);
                notify(`Deep Research dossier complete (${res.citations?.length ?? 0} citations).`, 'success');
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Deep research failed', 'error');
              } finally {
                setResearchBusy(false);
              }
            }}
            className={btnPrimaryCls}
          >
            <Sparkles className="h-3.5 w-3.5" /> {researchBusy ? 'Researching…' : 'Run Deep Research'}
          </button>
        </div>

        {researchOut && (
          <div className="space-y-3 pt-1">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
              <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5">
                <div className="text-[10px] text-slate-400">Evidence Coverage</div>
                <div className="font-display font-bold text-emerald-400">{researchOut.coveragePct}%</div>
              </div>
              <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5">
                <div className="text-[10px] text-slate-400">KB Citations</div>
                <div className="font-display font-bold text-white">{researchOut.citations.length}</div>
              </div>
              <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5">
                <div className="text-[10px] text-slate-400">SQL Revenue / MRR</div>
                <div className="font-display font-bold text-sky-300">
                  ${Number(researchOut.sqlSignals.revenueUsd || 0).toLocaleString()} / ${Number(researchOut.sqlSignals.totalMrrUsd || 0).toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5">
                <div className="text-[10px] text-slate-400">Synthesized By</div>
                <div className="font-mono text-[11px] text-orange-300 truncate">{researchOut.modelUsed}</div>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {researchOut.subQueries.map((sq, i) => (
                <span key={i} className="text-[10px] px-2 py-0.5 rounded bg-slate-800/80 text-slate-300 border border-slate-700/60">
                  Q{i + 1}: {sq}
                </span>
              ))}
            </div>
            <div className="rounded-xl bg-[#070b15] border border-slate-800 p-3.5 text-xs text-slate-200 whitespace-pre-wrap leading-relaxed max-h-80 overflow-y-auto">
              {researchOut.markdownReport}
            </div>
          </div>
        )}
      </Panel>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* 2. Edge WebGPU AI + Hardware VRAM Calculator */}
        <Panel className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Cpu className="h-4 w-4 text-sky-400" /> Browser Edge AI (WebGPU) &amp; VRAM Sizing Calculator
            </h3>
            <button type="button" onClick={probeBrowserEdgeCapabilities} className={btnSecondaryCls}>
              Probe Browser GPU
            </button>
          </div>
          {edgeProbe.probed && (
            <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-[11px] space-y-1">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">WebGPU Adapter:</span>
                <span className={edgeProbe.webGpuAvailable ? 'text-emerald-300 font-mono' : 'text-amber-300 font-mono'}>
                  {edgeProbe.adapterLabel}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Built-in Browser AI:</span>
                <span className="text-sky-300 font-mono">{edgeProbe.builtinAiState}</span>
              </div>
            </div>
          )}

          <div className="space-y-2 pt-1">
            <label htmlFor="edge-prompt-input" className="block text-[11px] text-slate-400">
              On-Device Edge Prompt (runs 100% locally if browser Built-in AI is enabled; zero cloud cost)
            </label>
            <div className="flex gap-2">
              <input
                id="edge-prompt-input"
                value={edgePrompt}
                onChange={(e) => setEdgePrompt(e.target.value)}
                className={inputCls}
              />
              <button type="button" disabled={edgeRunning} onClick={runOnDeviceEdgePrompt} className={btnSecondaryCls}>
                {edgeRunning ? 'Running…' : 'Run Local'}
              </button>
            </div>
            {edgeAnswer && (
              <div className="rounded-xl bg-[#070b15] border border-emerald-500/30 p-2.5 text-xs text-emerald-100 whitespace-pre-wrap">
                {edgeAnswer}
              </div>
            )}
          </div>

          <div className="border-t border-slate-800 pt-3 space-y-2.5">
            <div className="text-xs font-semibold text-white flex items-center gap-1.5">
              <HardDrive className="h-3.5 w-3.5 text-orange-400" /> Self-Hosted Open-Weight GPU / VRAM Estimator
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <label htmlFor="hw-params" className="block text-[10px] text-slate-400 mb-1">Model Size (B)</label>
                <input
                  id="hw-params"
                  type="number"
                  min={1}
                  max={405}
                  step={0.5}
                  value={hwParamsB}
                  onChange={(e) => setHwParamsB(Number(e.target.value) || 7)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="hw-quant" className="block text-[10px] text-slate-400 mb-1">Quantization</label>
                <select id="hw-quant" value={hwQuant} onChange={(e) => setHwQuant(e.target.value as typeof hwQuant)} className={inputCls}>
                  <option value="q4_k_m">Q4_K_M (4-bit)</option>
                  <option value="fp8">FP8 (8-bit)</option>
                  <option value="fp16">FP16 / BF16</option>
                </select>
              </div>
              <div>
                <label htmlFor="hw-ctx" className="block text-[10px] text-slate-400 mb-1">Context Window</label>
                <select id="hw-ctx" value={hwCtx} onChange={(e) => setHwCtx(Number(e.target.value))} className={inputCls}>
                  <option value={8192}>8k tokens</option>
                  <option value={32768}>32k tokens</option>
                  <option value={131072}>128k tokens</option>
                  <option value={262144}>256k tokens</option>
                </select>
              </div>
            </div>
            <div className="rounded-xl bg-[#070b15] border border-slate-800 p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Weights + KV Cache Total VRAM:</span>
                <span className="font-mono font-bold text-orange-300">
                  {hwEstimate.totalVramGb} GB <span className="text-slate-500">({hwEstimate.weightsGb}GB + {hwEstimate.kvCacheGb}GB KV)</span>
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Recommended Node:</span>
                <span className="text-emerald-300 font-semibold">{hwEstimate.recommendedTier}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Expected Speed:</span>
                <span className="font-mono text-sky-300">{hwEstimate.estimatedTokPerSec}</span>
              </div>
            </div>
          </div>
        </Panel>

        {/* 3. Sovereign 2027 Docker Compose Generator */}
        <Panel className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <ServerCog className="h-4 w-4 text-emerald-400" /> 2027 Sovereign Open-Source Stack Generator
            </h3>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(stackOut.yaml);
                  notify('Copied docker-compose.yml to clipboard.', 'success');
                }}
                className={btnSecondaryCls}
              >
                <Copy className="h-3.5 w-3.5" /> Copy YAML
              </button>
              <button
                type="button"
                onClick={() => {
                  const blob = new Blob([stackOut.yaml], { type: 'text/yaml' });
                  const u = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = u;
                  a.download = `multiverse-stack-${stackTier}.yml`;
                  a.click();
                  URL.revokeObjectURL(u);
                }}
                className={btnSecondaryCls}
              >
                <Download className="h-3.5 w-3.5" /> .yml
              </button>
            </div>
          </div>
          <label htmlFor="stack-tier" className="block text-[11px] text-slate-400">
            Select target infrastructure tier to export a complete local Docker Compose + server env stack (Ollama, Faster-Whisper, Kokoro TTS, Docling, ComfyUI, vLLM).
          </label>
          <select id="stack-tier" value={stackTier} onChange={(e) => setStackTier(e.target.value as typeof stackTier)} className={inputCls}>
            <option value="edge_8gb">Edge 8GB / CPU-Friendly (Gemma 3 + Whisper + Kokoro + Docling)</option>
            <option value="workstation_24gb">Workstation 24GB GPU (DeepSeek R1 + BGE-M3 + ComfyUI FLUX Kontext)</option>
            <option value="enterprise_80gb">Enterprise 80GB H100/A100 (vLLM Qwen3-32B FP8 + Full Multimodal)</option>
          </select>
          <div className="flex flex-wrap gap-1.5">
            {stackOut.services.map((srv) => (
              <span key={srv} className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-300">
                {srv}
              </span>
            ))}
          </div>
          <pre className="rounded-xl bg-[#070b15] border border-slate-800 p-3 text-[10px] font-mono text-slate-200 overflow-x-auto max-h-52">
            {stackOut.yaml}
          </pre>
          <pre className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-[10px] font-mono text-orange-200 overflow-x-auto">
            {stackOut.envSnippet}
          </pre>
        </Panel>

        {/* 4. UI-TARS / Browser-Use Workflow Planner */}
        <Panel className="p-4 space-y-3">
          <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
            <MousePointerClick className="h-4 w-4 text-amber-400" /> UI-TARS / Browser-Use SOP Planner
          </h3>
          <p className="text-[11px] text-slate-400">
            Converts plain-English web operations into auditable, SSRF-guarded step plans &amp; exportable Playwright TypeScript specs.
          </p>
          <input
            aria-label="Target HTTPS URL"
            value={cuUrl}
            onChange={(e) => setCuUrl(e.target.value)}
            className={`${inputCls} font-mono`}
            placeholder="https://portal.example.com (optional HTTPS origin)"
          />
          <textarea
            aria-label="Browser workflow goal"
            rows={2}
            value={cuGoal}
            onChange={(e) => setCuGoal(e.target.value)}
            className={inputCls}
            placeholder="Describe the browser workflow goal…"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={cuBusy}
              onClick={async () => {
                setCuBusy(true);
                try {
                  const res = await apiCall('/api/agent/computer-use-plan', {
                    method: 'POST',
                    body: JSON.stringify({ workspaceId: data.activeWorkspaceId, goal: cuGoal, targetUrl: cuUrl }),
                  });
                  setCuOut(res);
                  notify(`Generated ${res.steps?.length ?? 0}-step Browser-Use workflow plan.`, 'success');
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'Workflow planning failed', 'error');
                } finally {
                  setCuBusy(false);
                }
              }}
              className={btnPrimaryCls}
            >
              {cuBusy ? 'Planning…' : 'Plan Browser Workflow'}
            </button>
            {cuOut && (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(cuOut.playwrightScript);
                  notify('Copied Playwright TypeScript workflow.', 'success');
                }}
                className={btnSecondaryCls}
              >
                <Copy className="h-3.5 w-3.5" /> Copy Playwright TS
              </button>
            )}
          </div>
          {cuOut && (
            <div className="space-y-2">
              {cuOut.safetyWarnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-1.5 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg p-2">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" /> <span>{w}</span>
                </div>
              ))}
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {cuOut.steps.map((s) => (
                  <div key={s.step} className="rounded-lg bg-[#070b15] border border-slate-800 p-2 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-orange-300">
                        #{s.step} {s.action.toUpperCase()}
                      </span>
                      <span className="font-mono text-[10px] text-sky-300 truncate">{s.selectorHint}</span>
                    </div>
                    <div className="text-slate-400 text-[10px] mt-0.5">{s.safetyNote}</div>
                  </div>
                ))}
              </div>
              <pre className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-[10px] font-mono text-emerald-200 overflow-x-auto max-h-40">
                {cuOut.playwrightScript}
              </pre>
            </div>
          )}
        </Panel>

        {/* 5. Image Edit / Upscale / Cutout + Expressive Voice Dubbing */}
        <Panel className="p-4 space-y-4">
          <div className="space-y-2.5">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Wand2 className="h-4 w-4 text-fuchsia-400" /> Image Edit, Upscale &amp; Background Cutout (FLUX Kontext / Real-ESRGAN / RMBG)
            </h3>
            <p className="text-[11px] text-slate-400">
              Uses <code className="text-orange-300">IMAGE_EDIT_BASE_URL</code> for pixel transformation or outputs an instant ComfyUI recipe.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select aria-label="Image edit operation" value={editOp} onChange={(e) => setEditOp(e.target.value as typeof editOp)} className={inputCls}>
                <option value="edit">Instruction Edit (FLUX.1 Kontext)</option>
                <option value="upscale">4x Upscale (Real-ESRGAN)</option>
                <option value="remove_bg">Background Cutout (RMBG-2.0)</option>
              </select>
              <input
                aria-label="Upload image for editing"
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const url = await fileToDataUrl(file);
                    setEditImgDataUrl(url);
                    setEditImgMime(file.type || 'image/png');
                    notify(`Loaded "${file.name}" for studio editing.`, 'info');
                  } catch {
                    notify('Could not read selected image.', 'error');
                  }
                }}
                className="text-xs text-slate-300 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-800 file:text-white cursor-pointer"
              />
            </div>
            <div className="flex gap-2">
              <input
                aria-label="Image transformation instruction"
                value={editInstr}
                onChange={(e) => setEditInstr(e.target.value)}
                className={inputCls}
                placeholder="Describe desired edit, lighting, or cutout…"
              />
              <button
                type="button"
                disabled={editBusy || !editImgDataUrl}
                onClick={async () => {
                  setEditBusy(true);
                  try {
                    const res = await apiCall('/api/media/edit-image', {
                      method: 'POST',
                      body: JSON.stringify({
                        workspaceId: data.activeWorkspaceId,
                        imageBase64: editImgDataUrl,
                        mimeType: editImgMime,
                        operation: editOp,
                        instruction: editInstr,
                      }),
                    });
                    setEditOut(res);
                    notify(res.mode === 'rendered' ? 'Image transformed!' : 'Generated ComfyUI workflow recipe.', 'success');
                    await onRefresh();
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Image edit failed', 'error');
                  } finally {
                    setEditBusy(false);
                  }
                }}
                className={btnSecondaryCls}
              >
                {editBusy ? 'Working…' : 'Process Image'}
              </button>
            </div>
            {editOut && (
              <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-xs space-y-2">
                <div className="text-[11px] text-amber-300">{editOut.notice}</div>
                {editOut.contentUrl && <img src={editOut.contentUrl} alt="Edited studio asset" className="rounded-lg max-h-40 object-contain" />}
                {editOut.recipe && (
                  <pre className="text-[10px] font-mono text-fuchsia-200 overflow-x-auto max-h-36">
                    {JSON.stringify(editOut.recipe, null, 2)}
                  </pre>
                )}
              </div>
            )}
          </div>

          <div className="border-t border-slate-800 pt-3 space-y-2.5">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <AudioLines className="h-4 w-4 text-teal-400" /> Expressive Voice Dubbing (Chatterbox / CosyVoice 2 / Gemini TTS)
            </h3>
            <div className="grid grid-cols-3 gap-2">
              <select aria-label="Dubbing emotion" value={dubEmotion} onChange={(e) => setDubEmotion(e.target.value as typeof dubEmotion)} className={inputCls}>
                <option value="executive">Executive</option>
                <option value="enthusiastic">Enthusiastic</option>
                <option value="calm">Calm Concierge</option>
                <option value="urgent">Urgent Alert</option>
              </select>
              <select aria-label="Dubbing voice" value={dubVoice} onChange={(e) => setDubVoice(e.target.value)} className={inputCls}>
                {['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'].map((v) => (
                  <option key={v} value={v}>Voice: {v}</option>
                ))}
              </select>
              <input
                aria-label="Optional delivery note"
                value={dubNote}
                onChange={(e) => setDubNote(e.target.value)}
                className={inputCls}
                placeholder="Pacing / style hint…"
              />
            </div>
            <div className="flex gap-2">
              <input
                aria-label="Script for expressive voice dubbing"
                value={dubText}
                onChange={(e) => setDubText(e.target.value)}
                className={inputCls}
              />
              <button
                type="button"
                disabled={dubBusy}
                onClick={async () => {
                  setDubBusy(true);
                  try {
                    const res = await apiCall('/api/media/dub-voice', {
                      method: 'POST',
                      body: JSON.stringify({
                        workspaceId: data.activeWorkspaceId,
                        text: dubText,
                        emotion: dubEmotion,
                        voice: dubVoice,
                        referenceVoiceNote: dubNote,
                      }),
                    });
                    setDubAudioUrl(`data:${res.mimeType};base64,${res.base64Audio}`);
                    notify(`Dubbed via ${res.provider}.`, 'success');
                    await onRefresh();
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Expressive dubbing failed', 'error');
                  } finally {
                    setDubBusy(false);
                  }
                }}
                className={btnPrimaryCls}
              >
                {dubBusy ? 'Dubbing…' : 'Synthesize Dub'}
              </button>
            </div>
            {dubAudioUrl && <audio controls src={dubAudioUrl} className="w-full h-9" />}
          </div>
        </Panel>
      </div>
    </div>
  );
}
