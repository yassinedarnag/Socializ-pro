import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Globe,
  Plug,
  FileUp,
  Sparkles,
  Mic,
  Volume2,
  ScanText,
  Image as ImageIcon,
  ShieldCheck,
  Clock,
  Webhook,
  Users,
  Cpu,
  Play,
  Trash2,
  RefreshCw,
  Copy,
  CheckCircle2,
  AlertTriangle,
  Download,
  Gauge,
  Film,
  Music,
  Languages,
  Layers,
  Square,
  Radio,
  BarChart3,
  PhoneCall,
  TrendingUp,
  Scale,
  ShieldAlert,
  Search,
  Share2,
} from 'lucide-react';
import { LABS_ENABLED } from '../../config/features.ts';
import { getActiveBearerToken } from '../../lib/firebase.ts';
import { Panel, StatusBadge, btnPrimaryCls, btnSecondaryCls, inputCls, type ModuleProps, NotSetUp, StoredFile } from './shared.tsx';
import { INVITABLE_ROLES, ROLE_SUMMARY } from '../../config/customerRoles.ts';
import { copyText } from '../../utils/copyText.ts';
import { Wave3LabsTab } from './Wave3LabsTab.tsx';
import { Wave4FrontierTab } from './Wave4FrontierTab.tsx';
import { Wave5AutonomousTab } from './Wave5AutonomousTab.tsx';

type LabsTab = 'tools' | 'rag' | 'multimodal' | 'extract' | 'frontier' | 'autonomous2028' | 'catalog' | 'arena' | 'scoring' | 'jobs' | 'governance';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

export function EnterpriseLabsPanel({
  data,
  onRefresh,
  apiCall,
  notify,
  initialTab = 'tools',
}: Pick<ModuleProps, 'data' | 'onRefresh' | 'apiCall' | 'notify'> & { initialTab?: LabsTab }) {
  const [tab, setTab] = useState<LabsTab>(initialTab);

  // 1. Agentic Tool-Calling & MCP
  const [toolPrompt, setToolPrompt] = useState('Check our live revenue, overdue risk, and open high-priority tasks.');
  const [enableWeb, setEnableWeb] = useState(true);
  const [toolRunning, setToolRunning] = useState(false);
  const [toolResult, setToolResult] = useState<{
    answer: string;
    model: string;
    provider: string;
    latencyMs: number;
    toolTrace: Array<{ tool: string; summary: string }>;
    webSources: Array<{ url: string; title?: string }>;
  } | null>(null);
  const [mcpForm, setMcpForm] = useState({ name: '', endpointUrl: '', authEnvVar: 'MCP_API_KEY' });

  // 2. Streaming RAG & Rich Ingestion
  const [ragQuery, setRagQuery] = useState('');
  const [useHyde, setUseHyde] = useState(Boolean(data.guardrails?.hydeEnabled));
  const [useRerank, setUseRerank] = useState(data.guardrails?.rerankingEnabled !== false);
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [streamMeta, setStreamMeta] = useState<{ model?: string; providerName?: string; latencyMs?: number; rerankerUsed?: string; faithfulness?: { grounded: boolean | null; scorePct: number | null; note: string } } | null>(null);
  const [streamCitations, setStreamCitations] = useState<Array<{ citationId: string; documentTitle: string; heading: string; score: number }>>([]);
  const [crawlUrl, setCrawlUrl] = useState('');
  const [uploadScope, setUploadScope] = useState('Company Policies');
  const [ingesting, setIngesting] = useState(false);

  // 3. Multimodal & Voice
  const [ocrMode, setOcrMode] = useState<'invoice' | 'receipt' | 'contract' | 'general'>('invoice');
  const [ocrPreferOpenSource, setOcrPreferOpenSource] = useState(false);
  const [ocrOut, setOcrOut] = useState<{ extractedText: string; structured: Record<string, unknown> | null; provider?: string; model?: string } | null>(null);
  const [ttsText, setTtsText] = useState('');
  const [ttsVoice, setTtsVoice] = useState('Kore');
  const [ttsAudioUrl, setTtsAudioUrl] = useState<string | null>(null);
  const [podcastScript, setPodcastScript] = useState('');
  const [podcastAudioUrl, setPodcastAudioUrl] = useState<string | null>(null);
  const [translateText, setTranslateText] = useState('');
  const [targetLang, setTargetLang] = useState('French');
  const [translatedOut, setTranslatedOut] = useState<{ text: string; audioUrl: string } | null>(null);
  const [transcriptOut, setTranscriptOut] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [imgPrompt, setImgPrompt] = useState('');
  const [generatedImgUrl, setGeneratedImgUrl] = useState<string | null>(null);
  const [videoPrompt, setVideoPrompt] = useState('');
  const [videoPlatform, setVideoPlatform] = useState('Reels / Shorts / TikTok');
  const [generatedVideoUrl, setGeneratedVideoUrl] = useState<string | null>(null);
  const [storyboardOut, setStoryboardOut] = useState<Record<string, unknown> | null>(null);
  const [musicPrompt, setMusicPrompt] = useState('');
  const [generatedMusicUrl, setGeneratedMusicUrl] = useState<string | null>(null);
  const [jingleOut, setJingleOut] = useState<Record<string, unknown> | null>(null);
  const [mediaBusy, setMediaBusy] = useState<string | null>(null);

  // 4. Calibrated Decision Scoring
  const [scoreType, setScoreType] = useState<'lead_score' | 'invoice_fraud' | 'ticket_triage' | 'deliverable_qa'>('lead_score');
  const [scoreSubject, setScoreSubject] = useState('');
  const [scoreDetails, setScoreDetails] = useState('');
  const [scoreOut, setScoreOut] = useState<{ score: number; verdict: string; confidence: number; riskLevel: string; reasons: string[]; nextAction: string; model: string } | null>(null);
  const [scoring, setScoring] = useState(false);

  // 4b. Open-Source Model Catalog & Routing Preview
  const [catalogModels, setCatalogModels] = useState<Array<{
    id: string; name: string; providerFamily: string; modality: string; license: string;
    openSource: boolean; recommendedRuntime: string; envVarHint: string; contextOrSpecs: string; notes: string; configured: boolean;
  }>>([]);
  const [catalogFilter, setCatalogFilter] = useState('all');
  const [envFlags, setEnvFlags] = useState<Record<string, boolean>>({});
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [routeTier, setRouteTier] = useState<'fast' | 'balanced' | 'deep' | 'local' | 'vision' | 'tools'>('balanced');
  const [routeChain, setRouteChain] = useState<Array<{ order: number; role: string; name: string; providerType: string; chatModel: string; status: string }>>([]);
  const [syncResults, setSyncResults] = useState<Array<{ id: string; name: string; status: string; latencyMs: number | null; modelsFound: number; message: string }>>([]);

  // 5. Jobs & Webhooks
  const [jobForm, setJobForm] = useState({ name: 'Hourly Overdue Invoice Scan', jobType: 'overdue_invoice_scan', intervalMinutes: 60 });
  const [whForm, setWhForm] = useState({ name: '', direction: 'outbound', url: '', events: 'invoice.overdue,task.completed', signingKeyEnvVar: 'WEBHOOK_SIGNING_SECRET' });

  // 6. Guardrails, RBAC & Fine-Tuning
  const [scanText, setScanText] = useState('');
  const [scanOut, setScanOut] = useState<{ pii: { sanitizedText: string; redactedCount: number }; injection: { level: string; riskScore: number; findings: string[] } } | null>(null);
  const [memberForm, setMemberForm] = useState<{ email: string; role: (typeof INVITABLE_ROLES)[number] }>({ email: '', role: 'manager' });
  const [inviteLink, setInviteLink] = useState<{ email: string; url: string } | null>(null);
  const [trainForm, setTrainForm] = useState({ name: 'Multiverse Specialist v1', baseModel: 'llama3.2', method: 'qlora', epochs: 3, loraRank: 16 });
  const [selectedConfig, setSelectedConfig] = useState<string | null>(null);
  const [benchmarkBusyId, setBenchmarkBusyId] = useState<string | null>(null);
  const [benchmarkOut, setBenchmarkOut] = useState<Record<string, { baselinePct: number; candidatePct: number; deltaPct: number; recommendation: string; examplesTested: number; avgCandidateLatencyMs: number }>>({});

  useEffect(() => {
    if (tab !== 'catalog') return;
    let active = true;
    setCatalogLoading(true);
    apiCall(`/api/models/catalog?workspaceId=${data.activeWorkspaceId}`)
      .then((res) => {
        if (!active) return;
        setCatalogModels(res.models ?? []);
        setEnvFlags(res.envFlags ?? {});
      })
      .catch(() => {})
      .finally(() => {
        if (active) setCatalogLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tab, data.activeWorkspaceId, apiCall]);

  const startMicRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' });
        const file = new File([blob], 'mic-note.webm', { type: blob.type });
        setMediaBusy('stt');
        try {
          const b64 = await fileToBase64(file);
          const res = await apiCall('/api/media/transcribe', {
            method: 'POST',
            body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: 'Live Mic Recording', mimeType: blob.type, base64Data: b64 }),
          });
          setTranscriptOut(res.text);
          notify(`Transcribed mic note via ${res.provider}.`, 'success');
          await onRefresh();
        } catch (err) {
          notify(err instanceof Error ? err.message : 'Mic transcription failed', 'error');
        } finally {
          setMediaBusy(null);
        }
      };
      mr.start();
      recorderRef.current = mr;
      setRecording(true);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Microphone permission denied or unavailable.', 'error');
    }
  };

  const stopMicRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const convertOcrToRecord = async (targetType: 'invoice' | 'contract' | 'knowledge') => {
    if (!ocrOut?.structured) return;
    setMediaBusy(`ocr-${targetType}`);
    try {
      const res = await apiCall('/api/media/ocr-to-record', {
        method: 'POST',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, targetType, structured: ocrOut.structured }),
      });
      notify(`Created ${targetType} draft (${res.number || res.title || res.id}).`, 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : `Failed creating ${targetType}`, 'error');
    } finally {
      setMediaBusy(null);
    }
  };

  // 7. Live Bidirectional Voice Call Concierge, Media Library, Arena, Forecast, Moderation & Dedup
  const [voiceCallActive, setVoiceCallActive] = useState(false);
  const voiceCallRecRef = useRef<MediaRecorder | null>(null);
  const voiceCallChunksRef = useRef<Blob[]>([]);
  const [voiceLog, setVoiceLog] = useState<Array<{ role: 'user' | 'assistant'; text: string; meta?: string }>>([]);
  const [mediaSearch, setMediaSearch] = useState('');
  const [mediaTypeFilter, setMediaTypeFilter] = useState('all');

  const [consensusPrompt, setConsensusPrompt] = useState('');
  const [consensusBusy, setConsensusBusy] = useState(false);
  const [consensusOut, setConsensusOut] = useState<{
    modelsQueried: number; succeededCount: number; agreementPct: number; sharedTerms: string[]; synthesis: string;
    runs: Array<{ id: string; name: string; model: string; ok: boolean; answer: string; latencyMs: number; error: string | null }>;
  } | null>(null);

  const [forecastHorizon, setForecastHorizon] = useState(3);
  const [forecastBusy, setForecastBusy] = useState(false);
  const [forecastOut, setForecastOut] = useState<{
    observedMonths: number;
    historical: Array<{ period: string; revenue: number; expense: number; net: number }>;
    netForecast: { slopePerMonth: number; trend: string; forecast: Array<{ period: string; projected: number; low: number; high: number }> };
    commentary: string;
  } | null>(null);

  const [modText, setModText] = useState('');
  const [modBusy, setModBusy] = useState(false);
  const [modOut, setModOut] = useState<{ verdict: string; safetyScore: number | null; categories: string[]; summary: string; recommendedEdit: string; piiRedactedCount: number; injectionRiskScore: number; model: string } | null>(null);

  const [dedupBusy, setDedupBusy] = useState(false);
  const [dedupOut, setDedupOut] = useState<{ thresholdPct: number; conflicts: Array<{ docA: string; docB: string; titleA: string; titleB: string; similarityPct: number }> } | null>(null);
  const [pullBusyModel, setPullBusyModel] = useState<string | null>(null);

  // Wave 4: Frontier Financial IRR Modeling & DPO Alignment Studio
  const [irrOutlay, setIrrOutlay] = useState<number | ''>(25000);
  const [irrCashflows, setIrrCashflows] = useState<string>('8000, 12000, 15000, 18000, 22000');
  const [irrDiscount, setIrrDiscount] = useState<number>(10);
  const [irrBusy, setIrrBusy] = useState(false);
  const [irrOut, setIrrOut] = useState<{
    initialOutlay: number;
    cashflows: number[];
    discountRate: number;
    npv: number;
    irr: number | null;
    irrPercentage: number | null;
    paybackPeriodYears: number | null;
    verdict: string;
    recommendation: string;
  } | null>(null);

  const [dpoPrompt, setDpoPrompt] = useState('');
  const [dpoChosen, setDpoChosen] = useState('');
  const [dpoRejected, setDpoRejected] = useState('');
  const [dpoDomain, setDpoDomain] = useState('finance');
  const [dpoRationale, setDpoRationale] = useState('');
  const [dpoBusy, setDpoBusy] = useState(false);
  const [dpoDataset, setDpoDataset] = useState<{
    pairs: Array<{ id: string; domain: string; prompt: string; chosen: string; rejected: string; rationale: string; createdAt: string }>;
    metrics: { totalPairs: number; domainBreakdown: Record<string, number>; avgChosenLength: number; avgRejectedLength: number };
    axolotlJsonl: string;
    totalCount: number;
  } | null>(null);

  const speakWithFallback = (text: string, audio?: { mimeType: string; base64Audio: string }) => {
    if (audio?.base64Audio) {
      const el = new Audio(`data:${audio.mimeType};base64,${audio.base64Audio}`);
      el.play().catch(() => {});
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text.slice(0, 600));
      u.rate = 1.02;
      window.speechSynthesis.speak(u);
    }
  };

  const startVoiceCallTurn = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      voiceCallChunksRef.current = [];
      mr.ondataavailable = (e) => { if (e.data.size > 0) voiceCallChunksRef.current.push(e.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(voiceCallChunksRef.current, { type: mr.mimeType || 'audio/webm' });
        const file = new File([blob], 'voice-call.webm', { type: blob.type });
        setMediaBusy('voice-call');
        try {
          const b64 = await fileToBase64(file);
          const stt = await apiCall('/api/media/transcribe', {
            method: 'POST',
            body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: 'Voice Call Turn', mimeType: blob.type, base64Data: b64 }),
          });
          const userText = String(stt.text || '').trim();
          if (!userText) return;
          setVoiceLog((prev) => [...prev, { role: 'user', text: userText, meta: stt.provider }]);
          const op = await apiCall('/api/agent/run-tools', {
            method: 'POST',
            body: JSON.stringify({ workspaceId: data.activeWorkspaceId, prompt: userText, enableWebSearch: false }),
          });
          const answerText = String(op.answer || '').trim();
          setVoiceLog((prev) => [...prev, { role: 'assistant', text: answerText, meta: `${op.model} · ${op.toolTrace?.length ?? 0} tool(s)` }]);
          try {
            const tts = await apiCall('/api/media/tts', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, text: answerText.slice(0, 700), voice: ttsVoice }) });
            speakWithFallback(answerText, tts);
          } catch {
            speakWithFallback(answerText);
          }
        } catch (err) {
          notify(err instanceof Error ? err.message : 'Voice turn failed', 'error');
        } finally {
          setMediaBusy(null);
        }
      };
      mr.start();
      voiceCallRecRef.current = mr;
      setVoiceCallActive(true);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Microphone access unavailable.', 'error');
    }
  };

  const stopVoiceCallTurn = () => {
    if (voiceCallRecRef.current && voiceCallRecRef.current.state !== 'inactive') {
      voiceCallRecRef.current.stop();
    }
    setVoiceCallActive(false);
  };

  const runToolLoop = async () => {
    setToolRunning(true);
    try {
      const res = await apiCall('/api/agent/run-tools', {
        method: 'POST',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, prompt: toolPrompt, enableWebSearch: enableWeb }),
      });
      setToolResult(res);
      notify(`Completed agent run (${res.toolTrace?.length ?? 0} tool calls).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Agent tool run failed', 'error');
    } finally {
      setToolRunning(false);
    }
  };

  const runStreamingRag = async () => {
    if (!ragQuery.trim()) return;
    setStreaming(true);
    setStreamText('');
    setStreamMeta(null);
    setStreamCitations([]);
    try {
      const token = await getActiveBearerToken();
      const resp = await fetch('/api/knowledge/rag/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          workspaceId: data.activeWorkspaceId,
          query: ragQuery,
          hyde: useHyde,
          rerank: useRerank,
          mode: 'hybrid',
        }),
      });
      if (!resp.ok || !resp.body) throw new Error(`HTTP ${resp.status}`);
      const reader = resp.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      let currentEvent = 'message';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() ?? '';
        for (const line of lines) {
          if (line.startsWith('event:')) currentEvent = line.slice(6).trim();
          else if (line.startsWith('data:')) {
            try {
              const payload = JSON.parse(line.slice(5).trim());
              if (currentEvent === 'citations') setStreamCitations(payload.citations ?? []);
              else if (currentEvent === 'delta' && payload.text) setStreamText((prev) => prev + payload.text);
              else if (currentEvent === 'done') setStreamMeta(payload);
              else if (currentEvent === 'error') notify(payload.message || 'Stream error', 'error');
            } catch {
              // ignore partial frame
            }
          }
        }
      }
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Streaming RAG failed', 'error');
    } finally {
      setStreaming(false);
    }
  };

  const toggleGuardrail = async (key: string, value: boolean | number) => {
    try {
      await apiCall('/api/guardrails', {
        method: 'PATCH',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, [key]: value }),
      });
      notify('Guardrail policy updated.', 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed updating guardrails', 'error');
    }
  };

  const tabs: Array<{ id: LabsTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'tools', label: 'Agent Tools & MCP', icon: Plug },
    { id: 'rag', label: 'Stream RAG & Files', icon: Sparkles },
    { id: 'multimodal', label: 'OCR, Voice & Media', icon: Mic },
    { id: 'extract', label: 'Extract, Graph & Meet', icon: Share2 },
    { id: 'frontier', label: 'Research & Studio', icon: Cpu },
    { id: 'autonomous2028', label: 'Team of agents & SQL', icon: Layers },
    { id: 'catalog', label: 'Open-Source Hub', icon: Layers },
    { id: 'arena', label: 'Compare & Forecast', icon: Scale },
    { id: 'scoring', label: 'Decision Scoring', icon: Gauge },
    { id: 'jobs', label: 'Jobs & Webhooks', icon: Clock },
    { id: 'governance', label: LABS_ENABLED ? 'Guardrails, RBAC & LoRA' : 'Guardrails & RBAC', icon: ShieldCheck },
  ];

  const guardrails = data.guardrails;
  const mcpList = data.mcpServers ?? [];
  const jobs = data.scheduledJobs ?? [];
  const jobRuns = data.jobRuns ?? [];
  const webhooks = data.webhookEndpoints ?? [];
  const deliveries = data.webhookDeliveries ?? [];
  const members = data.workspaceMembers ?? [];
  const trainJobs = data.trainingJobs ?? [];
  const mediaList = data.mediaAssets ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  tab === t.id ? 'bg-orange-500 text-white' : 'bg-[#0c1322] border border-slate-700/60 text-slate-300 hover:border-orange-500/40'
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {t.label}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2 text-[11px] font-mono">
          <span className={`px-2 py-0.5 rounded border ${data.pgVectorEnabled ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' : 'bg-slate-500/15 text-slate-500 border-slate-500/30'}`}>
            Meaning search (pgvector) {data.pgVectorEnabled ? 'on' : 'off'}
          </span>
          <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-400 border border-sky-500/30">
            MCP {mcpList.filter((m) => m.enabled).length}
          </span>
          <span className="px-2 py-0.5 rounded bg-purple-500/15 text-purple-400 border border-purple-500/30">
            Jobs {jobs.filter((j) => j.enabled).length}
          </span>
        </div>
      </div>

      {/* 1. AGENTIC TOOLS & MCP */}
      {tab === 'tools' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <Panel className="xl:col-span-7 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Bot className="h-4 w-4 text-orange-400" /> Agentic Tool-Calling Operator
              </h3>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input type="checkbox" checked={enableWeb} onChange={(e) => setEnableWeb(e.target.checked)} />
                <Globe className="h-3.5 w-3.5 text-sky-400" /> Live Web Grounding
              </label>
            </div>
            <textarea rows={3} value={toolPrompt} onChange={(e) => setToolPrompt(e.target.value)} className={inputCls} placeholder="Ask the operator to inspect KB, ledger, open tasks, web search, or connected MCP tools…" />
            <button type="button" onClick={runToolLoop} disabled={toolRunning} className={btnPrimaryCls}>
              <Play className="h-3.5 w-3.5" /> {toolRunning ? 'Running Tool Loop…' : 'Execute with Live Tools'}
            </button>
            {toolResult && (
              <div className="space-y-3 pt-2 border-t border-slate-800">
                <div className="flex flex-wrap gap-2 text-[10px] font-mono text-slate-400">
                  <span>{toolResult.provider}</span>·<span>{toolResult.model}</span>·<span>{toolResult.latencyMs}ms</span>
                </div>
                {toolResult.toolTrace.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] uppercase font-mono text-sky-400">Tools it used</div>
                    {toolResult.toolTrace.map((t, i) => (
                      <div key={i} className="text-[11px] rounded-lg bg-[#070b15] border border-slate-800 px-2.5 py-1.5 flex justify-between gap-2">
                        <span className="font-mono text-orange-300">{t.tool}</span>
                        <span className="text-slate-400 truncate">{t.summary}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-3 text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {toolResult.answer}
                </div>
                {toolResult.webSources.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] uppercase font-mono text-emerald-400">Grounded Web Sources</div>
                    <div className="flex flex-wrap gap-1.5">
                      {toolResult.webSources.map((s) => (
                        <a key={s.url} href={s.url} target="_blank" rel="noreferrer" className="text-[10px] px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 hover:underline">
                          {s.title || s.url}
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </Panel>

          <Panel className="xl:col-span-5 p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Plug className="h-4 w-4 text-sky-400" /> MCP Server Registry
            </h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiCall('/api/mcp-servers', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, ...mcpForm }) });
                  setMcpForm({ name: '', endpointUrl: '', authEnvVar: 'MCP_API_KEY' });
                  notify('MCP server registered.', 'success');
                  await onRefresh();
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'Failed adding MCP server', 'error');
                }
              }}
              className="space-y-2"
            >
              <input required value={mcpForm.name} onChange={(e) => setMcpForm({ ...mcpForm, name: e.target.value })} className={inputCls} placeholder="Server Name (e.g. Linear / GitHub MCP)" />
              <input required value={mcpForm.endpointUrl} onChange={(e) => setMcpForm({ ...mcpForm, endpointUrl: e.target.value })} className={inputCls} placeholder="https://mcp.example.com/rpc" />
              <input value={mcpForm.authEnvVar} onChange={(e) => setMcpForm({ ...mcpForm, authEnvVar: e.target.value })} className={`${inputCls} font-mono`} placeholder="Server Env Secret Name (e.g. MCP_API_KEY)" />
              <button type="submit" className={btnSecondaryCls}>+ Register HTTPS MCP Server</button>
            </form>
            <div className="space-y-2 pt-2">
              {mcpList.map((m) => (
                <div key={m.id} className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white truncate">{m.name}</span>
                    <StatusBadge status={m.status} />
                  </div>
                  <div className="font-mono text-[10px] text-slate-500 truncate">{m.endpointUrl} · {m.discoveredTools?.length ?? 0} tool(s)</div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await apiCall(`/api/mcp-servers/${m.id}/probe`, { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId }) });
                        notify(r.message, r.ok ? 'success' : 'error');
                        await onRefresh();
                      }}
                      className="text-[10px] text-sky-400 hover:underline cursor-pointer"
                    >
                      Probe tools/list
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiCall(`/api/mcp-servers/${m.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                        await onRefresh();
                      }}
                      className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
              {mcpList.length === 0 && <div className="text-[11px] text-slate-500">No external MCP servers connected yet. Built-in workspace tools are always active.</div>}
            </div>
          </Panel>
        </div>
      )}

      {/* 2. STREAMING RAG + PDF/DOCX/URL INGESTION */}
      {tab === 'rag' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <Panel className="xl:col-span-7 p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-orange-400" /> SSE Streaming RAG + Rerank + Faithfulness Audit
            </h3>
            <div className="flex flex-wrap gap-3 text-[11px] text-slate-300">
              <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={useHyde} onChange={(e) => setUseHyde(e.target.checked)} /> HyDE Query Expansion</label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={useRerank} onChange={(e) => setUseRerank(e.target.checked)} /> Neural / LLM Reranker</label>
            </div>
            <div className="flex gap-2">
              <input value={ragQuery} onChange={(e) => setRagQuery(e.target.value)} className={inputCls} placeholder="Ask a question grounded in your PDF/DOCX/SOP/URL Knowledge Base…" />
              <button type="button" onClick={runStreamingRag} disabled={streaming} className={btnPrimaryCls}>
                {streaming ? 'Streaming…' : 'Stream Answer'}
              </button>
            </div>
            {(streamText || streaming) && (
              <div className="rounded-xl bg-[#070b15] border border-slate-800 p-3 text-xs text-slate-200 whitespace-pre-wrap leading-relaxed min-h-[110px]">
                {streamText || 'Retrieving & ranking passages…'}
              </div>
            )}
            {streamMeta && (
              <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
                <span className="text-slate-400">{streamMeta.providerName} · {streamMeta.model} · {streamMeta.latencyMs}ms</span>
                <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300">rerank: {streamMeta.rerankerUsed}</span>
                {streamMeta.faithfulness && (
                  <span className={`px-2 py-0.5 rounded ${streamMeta.faithfulness.grounded ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>
                    {streamMeta.faithfulness.scorePct === null ? 'not checked' : `AI check ${streamMeta.faithfulness.scorePct}%`} · {streamMeta.faithfulness.note}
                  </span>
                )}
              </div>
            )}
            {streamCitations.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {streamCitations.map((c) => (
                  <div key={c.citationId} className="rounded-lg bg-[#070b15] border border-slate-800 px-2.5 py-1.5 text-[10px]">
                    <span className="font-mono text-orange-400 mr-1">[{c.citationId}]</span>
                    <span className="text-white font-semibold">{c.documentTitle}</span>
                    <span className="text-slate-500 ml-1">({Math.round(c.score * 100)}%)</span>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel className="xl:col-span-5 p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <FileUp className="h-4 w-4 text-sky-400" /> Ingest PDF, DOCX, Markdown &amp; Web URLs
            </h3>
            <select value={uploadScope} onChange={(e) => setUploadScope(e.target.value)} className={inputCls}>
              {['Company Policies', 'SOPs', 'Finance Rules', 'Sales Playbooks', 'Research', 'Technical Docs', 'Client Guides'].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <label className="block rounded-xl border border-dashed border-slate-700 bg-[#070b15] p-4 text-center text-xs text-slate-400 cursor-pointer hover:border-orange-500/50">
              {ingesting ? 'Parsing & indexing into pgvector…' : 'Upload .pdf, .docx, .md, .txt, or .csv'}
              <input
                type="file"
                accept=".pdf,.docx,.md,.txt,.csv,.json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setIngesting(true);
                  try {
                    const b64 = await fileToBase64(file);
                    const res = await apiCall('/api/knowledge/upload-file', {
                      method: 'POST',
                      body: JSON.stringify({
                        workspaceId: data.activeWorkspaceId,
                        filename: file.name,
                        mimeType: file.type,
                        base64Data: b64,
                        scope: uploadScope,
                      }),
                    });
                    notify(`Indexed "${res.title}" (${res.chunkCount} chunks via ${res.parser}).`, 'success');
                    await onRefresh();
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'File upload failed', 'error');
                  } finally {
                    setIngesting(false);
                    e.target.value = '';
                  }
                }}
              />
            </label>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!crawlUrl.trim()) return;
                setIngesting(true);
                try {
                  const res = await apiCall('/api/knowledge/ingest-url', {
                    method: 'POST',
                    body: JSON.stringify({ workspaceId: data.activeWorkspaceId, url: crawlUrl, scope: uploadScope }),
                  });
                  setCrawlUrl('');
                  notify(`Crawled "${res.title}" (${res.chunkCount} chunks).`, 'success');
                  await onRefresh();
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'URL crawl failed', 'error');
                } finally {
                  setIngesting(false);
                }
              }}
              className="flex gap-2"
            >
              <input value={crawlUrl} onChange={(e) => setCrawlUrl(e.target.value)} className={inputCls} placeholder="https://docs.example.com/guide" />
              <button type="submit" disabled={ingesting} className={btnSecondaryCls}>Crawl</button>
            </form>
          </Panel>
        </div>
      )}

      {/* 3. MULTIMODAL, VOICE, VIDEO & MUSIC STUDIO */}
      {tab === 'multimodal' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Panel className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><ScanText className="h-4 w-4 text-orange-400" /> Vision OCR (Invoices, Receipts, Contracts)</h3>
              <label className="inline-flex items-center gap-1.5 text-[10px] text-slate-300 cursor-pointer">
                <input type="checkbox" checked={ocrPreferOpenSource} onChange={(e) => setOcrPreferOpenSource(e.target.checked)} />
                Prefer Open-Source Vision
              </label>
            </div>
            <select value={ocrMode} onChange={(e) => setOcrMode(e.target.value as typeof ocrMode)} className={inputCls}>
              <option value="invoice">Invoice → Structured JSON</option>
              <option value="receipt">Receipt → Expense JSON</option>
              <option value="contract">Contract → Terms &amp; Risks JSON</option>
              <option value="general">General Document OCR</option>
            </select>
            <label className="block rounded-xl border border-dashed border-slate-700 bg-[#070b15] p-3 text-center text-xs text-slate-400 cursor-pointer hover:border-orange-500/40">
              {mediaBusy === 'ocr' ? 'Extracting structured data…' : 'Upload PNG, JPG, WEBP, or PDF (Gemini or Ollama Vision)'}
              <input
                type="file"
                accept="image/*,application/pdf"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setMediaBusy('ocr');
                  try {
                    const b64 = await fileToBase64(file);
                    const res = await apiCall('/api/media/ocr', {
                      method: 'POST',
                      body: JSON.stringify({
                        workspaceId: data.activeWorkspaceId,
                        title: file.name,
                        mimeType: file.type,
                        base64Data: b64,
                        extractMode: ocrMode,
                        preferOpenSource: ocrPreferOpenSource,
                      }),
                    });
                    setOcrOut({ extractedText: res.extractedText, structured: res.structured, provider: res.provider, model: res.model });
                    notify(`OCR complete via ${res.provider}.`, 'success');
                    await onRefresh();
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'OCR failed', 'error');
                  } finally {
                    setMediaBusy(null);
                  }
                }}
              />
            </label>
            {ocrOut && (
              <div className="space-y-2">
                {ocrOut.provider && <div className="text-[10px] font-mono text-slate-400">{ocrOut.provider} · {ocrOut.model}</div>}
                <pre className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-[10px] font-mono text-emerald-300 overflow-x-auto max-h-44">{JSON.stringify(ocrOut.structured ?? ocrOut.extractedText, null, 2)}</pre>
                {ocrOut.structured && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={mediaBusy === 'ocr-invoice'} onClick={() => convertOcrToRecord('invoice')} className={btnSecondaryCls}>→ Draft Invoice</button>
                    <button type="button" disabled={mediaBusy === 'ocr-contract'} onClick={() => convertOcrToRecord('contract')} className={btnSecondaryCls}>→ Draft Contract</button>
                    <button type="button" disabled={mediaBusy === 'ocr-knowledge'} onClick={() => convertOcrToRecord('knowledge')} className={btnSecondaryCls}>→ Save to KB</button>
                  </div>
                )}
              </div>
            )}
          </Panel>

          <Panel className="p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><Mic className="h-4 w-4 text-emerald-400" /> Live Mic &amp; Meeting Transcription</h3>
            <NotSetUp ready={data.serverTools.transcribe} setting="GEMINI_API_KEY or WHISPER_BASE_URL" />
            <div className="flex flex-wrap gap-2">
              {!recording ? (
                <button type="button" onClick={startMicRecording} disabled={mediaBusy === 'stt' || !data.serverTools.transcribe} className={btnPrimaryCls}>
                  <Mic className="h-3.5 w-3.5" /> Record Live Voice Note
                </button>
              ) : (
                <button type="button" onClick={stopMicRecording} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer animate-pulse">
                  <Square className="h-3.5 w-3.5" /> Stop &amp; Transcribe
                </button>
              )}
              {transcriptOut && (
                <button type="button" onClick={() => { void copyText(transcriptOut).then((ok) => (ok ? notify('Transcript copied.', 'success') : notify('Your browser does not allow copying. Select the text and copy it yourself.', 'error'))); }} className={btnSecondaryCls}>
                  <Copy className="h-3.5 w-3.5" /> Copy
                </button>
              )}
            </div>
            <label className="block rounded-xl border border-dashed border-slate-700 bg-[#070b15] p-3 text-center text-xs text-slate-400 cursor-pointer hover:border-emerald-500/40">
              {mediaBusy === 'stt' ? 'Transcribing audio…' : 'Or upload MP3, WAV, M4A, WEBM (Gemini Transcribe / Whisper)'}
              <input
                type="file"
                disabled={!data.serverTools.transcribe}
                accept="audio/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setMediaBusy('stt');
                  try {
                    const b64 = await fileToBase64(file);
                    const res = await apiCall('/api/media/transcribe', {
                      method: 'POST',
                      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: file.name, mimeType: file.type, base64Data: b64 }),
                    });
                    setTranscriptOut(res.text);
                    notify(`Transcribed via ${res.provider}.`, 'success');
                    await onRefresh();
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Transcription failed', 'error');
                  } finally {
                    setMediaBusy(null);
                  }
                }}
              />
            </label>
            {transcriptOut && <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-xs text-slate-200 max-h-40 overflow-y-auto whitespace-pre-wrap">{transcriptOut}</div>}
          </Panel>

          <Panel className="p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><Volume2 className="h-4 w-4 text-sky-400" /> Executive Voice Briefing (TTS)</h3>
            <NotSetUp ready={data.serverTools.speech} setting="GEMINI_API_KEY or TTS_BASE_URL" />
            <textarea rows={2} value={ttsText} placeholder="Example: Good morning. MULTIVERSE ADVANCE systems, PostgreSQL ledger, and Hybrid RAG indexes are operating normally." onChange={(e) => setTtsText(e.target.value)} className={inputCls} />
            <div className="flex gap-2">
              <select value={ttsVoice} onChange={(e) => setTtsVoice(e.target.value)} className={inputCls}>
                {['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'].map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
              <button
                type="button"
                disabled={mediaBusy === 'tts' || !data.serverTools.speech}
                onClick={async () => {
                  setMediaBusy('tts');
                  try {
                    const res = await apiCall('/api/media/tts', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, text: ttsText, voice: ttsVoice }) });
                    setTtsAudioUrl(`data:${res.mimeType};base64,${res.base64Audio}`);
                    notify(`Synthesized via ${res.provider}.`, 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'TTS failed', 'error');
                  } finally {
                    setMediaBusy(null);
                  }
                }}
                className={btnPrimaryCls}
              >
                {mediaBusy === 'tts' ? 'Synthesizing…' : 'Speak'}
              </button>
            </div>
            {ttsAudioUrl && <audio controls src={ttsAudioUrl} className="w-full h-9" />}
          </Panel>

          {LABS_ENABLED && (
          <Panel className="p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><Radio className="h-4 w-4 text-amber-400" /> Dual-Speaker Podcast Briefing</h3>
            <textarea rows={3} value={podcastScript} placeholder="Example: Alex: Welcome to your MULTIVERSE ADVANCE executive briefing. Sam: All 18 departments are online with pgvector hybrid retrieval and automated…" onChange={(e) => setPodcastScript(e.target.value)} className={inputCls} />
            <button
              type="button"
              disabled={mediaBusy === 'podcast'}
              onClick={async () => {
                setMediaBusy('podcast');
                try {
                  const res = await apiCall('/api/media/podcast', {
                    method: 'POST',
                    body: JSON.stringify({ workspaceId: data.activeWorkspaceId, script: podcastScript, hostOneVoice: 'Puck', hostTwoVoice: 'Kore' }),
                  });
                  setPodcastAudioUrl(`data:${res.mimeType};base64,${res.base64Audio}`);
                  notify(`Generated ${res.linesCount}-line podcast via ${res.provider}.`, 'success');
                  await onRefresh();
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'Podcast synthesis failed', 'error');
                } finally {
                  setMediaBusy(null);
                }
              }}
              className={btnSecondaryCls}
            >
              {mediaBusy === 'podcast' ? 'Rendering Dialogue…' : 'Generate 2-Host Audio'}
            </button>
            {podcastAudioUrl && <audio controls src={podcastAudioUrl} className="w-full h-9" />}
          </Panel>
          )}

          <Panel className="p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><Languages className="h-4 w-4 text-indigo-400" /> Multilingual Voice Translator</h3>
            <textarea rows={2} value={translateText} placeholder="Example: Welcome to MULTIVERSE ADVANCE. Your workspace metrics are ready for review." onChange={(e) => setTranslateText(e.target.value)} className={inputCls} />
            <div className="flex gap-2">
              <select value={targetLang} onChange={(e) => setTargetLang(e.target.value)} className={inputCls}>
                {['French', 'Arabic', 'Spanish', 'German', 'Portuguese', 'Italian', 'Japanese', 'Chinese'].map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
              <button
                type="button"
                disabled={mediaBusy === 'translate' || !data.serverTools.speech}
                onClick={async () => {
                  setMediaBusy('translate');
                  try {
                    const res = await apiCall('/api/media/translate-speech', {
                      method: 'POST',
                      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, text: translateText, targetLanguage: targetLang, voice: ttsVoice }),
                    });
                    setTranslatedOut({ text: res.translatedText, audioUrl: `data:${res.mimeType};base64,${res.base64Audio}` });
                    notify(`Translated to ${targetLang} & synthesized.`, 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Translate & speak failed', 'error');
                  } finally {
                    setMediaBusy(null);
                  }
                }}
                className={btnPrimaryCls}
              >
                {mediaBusy === 'translate' ? 'Translating…' : 'Translate & Speak'}
              </button>
            </div>
            {translatedOut && (
              <div className="space-y-2 rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-xs text-slate-200">
                <div>{translatedOut.text}</div>
                <audio controls src={translatedOut.audioUrl} className="w-full h-9" />
              </div>
            )}
          </Panel>

          <Panel className="p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><ImageIcon className="h-4 w-4 text-purple-400" /> Make a picture</h3>
            <NotSetUp ready={data.serverTools.image} setting="IMAGE_GEN_BASE_URL" />
            <div className="flex gap-2">
              <input value={imgPrompt} onChange={(e) => setImgPrompt(e.target.value)} className={inputCls} placeholder="Minimal dark SaaS hero illustration…" />
              <button
                type="button"
                disabled={mediaBusy === 'img' || !data.serverTools.image}
                onClick={async () => {
                  setMediaBusy('img');
                  try {
                    const res = await apiCall('/api/media/generate-image', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, prompt: imgPrompt }) });
                    setGeneratedImgUrl(res.contentUrl);
                    notify('Image generated.', 'success');
                    await onRefresh();
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Image generation requires IMAGE_GEN_BASE_URL', 'error');
                  } finally {
                    setMediaBusy(null);
                  }
                }}
                className={btnSecondaryCls}
              >
                Generate
              </button>
            </div>
            {generatedImgUrl && <img src={generatedImgUrl} alt="Generated asset" className="rounded-xl border border-slate-800 max-h-52 object-contain" />}
          </Panel>

          <Panel className="p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><Film className="h-4 w-4 text-rose-400" /> Make a video</h3>
            <p className="text-[11px] text-slate-400">The storyboard is a written plan. It works with any connected AI model.</p>
            <NotSetUp ready={data.serverTools.video} setting="VIDEO_GEN_BASE_URL" />
            <select value={videoPlatform} onChange={(e) => setVideoPlatform(e.target.value)} className={inputCls}>
              {['Reels / Shorts / TikTok', 'LinkedIn Launch Video', 'YouTube Pre-Roll Ad', 'Product Hero Loop'].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <input value={videoPrompt} onChange={(e) => setVideoPrompt(e.target.value)} className={inputCls} placeholder="15s product launch reel showing AI command center…" />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={mediaBusy === 'storyboard'}
                onClick={async () => {
                  setMediaBusy('storyboard');
                  try {
                    const res = await apiCall('/api/media/storyboard', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, brief: videoPrompt, platform: videoPlatform }) });
                    setStoryboardOut(res.structured);
                    notify('Storyboard saved to Media Assets.', 'success');
                    await onRefresh();
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Storyboard failed', 'error');
                  } finally {
                    setMediaBusy(null);
                  }
                }}
                className={btnPrimaryCls}
              >
                {mediaBusy === 'storyboard' ? 'Planning…' : 'Build Storyboard'}
              </button>
              <button
                type="button"
                disabled={mediaBusy === 'video' || !data.serverTools.video}
                onClick={async () => {
                  setMediaBusy('video');
                  try {
                    const res = await apiCall('/api/media/generate-video', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, prompt: videoPrompt, durationSec: 5 }) });
                    setGeneratedVideoUrl(res.contentUrl);
                    notify('Video generated.', 'success');
                    await onRefresh();
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Requires VIDEO_GEN_BASE_URL', 'error');
                  } finally {
                    setMediaBusy(null);
                  }
                }}
                className={btnSecondaryCls}
              >
                {mediaBusy === 'video' ? 'Rendering…' : 'Make the video'}
              </button>
            </div>
            {generatedVideoUrl && <video controls src={generatedVideoUrl} className="w-full rounded-xl border border-slate-800 max-h-56" />}
            {storyboardOut && <pre className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-[10px] font-mono text-rose-200 overflow-x-auto max-h-44">{JSON.stringify(storyboardOut, null, 2)}</pre>}
          </Panel>

          <Panel className="p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><Music className="h-4 w-4 text-teal-400" /> Make music</h3>
            <p className="text-[11px] text-slate-400">The brief is a written plan. It works with any connected AI model.</p>
            <NotSetUp ready={data.serverTools.music} setting="MUSIC_GEN_BASE_URL" />
            <input value={musicPrompt} onChange={(e) => setMusicPrompt(e.target.value)} className={inputCls} placeholder="Upbeat modern synth corporate launch intro, 118 BPM…" />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={mediaBusy === 'jingle'}
                onClick={async () => {
                  setMediaBusy('jingle');
                  try {
                    const res = await apiCall('/api/media/jingle-script', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, brief: musicPrompt }) });
                    setJingleOut(res.structured);
                    notify('Soundtrack brief created.', 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Soundtrack brief failed', 'error');
                  } finally {
                    setMediaBusy(null);
                  }
                }}
                className={btnPrimaryCls}
              >
                {mediaBusy === 'jingle' ? 'Composing…' : 'Soundtrack Brief'}
              </button>
              <button
                type="button"
                disabled={mediaBusy === 'music' || !data.serverTools.music}
                onClick={async () => {
                  setMediaBusy('music');
                  try {
                    const res = await apiCall('/api/media/generate-music', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, prompt: musicPrompt, durationSec: 15 }) });
                    setGeneratedMusicUrl(res.contentUrl);
                    notify('Music track generated.', 'success');
                    await onRefresh();
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Requires MUSIC_GEN_BASE_URL', 'error');
                  } finally {
                    setMediaBusy(null);
                  }
                }}
                className={btnSecondaryCls}
              >
                {mediaBusy === 'music' ? 'Rendering…' : 'Make the music'}
              </button>
            </div>
            {generatedMusicUrl && <audio controls src={generatedMusicUrl} className="w-full h-9" />}
            {jingleOut && <pre className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-[10px] font-mono text-teal-200 overflow-x-auto max-h-44">{JSON.stringify(jingleOut, null, 2)}</pre>}
          </Panel>

          <Panel className="lg:col-span-2 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><PhoneCall className="h-4 w-4 text-emerald-400" /> Talk to the AI operator</h3>
              <div className="flex gap-2">
                {!voiceCallActive ? (
                  <button type="button" disabled={mediaBusy === 'voice-call' || !data.serverTools.transcribe} onClick={startVoiceCallTurn} className={btnPrimaryCls}>
                    <PhoneCall className="h-3.5 w-3.5" /> {mediaBusy === 'voice-call' ? 'Thinking & Speaking…' : 'Speak Command'}
                  </button>
                ) : (
                  <button type="button" onClick={stopVoiceCallTurn} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer animate-pulse">
                    <Square className="h-3.5 w-3.5" /> Send &amp; Reply
                  </button>
                )}
                <button type="button" onClick={() => { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); setVoiceLog([]); }} className={btnSecondaryCls}>
                  Clear / Stop Audio
                </button>
              </div>
            </div>
            <p className="text-[11px] text-slate-400">Speak to the AI operator. It can look up your ledger, clients, tickets, campaigns and documents, and answers aloud with the server voice or your browser voice.</p>
            {voiceLog.length > 0 && (
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {voiceLog.map((entry, idx) => (
                  <div key={idx} className={`rounded-xl border p-2.5 text-xs ${entry.role === 'user' ? 'bg-slate-900/70 border-slate-700 text-white' : 'bg-[#070b15] border-emerald-500/30 text-emerald-100'}`}>
                    <div className="text-[10px] font-mono text-slate-400 mb-0.5 uppercase">{entry.role === 'user' ? 'You' : 'AI Operator'} {entry.meta ? `· ${entry.meta}` : ''}</div>
                    <div className="whitespace-pre-wrap">{entry.text}</div>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel className="lg:col-span-2 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-white">Saved files and results ({mediaList.length})</h3>
              <div className="flex flex-wrap gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-500 absolute left-2.5 top-2.5" />
                  <input value={mediaSearch} onChange={(e) => setMediaSearch(e.target.value)} className={`${inputCls} pl-8 max-w-[180px]`} placeholder="Search assets…" />
                </div>
                <select value={mediaTypeFilter} onChange={(e) => setMediaTypeFilter(e.target.value)} className={`${inputCls} max-w-[150px]`}>
                  <option value="all">All Types</option>
                  <option value="ocr_extract">OCR Extracts</option>
                  <option value="transcript">Transcripts</option>
                  <option value="audio_tts">Speech</option>
                  <option value="image">Images</option>
                  <option value="video">Videos</option>
                  <option value="music">Music</option>
                  <option value="video_plan">Storyboards</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 max-h-80 overflow-y-auto">
              {mediaList
                .filter((m) => mediaTypeFilter === 'all' || m.mediaType === mediaTypeFilter)
                .filter((m) => !mediaSearch.trim() || `${m.title} ${m.prompt} ${m.provider} ${m.extractedText}`.toLowerCase().includes(mediaSearch.toLowerCase()))
                .map((m) => {
                  const textPayload = m.structuredJson ? JSON.stringify(m.structuredJson, null, 2) : (m.extractedText || m.prompt || m.contentUrl);
                  return (
                    <div key={m.id} className="rounded-xl bg-[#070b15] border border-slate-800 p-3 text-xs space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">{m.title}</div>
                          <div className="font-mono text-[10px] text-slate-500">{m.mediaType} · {m.provider}</div>
                        </div>
                        <button aria-label="Delete" type="button" onClick={async () => { await apiCall(`/api/media-assets/${m.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' }); notify('Asset deleted.', 'info'); await onRefresh(); }} className="text-slate-500 hover:text-rose-400 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                      {m.fileBytes ? <StoredFile id={m.id} workspaceId={data.activeWorkspaceId} title={m.title} mimeType={m.mimeType} bytes={m.fileBytes} /> : null}
                      {m.contentUrl && m.mediaType === 'image' && <img src={m.contentUrl} alt={m.title} className="rounded-lg max-h-24 object-contain" />}
                      {textPayload && <div className="text-[10px] text-slate-400 line-clamp-3 font-mono whitespace-pre-wrap">{textPayload.slice(0, 220)}</div>}
                      <div className="flex gap-3 pt-1">
                        {textPayload && <button type="button" onClick={() => { void copyText(textPayload).then((ok) => (ok ? notify('Copied asset output.', 'success') : notify('Your browser does not allow copying. Select the text and copy it yourself.', 'error'))); }} className="text-[10px] text-sky-400 hover:underline cursor-pointer">Copy</button>}
                        {textPayload && (
                          <button
                            type="button"
                            onClick={() => {
                              const blob = new Blob([textPayload], { type: m.structuredJson ? 'application/json' : 'text/plain' });
                              const u = URL.createObjectURL(blob);
                              const a = document.createElement('a'); a.href = u; a.download = `${m.id}.${m.structuredJson ? 'json' : 'txt'}`; a.click();
                              URL.revokeObjectURL(u);
                            }}
                            className="text-[10px] text-emerald-400 hover:underline cursor-pointer"
                          >
                            Export
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              {mediaList.length === 0 && <div className="text-[11px] text-slate-500">Nothing saved yet. Pictures, sound, transcripts and storyboards you make appear here.</div>}
            </div>
          </Panel>
        </div>
      )}

      {/* 3a. EXTRACT, GRAPH, MEET, 3D & TABULAR LAB */}
      {tab === 'extract' && (
        <Wave3LabsTab data={data} onRefresh={onRefresh} apiCall={apiCall} notify={notify} />
      )}

      {/* 3a-bis. 2027 FRONTIER LAB (DEEP RESEARCH, WEBGPU EDGE, SOVEREIGN STACK, UI-TARS, MEDIA EDIT) */}
      {tab === 'frontier' && (
        <Wave4FrontierTab data={data} onRefresh={onRefresh} apiCall={apiCall} notify={notify} />
      )}

      {/* 3a-ter. 2028 SWARM, EPISODIC MEMORY, GRAPHRAG, NL2SQL & OBSERVABILITY */}
      {tab === 'autonomous2028' && (
        <Wave5AutonomousTab data={data} apiCall={apiCall} notify={notify} />
      )}

      {/* 3b. OPEN-SOURCE MODEL HUB & ROUTING PREVIEW */}
      {tab === 'catalog' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <Panel className="xl:col-span-7 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><Layers className="h-4 w-4 text-orange-400" /> Which AI provider is tried first</h3>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await apiCall('/api/ai-providers/sync-all', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId }) });
                      setSyncResults(res.results ?? []);
                      notify(`Synced ${res.synced} provider(s).`, 'success');
                      await onRefresh();
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Provider sync failed', 'error');
                    }
                  }}
                  className={btnSecondaryCls}
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Sync All Providers
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <select value={routeTier} onChange={(e) => setRouteTier(e.target.value as typeof routeTier)} className={`${inputCls} max-w-[190px]`}>
                  {['fast', 'balanced', 'deep', 'local', 'vision', 'tools'].map((t) => (
                    <option key={t} value={t}>Tier: {t.toUpperCase()}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await apiCall('/api/routing/preview', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, tier: routeTier }) });
                      setRouteChain(res.chain ?? []);
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Preview failed', 'error');
                    }
                  }}
                  className={btnPrimaryCls}
                >
                  Preview Chain
                </button>
              </div>
              {routeChain.length > 0 && (
                <div className="space-y-1.5">
                  {routeChain.map((item) => (
                    <div key={item.order} className="rounded-lg bg-[#070b15] border border-slate-800 px-3 py-2 text-xs flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">#{item.order} {item.name} <span className="text-[10px] font-mono text-slate-400">({item.chatModel})</span></span>
                      <span className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded ${item.role === 'primary' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-sky-500/15 text-sky-300'}`}>{item.role}</span>
                    </div>
                  ))}
                </div>
              )}
              {syncResults.length > 0 && (
                <div className="space-y-1 pt-2 border-t border-slate-800">
                  {syncResults.map((r) => (
                    <div key={r.id} className="text-[11px] flex items-center justify-between gap-2 text-slate-300">
                      <span>{r.name} · {r.modelsFound} model(s)</span>
                      <span className="font-mono text-[10px]">{r.status}{r.latencyMs != null ? ` · ${r.latencyMs}ms` : ''}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel className="xl:col-span-5 p-4 space-y-2 text-xs">
              <h3 className="font-display text-sm font-bold text-white">Multimodal &amp; Open-Source Stack</h3>
              <p className="text-slate-400">A catalogue, not a list of working models. A model works only after you connect a server or key that offers it, and a test call answered.</p>
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                {['OLLAMA_BASE_URL', 'OPENAI_COMPAT_API_KEY', 'WHISPER_BASE_URL', 'TTS_BASE_URL', 'IMAGE_GEN_BASE_URL', 'IMAGE_EDIT_BASE_URL', 'VIDEO_GEN_BASE_URL', 'MUSIC_GEN_BASE_URL', 'THREE_D_GEN_BASE_URL', 'GEMINI_API_KEY'].map((k) => {
                  const active = Boolean(envFlags[k]);
                  return (
                    <div key={k} className={`rounded-lg border px-2 py-1.5 truncate ${active ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-[#070b15] border-slate-800 text-slate-400'}`}>
                      {active ? '● ' : '○ '}{k}
                    </div>
                  );
                })}
              </div>
            </Panel>
          </div>

          <Panel className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-white">Model catalogue ({catalogModels.length})</h3>
              <div className="flex flex-wrap gap-1">
                {['all', ...new Set(catalogModels.map((m) => m.modality))].map((mod) => (
                  <button
                    key={mod}
                    type="button"
                    onClick={() => setCatalogFilter(mod)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-semibold uppercase cursor-pointer ${
                      catalogFilter === mod ? 'bg-orange-500 text-white' : 'bg-[#070b15] border border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    {mod}
                  </button>
                ))}
              </div>
            </div>
            {catalogLoading ? (
              <div className="text-xs text-slate-400">Loading model registry…</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                {catalogModels
                  .filter((m) => catalogFilter === 'all' || m.modality === catalogFilter)
                  .map((m) => (
                    <div key={m.id} className="rounded-xl bg-[#070b15] border border-slate-800 p-3 space-y-1.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-white">{m.name}</div>
                          <div className="font-mono text-[10px] text-slate-400">{m.id}</div>
                        </div>
                        <span className={`shrink-0 px-1.5 py-0.5 rounded text-[9px] font-mono uppercase ${m.configured ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
                          {m.configured ? 'Ready' : 'Not connected'}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1 text-[9px] font-mono">
                        <span className="px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-300 uppercase">{m.modality}</span>
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300">{m.openSource ? `OSS · ${m.license}` : 'Managed'}</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">{m.contextOrSpecs}</span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">{m.notes}</p>
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <div className="text-[10px] font-mono text-slate-500 truncate">{m.recommendedRuntime} · <span className="text-slate-300">{m.envVarHint}</span></div>
                        {m.envVarHint === 'OLLAMA_BASE_URL' && m.openSource && (
                          <button
                            type="button"
                            disabled={pullBusyModel === m.id || !data.serverTools.ollama}
                            onClick={async () => {
                              setPullBusyModel(m.id);
                              try {
                                const r = await apiCall('/api/ai-providers/ollama-pull', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, model: m.id }) });
                                notify(`Ollama pulled ${r.model} (${r.status}).`, 'success');
                              } catch (err) {
                                notify(err instanceof Error ? err.message : 'Requires OLLAMA_BASE_URL', 'error');
                              } finally {
                                setPullBusyModel(null);
                              }
                            }}
                            className="shrink-0 text-[10px] text-orange-400 hover:underline font-semibold cursor-pointer"
                          >
                            {pullBusyModel === m.id ? 'Pulling…' : 'Pull'}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </Panel>
        </div>
      )}

      {/* 3c. MULTI-MODEL CONSENSUS ARENA, CASHFLOW FORECAST, SAFETY GUARD & KB DEDUP */}
      {tab === 'arena' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <Panel className="xl:col-span-7 p-4 space-y-3">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><Scale className="h-4 w-4 text-orange-400" /> Ask several AI models at once</h3>
              <p className="text-[11px] text-slate-400">Runs your prompt simultaneously across up to 3 active providers, measures cross-model agreement %, and synthesizes the strongest answer.</p>
              <textarea rows={2} value={consensusPrompt} placeholder="Example: Should we prioritize enterprise retention or outbound acquisition next quarter? Give 3 actionable points." onChange={(e) => setConsensusPrompt(e.target.value)} className={inputCls} />
              <button
                type="button"
                disabled={consensusBusy}
                onClick={async () => {
                  setConsensusBusy(true);
                  try {
                    const res = await apiCall('/api/ai/consensus', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, prompt: consensusPrompt }) });
                    setConsensusOut(res);
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Consensus run failed', 'error');
                  } finally {
                    setConsensusBusy(false);
                  }
                }}
                className={btnPrimaryCls}
              >
                {consensusBusy ? 'Querying Models…' : 'Run Consensus'}
              </button>
              {consensusOut && (
                <div className="space-y-3 pt-2 border-t border-slate-800 text-xs">
                  <div className="flex flex-wrap gap-2 text-[10px] font-mono">
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">Agreement: {consensusOut.agreementPct}%</span>
                    <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300">{consensusOut.succeededCount}/{consensusOut.modelsQueried} succeeded</span>
                    {consensusOut.sharedTerms.length > 0 && <span className="text-slate-400">Shared: {consensusOut.sharedTerms.slice(0, 6).join(', ')}</span>}
                  </div>
                  <div className="rounded-xl bg-[#070b15] border border-orange-500/30 p-3 text-slate-100 whitespace-pre-wrap">{consensusOut.synthesis}</div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {consensusOut.runs.map((r) => (
                      <div key={r.id} className="rounded-lg bg-[#070b15] border border-slate-800 p-2.5 space-y-1">
                        <div className="flex justify-between font-mono text-[10px]"><span className="text-white font-semibold">{r.name} ({r.model})</span><span className="text-slate-400">{r.latencyMs}ms</span></div>
                        <div className="text-[11px] text-slate-300 whitespace-pre-wrap max-h-32 overflow-y-auto">{r.ok ? r.answer : `Error: ${r.error}`}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Panel>

            <Panel className="xl:col-span-5 p-4 space-y-3">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><TrendingUp className="h-4 w-4 text-emerald-400" /> Cash flow trend line</h3>
              <p className="text-[11px] text-slate-400">A straight line through your past months, continued forward. An estimate, not a promise.</p>
              <div className="flex gap-2">
                <select value={forecastHorizon} onChange={(e) => setForecastHorizon(Number(e.target.value))} className={`${inputCls} max-w-[160px]`}>
                  <option value={3}>Next 3 Months</option>
                  <option value={6}>Next 6 Months</option>
                  <option value={12}>Next 12 Months</option>
                </select>
                <button
                  type="button"
                  disabled={forecastBusy}
                  onClick={async () => {
                    setForecastBusy(true);
                    try {
                      const res = await apiCall('/api/analytics/forecast', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, horizonMonths: forecastHorizon }) });
                      setForecastOut(res);
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Forecast failed', 'error');
                    } finally {
                      setForecastBusy(false);
                    }
                  }}
                  className={btnPrimaryCls}
                >
                  {forecastBusy ? 'Forecasting…' : 'Forecast'}
                </button>
              </div>
              {forecastOut && (
                <div className="space-y-2 text-xs">
                  <div className="flex flex-wrap gap-2 font-mono text-[10px]">
                    <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300">{forecastOut.observedMonths} observed mo</span>
                    <span className={`px-2 py-0.5 rounded ${forecastOut.netForecast.trend === 'growing' ? 'bg-emerald-500/15 text-emerald-300' : forecastOut.netForecast.trend === 'declining' ? 'bg-rose-500/15 text-rose-300' : 'bg-slate-800 text-slate-300'}`}>
                      {forecastOut.netForecast.trend.toUpperCase()} (${forecastOut.netForecast.slopePerMonth}/mo)
                    </span>
                  </div>
                  <div className="space-y-1">
                    {forecastOut.netForecast.forecast.map((pt) => (
                      <div key={pt.period} className="rounded-lg bg-[#070b15] border border-slate-800 px-2.5 py-1.5 font-mono text-[11px] flex justify-between gap-2">
                        <span className="text-slate-300">{pt.period}</span>
                        <span className="text-emerald-400">${pt.projected.toLocaleString()}</span>
                        <span className="text-slate-500 text-[10px]">[${pt.low.toLocaleString()} – ${pt.high.toLocaleString()}]</span>
                      </div>
                    ))}
                  </div>
                  <div className="rounded-lg bg-[#070b15] border border-slate-800 p-2.5 text-[11px] text-slate-300">{forecastOut.commentary}</div>
                </div>
              )}
            </Panel>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <Panel className="p-4 space-y-3">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-amber-400" /> Safety &amp; Brand Moderation</h3>
              <textarea rows={2} value={modText} onChange={(e) => setModText(e.target.value)} className={inputCls} placeholder="Paste social draft, email, or user input to screen for safety, PII, and prompt injection…" />
              <button
                type="button"
                disabled={modBusy || !modText.trim()}
                onClick={async () => {
                  setModBusy(true);
                  try {
                    const res = await apiCall('/api/guardrails/moderate', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, text: modText }) });
                    setModOut(res);
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Moderation failed', 'error');
                  } finally {
                    setModBusy(false);
                  }
                }}
                className={btnSecondaryCls}
              >
                {modBusy ? 'Scanning…' : 'Moderate Text'}
              </button>
              {modOut && (
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-3 text-xs space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={modOut.verdict} />
                    <span className="font-mono text-emerald-300">{modOut.safetyScore === null ? 'No safety score' : `Safety ${modOut.safetyScore}/100 (AI opinion)`}</span>
                    <span className="font-mono text-[10px] text-slate-400">PII redacted: {modOut.piiRedactedCount} · Injection: {modOut.injectionRiskScore} · {modOut.model}</span>
                  </div>
                  <div className="text-slate-300">{modOut.summary}</div>
                  {modOut.recommendedEdit && <div className="text-amber-300 text-[11px]">Suggested edit: {modOut.recommendedEdit}</div>}
                </div>
              )}
            </Panel>

            <Panel className="p-4 space-y-3">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><Sparkles className="h-4 w-4 text-sky-400" /> pgvector Duplicate &amp; Conflict Detector</h3>
              <p className="text-[11px] text-slate-400">Scans all indexed company Knowledge Base embeddings in PostgreSQL to catch overlapping or contradictory SOPs (&ge;88% cosine similarity).</p>
              <button
                type="button"
                disabled={dedupBusy}
                onClick={async () => {
                  setDedupBusy(true);
                  try {
                    const res = await apiCall('/api/knowledge/detect-conflicts', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, threshold: 0.88 }) });
                    setDedupOut(res);
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Scan failed', 'error');
                  } finally {
                    setDedupBusy(false);
                  }
                }}
                className={btnSecondaryCls}
              >
                {dedupBusy ? 'Scanning pgvector…' : 'Scan KB for Duplicates'}
              </button>
              {dedupOut && (
                <div className="space-y-1.5 text-xs">
                  {dedupOut.conflicts.length === 0 ? (
                    <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 p-2.5 text-emerald-300">Clean KB — zero duplicate pairs above {dedupOut.thresholdPct}% similarity.</div>
                  ) : (
                    dedupOut.conflicts.map((c, i) => (
                      <div key={i} className="rounded-lg bg-[#070b15] border border-amber-500/30 px-3 py-2 flex items-center justify-between gap-2">
                        <span className="text-slate-200 truncate">{c.titleA} &harr; {c.titleB}</span>
                        <span className="font-mono text-amber-300 shrink-0">{c.similarityPct}%</span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </Panel>
          </div>

          <Panel className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-emerald-400" /> Is this investment worth it? (IRR and NPV)
              </h3>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                Calculated from your numbers only
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Enter what you would pay and what you expect to get back each year. The result is only as good as those expectations.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">You pay now ($)</label>
                <input
                  type="number"
                  value={irrOutlay}
                  onChange={(e) => setIrrOutlay(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder="25000"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Yearly return you want (%)</label>
                <input
                  type="number"
                  value={irrDiscount}
                  onChange={(e) => setIrrDiscount(Number(e.target.value))}
                  placeholder="10"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">You expect back, year by year (with commas)</label>
                <input
                  type="text"
                  value={irrCashflows}
                  onChange={(e) => setIrrCashflows(e.target.value)}
                  placeholder="8000, 12000, 15000, 18000, 22000"
                  className={inputCls}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={irrBusy || !irrOutlay || !irrCashflows.trim()}
                onClick={async () => {
                  setIrrBusy(true);
                  try {
                    const cfs = irrCashflows.split(',').map((s) => s.trim()).filter(Boolean).map(Number);
                    const res = await apiCall('/api/analytics/financial-model', {
                      method: 'POST',
                      body: JSON.stringify({
                        workspaceId: data.activeWorkspaceId,
                        initialOutlay: Number(irrOutlay),
                        cashflows: cfs,
                        discountRate: irrDiscount / 100,
                      }),
                    });
                    setIrrOut(res);
                    notify(`Financial analysis complete: ${res.verdict} (IRR ${res.irrPercentage === null ? 'not defined' : `${res.irrPercentage}%`})`, 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Financial analysis failed', 'error');
                  } finally {
                    setIrrBusy(false);
                  }
                }}
                className={`${btnPrimaryCls} !bg-emerald-600 hover:!bg-emerald-500 text-white font-bold flex items-center gap-2`}
              >
                {irrBusy ? 'Calculating…' : 'Calculate'}
              </button>
            </div>

            {irrOut && (
              <div className="rounded-xl bg-[#070b15] border border-slate-800 p-3.5 space-y-3 animate-in fade-in">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`px-2.5 py-1 rounded-lg font-mono text-xs font-bold uppercase ${
                        irrOut.verdict === 'ACCEPT'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : irrOut.verdict === 'MARGINAL'
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      }`}
                    >
                      {irrOut.verdict}
                    </span>
                    <span className="text-xs text-slate-300">
                      Outlay: <strong className="text-white font-mono">${irrOut.initialOutlay.toLocaleString()}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-xs">
                    <span>IRR: <strong className="text-emerald-400 font-bold">{irrOut.irrPercentage !== null ? `${irrOut.irrPercentage}%` : 'N/A'}</strong></span>
                    <span>NPV: <strong className={irrOut.npv >= 0 ? 'text-emerald-400' : 'text-rose-400'}>${irrOut.npv.toLocaleString()}</strong></span>
                    <span>Payback: <strong className="text-sky-400">{irrOut.paybackPeriodYears !== null ? `${irrOut.paybackPeriodYears} yrs` : 'N/A'}</strong></span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center font-mono text-[11px] sm:grid-cols-5">
                  {irrOut.cashflows.map((cf, i) => (
                    <div key={i} className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                      <div className="text-[10px] uppercase text-slate-500">Year {i + 1}</div>
                      <div className="text-emerald-400 font-bold mt-0.5">${cf.toLocaleString()}</div>
                    </div>
                  ))}
                </div>

                <div className="p-2.5 rounded-lg bg-slate-900/60 border border-slate-800 text-xs text-slate-300">
                  <span className="font-bold text-slate-200">Result: </span>
                  {irrOut.recommendation}
                </div>
              </div>
            )}
          </Panel>
        </div>
      )}

      {/* 4. CALIBRATED DECISION SCORING */}
      {tab === 'scoring' && (
        <Panel className="p-4 space-y-3 max-w-3xl">
          <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><Gauge className="h-4 w-4 text-orange-400" /> AI score for one case</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select value={scoreType} onChange={(e) => setScoreType(e.target.value as typeof scoreType)} className={inputCls}>
              <option value="lead_score">Lead Conversion Score</option>
              <option value="invoice_fraud">Invoice Anomaly / Fraud Check</option>
              <option value="ticket_triage">Support Ticket Urgency Triage</option>
              <option value="deliverable_qa">AI Deliverable QA Gate</option>
            </select>
            <input value={scoreSubject} onChange={(e) => setScoreSubject(e.target.value)} className={inputCls} placeholder="Subject (e.g. Horizon Media Enterprise Deal)" />
          </div>
          <textarea rows={3} value={scoreDetails} onChange={(e) => setScoreDetails(e.target.value)} className={inputCls} placeholder="Paste lead notes, invoice fields, ticket text, or AI deliverable…" />
          <button
            type="button"
            disabled={scoring}
            onClick={async () => {
              setScoring(true);
              try {
                const res = await apiCall('/api/decisions/score', {
                  method: 'POST',
                  body: JSON.stringify({ workspaceId: data.activeWorkspaceId, decisionType: scoreType, subject: scoreSubject, details: scoreDetails }),
                });
                setScoreOut(res);
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Scoring failed', 'error');
              } finally {
                setScoring(false);
              }
            }}
            className={btnPrimaryCls}
          >
            {scoring ? 'Scoring…' : 'Run Calibrated Evaluation'}
          </button>
          {scoreOut && (
            <div className="rounded-xl bg-[#070b15] border border-slate-800 p-4 space-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-2xl font-bold text-emerald-400">{scoreOut.score}/100</span>
                <StatusBadge status={scoreOut.verdict} />
                <span className="font-mono text-slate-400">the AI says it is {Math.round(scoreOut.confidence * 100)}% sure · risk {scoreOut.riskLevel} · {scoreOut.model}</span>
              </div>
              <ul className="list-disc list-inside text-slate-300 space-y-0.5">
                {scoreOut.reasons.map((r, i) => <li key={i}>{r}</li>)}
              </ul>
              {scoreOut.nextAction && <div className="text-orange-300 font-semibold">Next Action: {scoreOut.nextAction}</div>}
            </div>
          )}
        </Panel>
      )}

      {/* 5. JOBS & WEBHOOKS */}
      {tab === 'jobs' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <Panel className="p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><Clock className="h-4 w-4 text-orange-400" /> Jobs that run on a schedule</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiCall('/api/jobs', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, ...jobForm }) });
                notify('Scheduled job created.', 'success');
                await onRefresh();
              }}
              className="grid grid-cols-1 sm:grid-cols-3 gap-2"
            >
              <input value={jobForm.name} onChange={(e) => setJobForm({ ...jobForm, name: e.target.value })} className={inputCls} placeholder="Job name" />
              <select value={jobForm.jobType} onChange={(e) => setJobForm({ ...jobForm, jobType: e.target.value })} className={inputCls}>
                <option value="overdue_invoice_scan">Overdue Invoice Scan</option>
                <option value="knowledge_sync_sops">Update the search index from your SOPs</option>
                <option value="workflow_rule_sweep">Workflow Rule Sweep</option>
                <option value="executive_briefing">Executive Briefing</option>
                <option value="rag_eval_health">Check the search index</option>
                <option value="webhook_dispatch">Webhook Dispatch</option>
              </select>
              <button type="submit" className={btnPrimaryCls}>+ Schedule ({jobForm.intervalMinutes}m)</button>
            </form>
            <div className="space-y-2">
              {jobs.map((j) => (
                <div key={j.id} className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">{j.name}</span>
                    <StatusBadge status={j.status} />
                  </div>
                  <div className="font-mono text-[10px] text-slate-500">{j.jobType} · every {j.intervalMinutes}m · retries {j.retryCount}/{j.maxRetries}</div>
                  {j.lastSummary && <div className="text-[11px] text-slate-300">{j.lastSummary}</div>}
                  <div className="flex gap-2 pt-1">
                    <button type="button" onClick={async () => { const r = await apiCall(`/api/jobs/${j.id}/run`, { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId }) }); notify(r.summary, r.status === 'succeeded' ? 'success' : 'error'); await onRefresh(); }} className="text-[10px] text-emerald-400 hover:underline cursor-pointer">Run Now</button>
                    {j.status === 'dead_letter' && <button type="button" onClick={async () => { await apiCall(`/api/jobs/${j.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, resetDeadLetter: true }) }); await onRefresh(); }} className="text-[10px] text-amber-400 hover:underline cursor-pointer">Reset DLQ</button>}
                    <button type="button" onClick={async () => { await apiCall(`/api/jobs/${j.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' }); await onRefresh(); }} className="text-[10px] text-rose-400 hover:underline cursor-pointer">Delete</button>
                  </div>
                </div>
              ))}
              {jobRuns.length > 0 && <div className="text-[10px] font-mono text-slate-500 pt-1">Recent runs: {jobRuns.slice(0, 3).map((r) => `${r.status} (${r.latencyMs}ms)`).join(' · ')}</div>}
            </div>
          </Panel>

          <Panel className="p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><Webhook className="h-4 w-4 text-sky-400" /> Two-Way HMAC Webhooks</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiCall('/api/webhooks', {
                  method: 'POST',
                  body: JSON.stringify({
                    workspaceId: data.activeWorkspaceId,
                    name: whForm.name,
                    direction: whForm.direction,
                    url: whForm.url,
                    events: whForm.events.split(',').map((s) => s.trim()).filter(Boolean),
                    signingKeyEnvVar: whForm.signingKeyEnvVar,
                  }),
                });
                setWhForm({ ...whForm, name: '', url: '' });
                notify('Webhook endpoint saved.', 'success');
                await onRefresh();
              }}
              className="space-y-2"
            >
              <div className="grid grid-cols-2 gap-2">
                <input required value={whForm.name} onChange={(e) => setWhForm({ ...whForm, name: e.target.value })} className={inputCls} placeholder="Slack / n8n / Stripe Hook" />
                <select value={whForm.direction} onChange={(e) => setWhForm({ ...whForm, direction: e.target.value })} className={inputCls}>
                  <option value="outbound">Outbound Signed</option>
                  <option value="inbound">Inbound Receiver</option>
                </select>
              </div>
              {whForm.direction === 'outbound' && <input required value={whForm.url} onChange={(e) => setWhForm({ ...whForm, url: e.target.value })} className={inputCls} placeholder="https://hooks.example.com/endpoint" />}
              <input value={whForm.events} onChange={(e) => setWhForm({ ...whForm, events: e.target.value })} className={`${inputCls} font-mono`} placeholder="invoice.overdue,task.completed" />
              <button type="submit" className={btnSecondaryCls}>+ Add Webhook</button>
            </form>
            <div className="space-y-2">
              {webhooks.map((w) => (
                <div key={w.id} className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-xs space-y-1">
                  <div className="flex justify-between gap-2"><span className="font-semibold text-white">{w.name} ({w.direction})</span><StatusBadge status={w.lastStatus} /></div>
                  <div className="font-mono text-[10px] text-slate-500 truncate">{w.direction === 'inbound' ? `/api/webhooks/inbound/${w.id}` : w.url}</div>
                  <div className="flex gap-2">
                    {w.direction === 'outbound' && <button type="button" onClick={async () => { const r = await apiCall(`/api/webhooks/${w.id}/test`, { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId }) }); notify(r.sent ? `The webhook accepted the test (${r.lastAnswer}).` : `The webhook did not accept the test: ${r.lastAnswer}`, r.sent ? 'success' : 'error'); await onRefresh(); }} className="text-[10px] text-sky-400 hover:underline cursor-pointer">Send Test</button>}
                    <button type="button" onClick={async () => { await apiCall(`/api/webhooks/${w.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' }); await onRefresh(); }} className="text-[10px] text-rose-400 hover:underline cursor-pointer">Delete</button>
                  </div>
                </div>
              ))}
              {deliveries.length > 0 && <div className="text-[10px] font-mono text-slate-500">Deliveries logged: {deliveries.length}</div>}
            </div>
          </Panel>
        </div>
      )}

      {/* 6. GUARDRAILS, RBAC & FINE-TUNING */}
      {tab === 'governance' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <Panel className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-emerald-400" /> AI Safety &amp; GDPR Guardrails</h3>
                <button
                  type="button"
                  onClick={async () => {
                    const bundle = await apiCall(`/api/compliance/export?workspaceId=${data.activeWorkspaceId}`);
                    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `gdpr-export-${data.activeWorkspaceId}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className={btnSecondaryCls}
                >
                  <Download className="h-3.5 w-3.5" /> GDPR Export
                </button>
              </div>
              {guardrails && (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {([
                    ['piiRedactionEnabled', 'PII & Secret Redaction'],
                    ['promptFirewallEnabled', 'Prompt-Injection Firewall'],
                    ['autoRoutingEnabled', 'Smart Cost/Latency Router'],
                    ['rerankingEnabled', 'Neural / LLM Reranking'],
                    ['hydeEnabled', 'HyDE Query Expansion'],
                    ['allowExternalWebSearch', 'Allow Web Grounding'],
                    ['allowMcpTools', 'Allow External MCP Tools'],
                    ['requireApprovalOnMutations', 'Approval Gate on Writes'],
                  ] as const).map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 rounded-lg bg-[#070b15] border border-slate-800 px-2.5 py-2 cursor-pointer">
                      <input type="checkbox" checked={Boolean(guardrails[key])} onChange={(e) => toggleGuardrail(key, e.target.checked)} />
                      <span className="text-slate-200">{label}</span>
                    </label>
                  ))}
                </div>
              )}
              <div className="pt-2 border-t border-slate-800 space-y-2">
                <div className="flex gap-2">
                  <input value={scanText} onChange={(e) => setScanText(e.target.value)} className={inputCls} placeholder="Test PII redaction / prompt-injection scanner…" />
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await apiCall('/api/guardrails/scan', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, text: scanText, redactEmails: true }) });
                      setScanOut(res);
                    }}
                    className={btnSecondaryCls}
                  >
                    Scan
                  </button>
                </div>
                {scanOut && (
                  <div className="text-[11px] rounded-lg bg-[#070b15] border border-slate-800 p-2.5 space-y-1">
                    <div className="flex items-center gap-2">
                      {scanOut.injection.level === 'safe' ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> : <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />}
                      <span className="font-mono text-white">Injection risk: {scanOut.injection.riskScore}/100 ({scanOut.injection.level}) · Redactions: {scanOut.pii.redactedCount}</span>
                    </div>
                    <div className="text-slate-400 font-mono truncate">{scanOut.pii.sanitizedText}</div>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={async () => {
                  await apiCall('/api/compliance/purge-logs', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId }) });
                  notify('Expired operational logs purged.', 'success');
                  await onRefresh();
                }}
                className="text-[11px] text-rose-400 hover:underline cursor-pointer"
              >
                Purge Logs Older Than {guardrails?.logRetentionDays ?? 90} Days
              </button>
            </Panel>

            <Panel className="p-4 space-y-3">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><Users className="h-4 w-4 text-sky-400" /> Team</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">People you invite can use the marketing side of this workspace with the role you choose. These company tools stay yours alone.</p>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await apiCall('/api/customer/team', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, ...memberForm }) });
                  setInviteLink({ email: memberForm.email, url: `${window.location.origin}/#invite=${res.inviteToken}` });
                  setMemberForm({ email: '', role: 'manager' });
                  await onRefresh();
                }}
                className="grid grid-cols-1 sm:grid-cols-3 gap-2"
              >
                <input required type="email" aria-label="Email of the person" value={memberForm.email} onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })} className={inputCls} placeholder="teammate@company.com" />
                <select aria-label="Role" value={memberForm.role} onChange={(e) => setMemberForm({ ...memberForm, role: e.target.value as typeof memberForm.role })} className={inputCls}>
                  {INVITABLE_ROLES.map((r) => <option key={r} value={r}>{r}: {ROLE_SUMMARY[r]}</option>)}
                </select>
                <button type="submit" className={btnPrimaryCls}>Make an invitation</button>
              </form>
              {inviteLink && (
                <div className="rounded-lg border border-orange-500/50 p-2.5 space-y-2 text-xs">
                  <p>Send this link to {inviteLink.email}. It works for 7 days and only for them. No email was sent.</p>
                  <input readOnly aria-label="Invitation link" value={inviteLink.url} onFocus={(e) => e.target.select()} className={`${inputCls} font-mono`} />
                </div>
              )}
              <div className="space-y-1.5">
                {members.map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#070b15] border border-slate-800 px-3 py-2 text-xs">
                    <div><div className="text-white font-semibold">{m.email}</div><div className="text-[10px] text-slate-500 uppercase">{m.role} · {m.status}</div></div>
                    <button aria-label="Delete" type="button" onClick={async () => { await apiCall(`/api/members/${m.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' }); await onRefresh(); }} className="text-rose-400 hover:underline text-[10px] cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                ))}
                {members.length === 0 && <div className="text-[11px] text-slate-500">Only you have access now.</div>}
              </div>
            </Panel>
          </div>

          {LABS_ENABLED && (
          <Panel className="p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2"><Cpu className="h-4 w-4 text-purple-400" /> Training settings files</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await apiCall('/api/training-jobs', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, ...trainForm }) });
                setSelectedConfig(res.configs?.axolotlYaml || res.trainingJob?.configYaml);
                notify('Training job config generated.', 'success');
                await onRefresh();
              }}
              className="grid grid-cols-1 sm:grid-cols-4 gap-2"
            >
              <input value={trainForm.name} onChange={(e) => setTrainForm({ ...trainForm, name: e.target.value })} className={inputCls} placeholder="Adapter Name" />
              <input value={trainForm.baseModel} onChange={(e) => setTrainForm({ ...trainForm, baseModel: e.target.value })} className={inputCls} placeholder="Base model (e.g. llama3.2)" />
              <select value={trainForm.method} onChange={(e) => setTrainForm({ ...trainForm, method: e.target.value })} className={inputCls}>
                <option value="qlora">QLoRA (Axolotl YAML)</option>
                <option value="lora">LoRA (Axolotl YAML)</option>
                <option value="ollama_modelfile">Ollama Modelfile</option>
                <option value="dpo">DPO Alignment</option>
              </select>
              <button type="submit" className={btnPrimaryCls}><RefreshCw className="h-3.5 w-3.5" /> Create Job</button>
            </form>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {trainJobs.map((tj) => {
                const bench = benchmarkOut[tj.id];
                const base = bench?.baselinePct ?? tj.baselineScorePct;
                const cand = bench?.candidatePct ?? tj.evalScorePct;
                return (
                  <div key={tj.id} className="rounded-xl bg-[#070b15] border border-slate-800 p-3 text-xs space-y-1.5">
                    <div className="flex justify-between gap-2"><span className="font-bold text-white">{tj.name}</span><StatusBadge status={tj.status} /></div>
                    <div className="font-mono text-[10px] text-slate-400">{tj.baseModel} · {tj.method} · {tj.datasetCount} examples · r={tj.loraRank}</div>
                    {(base != null || cand != null) && (
                      <div className="text-[10px] font-mono text-emerald-300 flex flex-wrap gap-2">
                        <span>Base: {base ?? '—'}%</span>
                        <span>Candidate: {cand ?? '—'}%</span>
                        {bench && (
                          <span className={bench.deltaPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                            ({bench.deltaPct >= 0 ? '+' : ''}{bench.deltaPct}% · {bench.recommendation.toUpperCase()})
                          </span>
                        )}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-3">
                      <button type="button" onClick={() => setSelectedConfig(tj.configYaml)} className="text-[10px] text-sky-400 hover:underline cursor-pointer">View Config</button>
                      <button
                        type="button"
                        disabled={benchmarkBusyId === tj.id}
                        onClick={async () => {
                          setBenchmarkBusyId(tj.id);
                          try {
                            const r = await apiCall(`/api/training-jobs/${tj.id}/benchmark`, {
                              method: 'POST',
                              body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
                            });
                            setBenchmarkOut((prev) => ({ ...prev, [tj.id]: r }));
                            notify(`Benchmark complete: ${r.baselinePct}% → ${r.candidatePct}% (${r.recommendation}).`, 'success');
                            await onRefresh();
                          } catch (err) {
                            notify(err instanceof Error ? err.message : 'A/B benchmark failed', 'error');
                          } finally {
                            setBenchmarkBusyId(null);
                          }
                        }}
                        className="text-[10px] text-purple-400 hover:underline cursor-pointer inline-flex items-center gap-1"
                      >
                        <BarChart3 className="h-3 w-3" /> {benchmarkBusyId === tj.id ? 'Benchmarking…' : 'Run A/B Benchmark'}
                      </button>
                      <button type="button" onClick={async () => { await apiCall(`/api/training-jobs/${tj.id}/promote`, { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, action: tj.status === 'promoted' ? 'rollback' : 'promote' }) }); await onRefresh(); }} className="text-[10px] text-emerald-400 hover:underline cursor-pointer">{tj.status === 'promoted' ? 'Rollback' : 'Promote'}</button>
                      <button type="button" onClick={async () => { await apiCall(`/api/training-jobs/${tj.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' }); await onRefresh(); }} className="text-[10px] text-rose-400 hover:underline cursor-pointer">Delete</button>
                    </div>
                  </div>
                );
              })}
            </div>
            {selectedConfig && (
              <div className="relative">
                <button type="button" onClick={() => { void copyText(selectedConfig).then((ok) => (ok ? notify('Config copied.', 'success') : notify('Your browser does not allow copying. Select the text and copy it yourself.', 'error'))); }} className="absolute top-2 right-2 px-2 py-1 rounded bg-slate-800 text-[10px] text-white inline-flex items-center gap-1 cursor-pointer"><Copy className="h-3 w-3" /> Copy</button>
                <pre className="rounded-xl bg-[#070b15] border border-slate-800 p-3 text-[10px] font-mono text-sky-300 overflow-x-auto max-h-56">{selectedConfig}</pre>
              </div>
            )}
          </Panel>
          )}

          {LABS_ENABLED && (
          <Panel className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Scale className="h-4 w-4 text-pink-400" /> Direct Preference Optimization (DPO) &amp; RLAIF Alignment Studio
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={dpoBusy}
                  onClick={async () => {
                    setDpoBusy(true);
                    try {
                      const res = await apiCall(`/api/training/dpo/export?workspaceId=${data.activeWorkspaceId}`);
                      setDpoDataset(res);
                      notify(`Loaded ${res.totalCount} DPO alignment pair(s).`, 'success');
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Failed loading DPO dataset', 'error');
                    } finally {
                      setDpoBusy(false);
                    }
                  }}
                  className={btnSecondaryCls}
                >
                  <RefreshCw className="h-3 w-3" /> Refresh DPO Pairs
                </button>
              </div>
            </div>
            <p className="text-[11px] text-slate-400">
              Curate pairwise preference datasets (Prompt, Chosen preferred response, Rejected suboptimal response) to align local and open-source models with Axolotl and HuggingFace alignment trainer specs.
            </p>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setDpoBusy(true);
                try {
                  const res = await apiCall('/api/training/dpo/curate', {
                    method: 'POST',
                    body: JSON.stringify({
                      workspaceId: data.activeWorkspaceId,
                      domain: dpoDomain,
                      prompt: dpoPrompt,
                      chosen: dpoChosen,
                      rejected: dpoRejected,
                      rationale: dpoRationale,
                    }),
                  });
                  notify(`DPO pair curated (${res.id}).`, 'success');
                  const updated = await apiCall(`/api/training/dpo/export?workspaceId=${data.activeWorkspaceId}`);
                  setDpoDataset(updated);
                  await onRefresh();
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'Curation failed', 'error');
                } finally {
                  setDpoBusy(false);
                }
              }}
              className="space-y-3 p-3 rounded-xl bg-[#070b15] border border-slate-800"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold text-slate-300">Domain:</span>
                  <select
                    value={dpoDomain}
                    onChange={(e) => setDpoDomain(e.target.value)}
                    className={`${inputCls} py-1 text-xs`}
                  >
                    <option value="finance">Finance &amp; Ledger</option>
                    <option value="customer_support">Customer Success</option>
                    <option value="strategy">Executive Strategy</option>
                    <option value="coding">Engineering &amp; SQL</option>
                    <option value="general">General Operations</option>
                  </select>
                </div>
                <span className="text-[10px] text-slate-500 font-mono">Format: Pairwise DPO (Chosen vs Rejected)</span>
              </div>

              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Prompt / Scenario</label>
                <input
                  required
                  value={dpoPrompt} placeholder="Example: How should customer refund requests over $500 be handled?"
                  onChange={(e) => setDpoPrompt(e.target.value)}
                  className={inputCls}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-emerald-400 block mb-1">
                    ✓ Chosen (Preferred) Response
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={dpoChosen} placeholder="Example: Verify the transaction ID in the double-entry ledger, draft a pending approval via draft_executive_approval, and upon officer sign-off, notify the…"
                    onChange={(e) => setDpoChosen(e.target.value)}
                    className={`${inputCls} border-emerald-500/40 focus:border-emerald-500`}
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-rose-400 block mb-1">
                    ✗ Rejected (Suboptimal) Response
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={dpoRejected} placeholder="Example: Approve the refund immediately to avoid customer disputes without checking ledger records."
                    onChange={(e) => setDpoRejected(e.target.value)}
                    className={`${inputCls} border-rose-500/40 focus:border-rose-500`}
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Alignment Rationale / Rubric</label>
                <input
                  value={dpoRationale} placeholder="Example: Enforces segregation of financial duties and prevents unverified ledger anomalies."
                  onChange={(e) => setDpoRationale(e.target.value)}
                  className={inputCls}
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="submit"
                  disabled={dpoBusy}
                  className={`${btnPrimaryCls} !bg-pink-600 hover:!bg-pink-500 text-white font-bold flex items-center gap-1.5 cursor-pointer`}
                >
                  <Scale className="h-3.5 w-3.5" /> {dpoBusy ? 'Curating...' : '+ Curate DPO Preference Pair'}
                </button>
              </div>
            </form>

            {dpoDataset && (
              <div className="space-y-3 animate-in fade-in">
                <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-[#070b15] border border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-white px-2 py-0.5 rounded bg-pink-500/20 text-pink-300 border border-pink-500/30">
                      {dpoDataset.totalCount} Pair(s) Curated
                    </span>
                    {Object.entries(dpoDataset.metrics.domainBreakdown).map(([dom, count]) => (
                      <span key={dom} className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                        {dom}: {count}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const blob = new Blob([dpoDataset.axolotlJsonl], { type: 'application/x-jsonlines' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `dpo_train_${data.activeWorkspaceId}.jsonl`;
                        a.click();
                        URL.revokeObjectURL(url);
                        notify('Downloaded Axolotl dpo_train.jsonl dataset.', 'success');
                      }}
                      className={btnSecondaryCls}
                    >
                      <Download className="h-3.5 w-3.5" /> Export Axolotl JSONL
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const blob = new Blob([JSON.stringify(dpoDataset.pairs, null, 2)], { type: 'application/json' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `dpo_pairs_${data.activeWorkspaceId}.json`;
                        a.click();
                        URL.revokeObjectURL(url);
                        notify('Downloaded HuggingFace JSON dataset.', 'success');
                      }}
                      className={btnSecondaryCls}
                    >
                      <Download className="h-3.5 w-3.5" /> Export JSON
                    </button>
                  </div>
                </div>

                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {dpoDataset.pairs.map((p) => (
                    <div key={p.id} className="p-3 rounded-lg bg-[#070b15] border border-slate-800 text-xs space-y-1.5">
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span className="font-mono text-purple-400 uppercase font-bold">{p.domain}</span>
                        <span>{p.createdAt ? new Date(p.createdAt).toLocaleDateString() : 'Active'}</span>
                      </div>
                      <div className="font-medium text-slate-200">
                        <strong className="text-slate-400">Prompt:</strong> {p.prompt}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] pt-1">
                        <div className="p-2 rounded bg-emerald-950/20 border border-emerald-500/20 text-emerald-300">
                          <strong className="text-emerald-400 block mb-0.5">Chosen:</strong>
                          {p.chosen}
                        </div>
                        <div className="p-2 rounded bg-rose-950/20 border border-rose-500/20 text-rose-300">
                          <strong className="text-rose-400 block mb-0.5">Rejected:</strong>
                          {p.rejected}
                        </div>
                      </div>
                      {p.rationale && (
                        <div className="text-[10px] text-slate-400 italic">
                          Rationale: {p.rationale}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Panel>
          )}
        </div>
      )}
    </div>
  );
}
