import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Sparkles,
  Server,
  GraduationCap,
  Layers,
  Plus,
  RefreshCw,
  Trash2,
  Edit3,
  Download,
  Search,
  ThumbsUp,
  ThumbsDown,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Zap,
  X,
  FileCode2,
} from 'lucide-react';
import type {
  AiProviderRecord,
  BosBootstrapPayload,
  KnowledgeItemRecord,
} from '../../types/bos.ts';
import type { ImportEntityType } from '../../utils/importExport.ts';
import { LABS_ENABLED } from '../../config/features.ts';
import { authFetch } from '../../lib/firebase.ts';
import {
  ModalShell,
  PageHeader,
  Panel,
  StatusBadge,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
} from './shared.tsx';

type RagTab = 'kb' | 'rag' | 'providers' | 'training' | 'diagnostics';

const KB_CATEGORIES = ['policy', 'sop', 'client_guide', 'technical', 'sales', 'finance', 'faq', 'brand', 'research'];
const KB_SCOPES = [
  'Company Policies',
  'Standard Operating Procedures',
  'Financial Guidelines',
  'System Architecture',
  'Brand Voices',
  'Client Portfolio',
  'Client Contracts',
  'Support Knowledge Base',
  'Campaign Benchmarks',
  'Governance Policy',
];

const PROVIDER_TYPES = [
  { value: 'ollama', label: 'Ollama (Self-Hosted)', defaultUrl: 'env:OLLAMA_BASE_URL', chat: 'llama3.2', embed: 'nomic-embed-text', envHint: '' },
  { value: 'vllm', label: 'vLLM (OpenAI-Compatible)', defaultUrl: 'https://your-vllm-host.example.com/v1', chat: 'Qwen/Qwen2.5-7B-Instruct', embed: 'BAAI/bge-m3', envHint: 'OPENAI_COMPAT_API_KEY' },
  { value: 'lm_studio', label: 'LM Studio (HTTPS Tunnel)', defaultUrl: 'https://your-lmstudio.example.com/v1', chat: 'local-model', embed: 'text-embedding-nomic-embed-text-v1.5', envHint: '' },
  { value: 'localai', label: 'LocalAI', defaultUrl: 'https://your-localai.example.com/v1', chat: 'llama-3.2', embed: 'text-embedding-ada-002', envHint: '' },
  { value: 'groq', label: 'Groq (Open-Source Cloud)', defaultUrl: 'https://api.groq.com/openai/v1', chat: 'llama-3.3-70b-versatile', embed: '', envHint: 'OPENAI_COMPAT_API_KEY' },
  { value: 'together', label: 'Together AI', defaultUrl: 'https://api.together.xyz/v1', chat: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', embed: 'BAAI/bge-large-en-v1.5', envHint: 'OPENAI_COMPAT_API_KEY' },
  { value: 'openrouter', label: 'OpenRouter', defaultUrl: 'https://openrouter.ai/api/v1', chat: 'meta-llama/llama-3.3-70b-instruct', embed: '', envHint: 'OPENAI_COMPAT_API_KEY' },
  { value: 'openai_compatible', label: 'Custom OpenAI-Compatible', defaultUrl: 'https://api.example.com/v1', chat: 'model-name', embed: 'embedding-model', envHint: 'OPENAI_COMPAT_API_KEY' },
];

interface RagCitation {
  citationId: string;
  chunkId: string;
  documentId: string;
  documentTitle: string;
  heading: string;
  scope: string;
  content: string;
  bm25Score: number;
  vectorScore: number | null;
  finalScore: number;
}

interface RagAskResponse {
  logId: string;
  answer: string;
  providerName: string;
  model: string;
  retrievalMode: string;
  retrievalLatencyMs: number;
  generationLatencyMs: number;
  totalLatencyMs: number;
  usedDenseEmbedding: boolean;
  citations: RagCitation[];
}

export function KnowledgeRagHub({
  data,
  apiCall,
  onRefresh,
  notify,
  onOpenImport,
  initialTab = 'kb',
  onClose,
}: {
  data: BosBootstrapPayload;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  onRefresh: () => Promise<void>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onOpenImport?: (entity?: ImportEntityType) => void;
  initialTab?: RagTab;
  onClose?: () => void;
}) {
  const [tab, setTab] = useState<RagTab>(initialTab);
  const docs = data.knowledgeItems ?? [];
  const chunks = data.knowledgeChunks ?? [];
  const providers = data.aiProviders ?? [];
  const ragLogs = data.ragQueryLogs ?? [];
  const training = data.trainingExamples ?? [];

  // KB state
  const [kbFilter, setKbFilter] = useState('');
  const [scopeFilter, setScopeFilter] = useState('ALL');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<KnowledgeItemRecord | null>(null);
  const [docForm, setDocForm] = useState({
    title: '',
    scope: 'Company Policies',
    category: 'policy',
    tags: '',
    summary: '',
    content: '',
    status: 'published',
  });
  const [inspectDocId, setInspectDocId] = useState<string | null>(null);
  const [reindexing, setReindexing] = useState(false);
  const [syncingSops, setSyncingSops] = useState(false);

  // RAG Playground state
  const [ragQuery, setRagQuery] = useState('');
  const [ragMode, setRagMode] = useState<'hybrid' | 'vector' | 'bm25'>('hybrid');
  const [ragProviderId, setRagProviderId] = useState<string>(providers.find((p) => p.isDefault)?.id || providers[0]?.id || '');
  const [ragScope, setRagScope] = useState('ALL');
  const [ragTopK, setRagTopK] = useState(6);
  const [ragLoading, setRagLoading] = useState(false);
  const [ragAnswer, setRagAnswer] = useState<RagAskResponse | null>(null);
  const [searchOnlyHits, setSearchOnlyHits] = useState<RagCitation[] | null>(null);
  const [searchLatency, setSearchLatency] = useState<number | null>(null);

  // Providers state
  const [newProviderOpen, setNewProviderOpen] = useState(false);
  const [editingProvider, setEditingProvider] = useState<AiProviderRecord | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [approvingAll, setApprovingAll] = useState(false);
  const [providerForm, setProviderForm] = useState({
    name: '',
    providerType: 'ollama',
    baseUrl: 'env:OLLAMA_BASE_URL',
    chatModel: 'llama3.2',
    embeddingModel: 'nomic-embed-text',
    apiKeyEnvVar: '',
    contextWindow: 8192,
    notes: '',
    isDefault: false,
  });

  // Training state
  const [trainForm, setTrainForm] = useState({
    question: '',
    idealAnswer: '',
    category: 'general',
    difficulty: 'medium',
    sourceDocId: '',
  });
  const [genDocId, setGenDocId] = useState(docs[0]?.id || '');
  const [generatingPairs, setGeneratingPairs] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [evalSummary, setEvalSummary] = useState<{ avgScorePct: number; passRatePct: number; evaluatedCount: number; providerName: string } | null>(null);
  const [modelfileAgentId, setModelfileAgentId] = useState(data.agents[0]?.id || '');
  const [modelfileBase, setModelfileBase] = useState('llama3.2');

  // Diagnostics state
  const [chunkSearch, setChunkSearch] = useState('');

  const filteredDocs = useMemo(() => {
    return docs.filter((d) => {
      if (scopeFilter !== 'ALL' && d.scope !== scopeFilter) return false;
      if (!kbFilter.trim()) return true;
      const q = kbFilter.toLowerCase();
      return (
        d.title.toLowerCase().includes(q) ||
        d.summary.toLowerCase().includes(q) ||
        (d.content || '').toLowerCase().includes(q) ||
        (d.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [docs, kbFilter, scopeFilter]);

  const diagnostics = useMemo(() => {
    const totalTokens = chunks.reduce((s, c) => s + (c.tokenCount || 0), 0);
    const vectorChunks = chunks.filter((c) => c.hasEmbedding).length;
    const vectorPct = chunks.length > 0 ? Math.round((vectorChunks / chunks.length) * 100) : 0;
    const succeeded = ragLogs.filter((l) => l.status === 'succeeded');
    const avgLatency = succeeded.length > 0
      ? Math.round(succeeded.reduce((s, l) => s + l.latencyMs, 0) / succeeded.length)
      : null;
    const successRate = ragLogs.length > 0
      ? Math.round((succeeded.length / ragLogs.length) * 100)
      : null;
    return { totalTokens, vectorChunks, vectorPct, avgLatency, successRate };
  }, [chunks, ragLogs]);

  const openCreateDoc = () => {
    setEditingDoc(null);
    setDocForm({
      title: '',
      scope: 'Company Policies',
      category: 'policy',
      tags: '',
      summary: '',
      content: '',
      status: 'published',
    });
    setEditorOpen(true);
  };

  const openEditDoc = (doc: KnowledgeItemRecord) => {
    setEditingDoc(doc);
    setDocForm({
      title: doc.title,
      scope: doc.scope,
      category: doc.category || 'policy',
      tags: (doc.tags || []).join(', '),
      summary: doc.summary,
      content: doc.content || doc.summary,
      status: doc.status || 'published',
    });
    setEditorOpen(true);
  };

  const saveDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        workspaceId: data.activeWorkspaceId,
        ...docForm,
        providerId: ragProviderId || undefined,
      };
      if (editingDoc) {
        await apiCall(`/api/knowledge/documents/${editingDoc.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        notify('Document updated, version bumped, and re-indexed.', 'success');
      } else {
        await apiCall('/api/knowledge/documents', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notify('Document created and indexed for Hybrid RAG.', 'success');
      }
      setEditorOpen(false);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save document', 'error');
    }
  };

  const handleReindexAll = async () => {
    setReindexing(true);
    try {
      const res = await apiCall('/api/knowledge/reindex-all', {
        method: 'POST',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, providerId: ragProviderId || undefined }),
      });
      notify(`Reindexed ${res.documentsIndexed} doc(s), ${res.totalChunks} chunks (${res.hybridDocs} dense-vector).`, 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Reindex failed', 'error');
    } finally {
      setReindexing(false);
    }
  };

  const handleSyncSops = async () => {
    setSyncingSops(true);
    try {
      const res = await apiCall('/api/knowledge/sync-sops', {
        method: 'POST',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
      });
      notify(`Synced ${res.syncedCount} SOP(s) into the Knowledge Base.`, 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'SOP sync failed', 'error');
    } finally {
      setSyncingSops(false);
    }
  };

  const runRetrieveOnly = async () => {
    if (!ragQuery.trim()) return;
    setRagLoading(true);
    setRagAnswer(null);
    try {
      const res = await apiCall('/api/rag/search', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: data.activeWorkspaceId,
          query: ragQuery.trim(),
          mode: ragMode,
          topK: ragTopK,
          allowedScopes: ragScope === 'ALL' ? undefined : [ragScope],
          providerId: ragProviderId || undefined,
        }),
      });
      setSearchOnlyHits(res.results || []);
      setSearchLatency(res.latencyMs ?? null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Search failed', 'error');
    } finally {
      setRagLoading(false);
    }
  };

  const runRagAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ragQuery.trim()) return;
    setRagLoading(true);
    setSearchOnlyHits(null);
    try {
      const res = (await apiCall('/api/rag/ask', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: data.activeWorkspaceId,
          query: ragQuery.trim(),
          mode: ragMode,
          topK: ragTopK,
          allowedScopes: ragScope === 'ALL' ? undefined : [ragScope],
          providerId: ragProviderId || undefined,
        }),
      })) as RagAskResponse;
      setRagAnswer(res);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'RAG answer failed', 'error');
    } finally {
      setRagLoading(false);
    }
  };

  const sendFeedback = async (logId: string, feedback: 'helpful' | 'needs_work', promoteToTraining = false) => {
    try {
      await apiCall(`/api/rag/logs/${logId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, feedback, promoteToTraining }),
      });
      notify(
        promoteToTraining ? 'Saved as approved training pair!' : `Feedback recorded: ${feedback}.`,
        'success',
      );
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Feedback error', 'error');
    }
  };

  const openCreateProvider = () => {
    setEditingProvider(null);
    setProviderForm({
      name: '',
      providerType: 'ollama',
      baseUrl: 'env:OLLAMA_BASE_URL',
      chatModel: 'llama3.2',
      embeddingModel: 'nomic-embed-text',
      apiKeyEnvVar: '',
      contextWindow: 8192,
      notes: '',
      isDefault: false,
    });
    setNewProviderOpen(true);
  };

  const openEditProvider = (p: AiProviderRecord) => {
    setEditingProvider(p);
    setProviderForm({
      name: p.name,
      providerType: p.providerType,
      baseUrl: p.baseUrl,
      chatModel: p.chatModel,
      embeddingModel: p.embeddingModel || '',
      apiKeyEnvVar: p.apiKeyEnvVar || '',
      contextWindow: p.contextWindow || 8192,
      notes: p.notes || '',
      isDefault: p.isDefault,
    });
    setNewProviderOpen(true);
  };

  const handleSaveProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingProvider) {
        await apiCall(`/api/ai-providers/${editingProvider.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ workspaceId: data.activeWorkspaceId, ...providerForm }),
        });
        notify(`${providerForm.name} updated.`, 'success');
      } else {
        await apiCall('/api/ai-providers', {
          method: 'POST',
          body: JSON.stringify({ workspaceId: data.activeWorkspaceId, ...providerForm }),
        });
        notify('AI provider registered.', 'success');
      }
      setNewProviderOpen(false);
      setEditingProvider(null);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save provider', 'error');
    }
  };

  const handleUploadDocFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const baseTitle = file.name.replace(/\.(md|markdown|txt)$/i, '').replace(/[-_]+/g, ' ').trim();
      const firstLine = text.split('\n').map((l) => l.replace(/^#+\s*/, '').trim()).find(Boolean) || '';
      setDocForm((prev) => ({
        ...prev,
        title: prev.title || baseTitle,
        summary: prev.summary || firstLine.slice(0, 180),
        content: text,
      }));
      notify(`Loaded ${file.name} (${text.length} chars).`, 'success');
    } catch {
      notify('Unable to read uploaded file.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleApproveAllTraining = async () => {
    const pending = training.filter((ex) => ex.status !== 'approved');
    if (pending.length === 0) return;
    setApprovingAll(true);
    try {
      for (const ex of pending) {
        await apiCall(`/api/training/examples/${ex.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ workspaceId: data.activeWorkspaceId, status: 'approved' }),
        });
      }
      notify(`Approved ${pending.length} training example(s).`, 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Bulk approve failed', 'error');
    } finally {
      setApprovingAll(false);
    }
  };

  const handleTestProvider = async (p: AiProviderRecord) => {
    setTestingId(p.id);
    try {
      const res = await apiCall(`/api/ai-providers/${p.id}/test`, {
        method: 'POST',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
      });
      notify(res.message, res.ok ? 'success' : 'info');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Connection test failed', 'error');
    } finally {
      setTestingId(null);
    }
  };

  const downloadAuthedFile = async (url: string, filename: string) => {
    try {
      const res = await authFetch(url);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || 'Download failed');
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(objUrl);
      notify(`Downloaded ${filename}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Download failed', 'error');
    }
  };

  const inspectedChunks = inspectDocId ? chunks.filter((c) => c.documentId === inspectDocId) : [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Knowledge Base, Hybrid RAG & Open-Source AI Hub"
        subtitle="Full document indexing (Okapi BM25 + dense vector RRF), Ollama & open-source model routing, training datasets, evaluation, and Modelfile export."
        actions={
          <>
            {onOpenImport && (
              <button type="button" onClick={() => onOpenImport('knowledge_items')} className={btnSecondaryCls}>
                <Upload className="h-3.5 w-3.5" /> Import KB
              </button>
            )}
            <button type="button" onClick={handleSyncSops} disabled={syncingSops} className={btnSecondaryCls}>
              <RefreshCw className={`h-3.5 w-3.5 ${syncingSops ? 'animate-spin' : ''}`} /> Sync SOPs
            </button>
            <button type="button" onClick={handleReindexAll} disabled={reindexing} className={btnSecondaryCls}>
              <Zap className="h-3.5 w-3.5 text-amber-400" /> {reindexing ? 'Indexing…' : 'Reindex All'}
            </button>
            <button type="button" onClick={openCreateDoc} className={btnPrimaryCls}>
              <Plus className="h-3.5 w-3.5" /> New Document
            </button>
            {onClose && (
              <button type="button" onClick={onClose} className={btnSecondaryCls} aria-label="Close Knowledge Hub">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </>
        }
      />

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'kb' as const, label: `Knowledge Base (${docs.length})`, icon: BookOpen },
          { id: 'rag' as const, label: 'Hybrid RAG Playground', icon: Sparkles },
          { id: 'providers' as const, label: `Open-Source AI & Ollama (${providers.length})`, icon: Server },
          ...(LABS_ENABLED ? [{ id: 'training' as const, label: `Training & Fine-Tuning (${training.length})`, icon: GraduationCap }] : []),
          { id: 'diagnostics' as const, label: `Chunks & Diagnostics (${chunks.length})`, icon: Layers },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-orange-500 text-white shadow-md shadow-orange-500/20'
                  : 'bg-[#0c1322] border border-slate-700/60 text-slate-300 hover:border-orange-500/50'
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: KNOWLEDGE BASE */}
      {tab === 'kb' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                value={kbFilter}
                onChange={(e) => setKbFilter(e.target.value)}
                placeholder="Filter documents by title, content, or tag…"
                className={`${inputCls} pl-8`}
              />
            </div>
            <select value={scopeFilter} onChange={(e) => setScopeFilter(e.target.value)} className={`${inputCls} max-w-[230px]`}>
              <option value="ALL">All Authorized Scopes</option>
              {Array.from(new Set([...KB_SCOPES, ...docs.map((d) => d.scope)])).map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {filteredDocs.map((doc) => (
              <Panel key={doc.id} className="p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-display text-sm font-bold text-white truncate">{doc.title}</h3>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] font-mono text-slate-400">
                        <span className="text-orange-400">{doc.scope}</span>
                        <span>·</span>
                        <span className="uppercase">{doc.category || 'policy'}</span>
                        <span>·</span>
                        <span>v{doc.version || 1}</span>
                        <span>·</span>
                        <span>{doc.chunkCount || 0} chunks</span>
                      </div>
                    </div>
                    <StatusBadge status={doc.embeddingStatus === 'indexed_hybrid' ? 'active' : doc.embeddingStatus === 'indexed_lexical' ? 'configured' : 'pending'} />
                  </div>
                  <p className="text-xs text-slate-300 mt-2 line-clamp-2">{doc.summary}</p>
                  <div className="flex flex-wrap gap-1 mt-2">
                    {(doc.tags || []).map((tag) => (
                      <span key={tag} className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-300">#{tag}</span>
                    ))}
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700/70 text-sky-300">
                      {doc.embeddingModel || 'bm25-lexical'}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => setInspectDocId(doc.id)} className={btnSecondaryCls}>
                      <Layers className="h-3 w-3" /> Chunks
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRagScope(doc.scope);
                        if (!ragQuery.trim()) {
                          setRagQuery(`Summarize key points from ${doc.title}`);
                        }
                        setTab('rag');
                      }}
                      className={btnSecondaryCls}
                    >
                      <Sparkles className="h-3 w-3 text-sky-400" /> Test in RAG
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiCall(`/api/knowledge/documents/${doc.id}/reindex`, {
                          method: 'POST',
                          body: JSON.stringify({ workspaceId: data.activeWorkspaceId, providerId: ragProviderId || undefined }),
                        });
                        notify('Document re-indexed.', 'success');
                        await onRefresh();
                      }}
                      className={btnSecondaryCls}
                    >
                      <RefreshCw className="h-3 w-3" /> Reindex
                    </button>
                    <button type="button" onClick={() => openEditDoc(doc)} className={btnSecondaryCls}>
                      <Edit3 className="h-3 w-3" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiCall(`/api/knowledge/documents/${doc.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                        notify('Document deleted.', 'info');
                        await onRefresh();
                      }}
                      className="p-1.5 rounded-lg border border-slate-700/70 text-slate-400 hover:text-rose-400 cursor-pointer"
                      aria-label="Delete document"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </Panel>
            ))}
            {filteredDocs.length === 0 && (
              <Panel className="p-8 text-center text-xs text-slate-500 lg:col-span-2">
                No matching knowledge documents yet. Create a document or click Sync SOPs to start indexing.
              </Panel>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: HYBRID RAG PLAYGROUND */}
      {tab === 'rag' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="xl:col-span-2 space-y-4">
            <Panel className="p-4">
              <form onSubmit={runRagAsk} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select value={ragMode} onChange={(e) => setRagMode(e.target.value as 'hybrid' | 'vector' | 'bm25')} className={inputCls}>
                    <option value="hybrid">Hybrid (BM25 + Vector RRF)</option>
                    <option value="bm25">Fast Lexical (Okapi BM25)</option>
                    <option value="vector">Dense Vector Cosine</option>
                  </select>
                  <select value={ragProviderId} onChange={(e) => setRagProviderId(e.target.value)} className={inputCls}>
                    {providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.chatModel})
                      </option>
                    ))}
                  </select>
                  <select value={ragScope} onChange={(e) => setRagScope(e.target.value)} className={inputCls}>
                    <option value="ALL">All Scopes</option>
                    {Array.from(new Set(docs.map((d) => d.scope))).map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <textarea
                  rows={3}
                  value={ragQuery}
                  onChange={(e) => setRagQuery(e.target.value)}
                  placeholder="Ask anything grounded in your company Knowledge Base (e.g., 'Which actions require human owner sign-off?')"
                  className={inputCls}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] text-slate-400 flex items-center gap-2">
                    Top-K Chunks:
                    <input type="number" min={1} max={12} value={ragTopK} onChange={(e) => setRagTopK(Number(e.target.value))} className="w-16 rounded-lg bg-[#070b15] border border-slate-700 px-2 py-1 text-xs text-white" />
                  </label>
                  <div className="flex gap-2">
                    <button type="button" onClick={runRetrieveOnly} disabled={ragLoading} className={btnSecondaryCls}>
                      <Search className="h-3.5 w-3.5" /> Test Retrieval Only
                    </button>
                    <button type="submit" disabled={ragLoading} className={btnPrimaryCls}>
                      <Sparkles className="h-3.5 w-3.5" /> {ragLoading ? 'Running RAG…' : 'Ask with RAG'}
                    </button>
                  </div>
                </div>
              </form>
            </Panel>

            {ragAnswer && (
              <Panel className="p-4 space-y-3 border-orange-500/30">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    <span className="text-xs font-bold text-white">{ragAnswer.providerName} · {ragAnswer.model}</span>
                  </div>
                  <div className="text-[10px] font-mono text-slate-400">
                    {ragAnswer.retrievalMode.toUpperCase()} · retrieve {ragAnswer.retrievalLatencyMs}ms · gen {ragAnswer.generationLatencyMs}ms
                  </div>
                </div>
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-3.5 text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {ragAnswer.answer}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => sendFeedback(ragAnswer.logId, 'helpful', false)} className={btnSecondaryCls}>
                      <ThumbsUp className="h-3 w-3 text-emerald-400" /> Helpful
                    </button>
                    {LABS_ENABLED && (
                    <button type="button" onClick={() => sendFeedback(ragAnswer.logId, 'helpful', true)} className={btnPrimaryCls}>
                      <GraduationCap className="h-3 w-3" /> Promote to Training
                    </button>
                    )}
                    <button type="button" onClick={() => sendFeedback(ragAnswer.logId, 'needs_work', false)} className={btnSecondaryCls}>
                      <ThumbsDown className="h-3 w-3 text-rose-400" /> Needs Work
                    </button>
                  </div>
                  <span className="text-[10px] text-slate-400">{ragAnswer.citations.length} cited chunk(s)</span>
                </div>
                <div className="space-y-2 pt-2 border-t border-slate-800/70">
                  {ragAnswer.citations.map((c) => (
                    <div key={c.chunkId} className="rounded-xl bg-[#070b15] border border-slate-800/90 p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-orange-400">[{c.citationId}] {c.documentTitle} — {c.heading}</span>
                        <span className="text-[10px] font-mono text-slate-400">
                          BM25 {c.bm25Score.toFixed(2)}{c.vectorScore !== null ? ` · Vec ${c.vectorScore.toFixed(2)}` : ''} · Score {c.finalScore.toFixed(2)}
                        </span>
                      </div>
                      <p className="text-slate-400 mt-1 line-clamp-3">{c.content}</p>
                    </div>
                  ))}
                </div>
              </Panel>
            )}

            {searchOnlyHits && (
              <Panel className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-white">Retrieved Chunks ({searchOnlyHits.length})</h3>
                  {searchLatency !== null && <span className="text-[10px] font-mono text-emerald-400">{searchLatency}ms</span>}
                </div>
                {searchOnlyHits.map((c) => (
                  <div key={c.chunkId} className="rounded-xl bg-[#070b15] border border-slate-800 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-sky-400">[{c.citationId}] {c.documentTitle} — {c.heading}</span>
                      <span className="text-[10px] font-mono text-slate-400">
                        BM25 {c.bm25Score.toFixed(2)}{c.vectorScore !== null ? ` · Vec ${c.vectorScore.toFixed(2)}` : ''}
                      </span>
                    </div>
                    <p className="text-slate-300 mt-1 whitespace-pre-wrap">{c.content}</p>
                  </div>
                ))}
              </Panel>
            )}
          </div>

          <Panel className="p-4">
            <h3 className="font-display text-sm font-bold text-white mb-2">Recent RAG Query Logs ({ragLogs.length})</h3>
            <div className="space-y-2 max-h-[540px] overflow-y-auto text-xs">
              {ragLogs.map((log) => (
                <div key={log.id} className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white truncate">{log.query}</span>
                    <StatusBadge status={log.status === 'succeeded' ? 'completed' : 'error'} />
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 mt-1">
                    {log.providerName} · {log.retrievalMode} · {log.chunksRetrieved} chunks · {log.latencyMs}ms
                  </div>
                  {log.errorMessage && <div className="text-[10px] text-rose-400 mt-1">{log.errorMessage}</div>}
                </div>
              ))}
              {ragLogs.length === 0 && <div className="text-slate-500 text-center py-6">No RAG queries logged yet.</div>}
            </div>
          </Panel>
        </div>
      )}

      {/* TAB 3: OPEN-SOURCE AI & OLLAMA */}
      {tab === 'providers' && (
        <div className="space-y-4">
          <Panel className="p-4 border-sky-500/30 text-xs text-slate-300 flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 max-w-3xl">
              <div className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Server className="h-4 w-4 text-sky-400" /> Secure Open-Source AI Architecture
              </div>
              <p>
                Connect <strong>Ollama</strong> (Llama 3.2, Qwen 2.5, Mistral, DeepSeek, nomic-embed-text, bge-m3) by setting <code className="text-orange-400">OLLAMA_BASE_URL</code> in your server environment and selecting <code className="text-orange-400">env:OLLAMA_BASE_URL</code>. Connect public HTTPS servers (<strong>vLLM, LM Studio tunnel, LocalAI, Groq, Together, OpenRouter</strong>) with server environment variable names only — raw API keys are never stored in the database or browser.
              </p>
            </div>
            <button type="button" onClick={openCreateProvider} className={btnPrimaryCls}>
              <Plus className="h-3.5 w-3.5" /> Add Open-Source Provider
            </button>
          </Panel>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {providers.map((p) => (
              <Panel key={p.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-white flex items-center gap-2">
                      {p.name}
                      {p.isDefault && (
                        <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-400 border border-orange-500/40">Default</span>
                      )}
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 mt-0.5 uppercase">
                      {p.providerType} · {p.baseUrl}
                    </div>
                  </div>
                  <StatusBadge status={p.status} />
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#070b15] rounded-xl border border-slate-800 p-2.5">
                  <div>
                    <div className="text-slate-500 text-[10px]">Chat Model</div>
                    <div className="font-mono text-slate-200 truncate">{p.chatModel}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 text-[10px]">Embedding Model</div>
                    <div className="font-mono text-slate-200 truncate">{p.embeddingModel || 'None (BM25)'}</div>
                  </div>
                </div>
                <div className="text-[11px] text-slate-400">{p.notes}</div>
                {p.discoveredModels.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {p.discoveredModels.slice(0, 8).map((m) => (
                      <span key={m} className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-emerald-300">{m}</span>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => handleTestProvider(p)} disabled={testingId === p.id} className={btnSecondaryCls}>
                      <RefreshCw className={`h-3 w-3 ${testingId === p.id ? 'animate-spin' : ''}`} /> Test Connection
                    </button>
                    {!p.isDefault && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiCall(`/api/ai-providers/${p.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ workspaceId: data.activeWorkspaceId, isDefault: true }),
                          });
                          notify(`${p.name} set as default provider.`, 'success');
                          await onRefresh();
                        }}
                        className={btnSecondaryCls}
                      >
                        Set Default
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {p.lastLatencyMs !== null && <span className="text-[10px] font-mono text-slate-500">{p.lastLatencyMs}ms</span>}
                    <button
                      type="button"
                      onClick={() => openEditProvider(p)}
                      className="text-slate-400 hover:text-sky-400 cursor-pointer"
                      aria-label={`Edit ${p.name}`}
                      title="Edit Provider"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    {p.providerType !== 'gemini' && (
                      <button aria-label="Delete"
                        type="button"
                        onClick={async () => {
                          await apiCall(`/api/ai-providers/${p.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                          await onRefresh();
                        }}
                        className="text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </Panel>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: TRAINING, EVALUATION & OLLAMA MODELFILE */}
      {tab === 'training' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Add manual pair */}
            <Panel className="p-4 space-y-2.5">
              <h3 className="font-display text-sm font-bold text-white">Add Training Q&A Pair</h3>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiCall('/api/training/examples', {
                    method: 'POST',
                    body: JSON.stringify({ workspaceId: data.activeWorkspaceId, ...trainForm }),
                  });
                  setTrainForm({ question: '', idealAnswer: '', category: 'general', difficulty: 'medium', sourceDocId: '' });
                  notify('Training example added.', 'success');
                  await onRefresh();
                }}
                className="space-y-2"
              >
                <input required value={trainForm.question} onChange={(e) => setTrainForm((p) => ({ ...p, question: e.target.value }))} className={inputCls} placeholder="Question / user instruction" />
                <textarea required rows={3} value={trainForm.idealAnswer} onChange={(e) => setTrainForm((p) => ({ ...p, idealAnswer: e.target.value }))} className={inputCls} placeholder="Ideal grounded answer (cite [KB-1])" />
                <div className="grid grid-cols-2 gap-2">
                  <input value={trainForm.category} onChange={(e) => setTrainForm((p) => ({ ...p, category: e.target.value }))} className={inputCls} placeholder="Category" />
                  <select value={trainForm.difficulty} onChange={(e) => setTrainForm((p) => ({ ...p, difficulty: e.target.value }))} className={inputCls}>
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>
                <button type="submit" className={btnPrimaryCls}>Save Example</button>
              </form>
            </Panel>

            {/* Generate from KB + Evaluate */}
            <Panel className="p-4 space-y-3">
              <h3 className="font-display text-sm font-bold text-white">Distill & Evaluate RAG</h3>
              <div className="space-y-2">
                <label className="text-[11px] text-slate-400 block">Generate Q&A pairs from Knowledge Doc</label>
                <select value={genDocId} onChange={(e) => setGenDocId(e.target.value)} className={inputCls}>
                  {docs.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                </select>
                <button
                  type="button"
                  disabled={generatingPairs || !genDocId}
                  onClick={async () => {
                    setGeneratingPairs(true);
                    try {
                      const res = await apiCall('/api/training/generate-from-doc', {
                        method: 'POST',
                        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, documentId: genDocId, providerId: ragProviderId || undefined, count: 4 }),
                      });
                      notify(`Generated ${res.count} candidate pairs using ${res.model}.`, 'success');
                      await onRefresh();
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Generation failed', 'error');
                    } finally {
                      setGeneratingPairs(false);
                    }
                  }}
                  className={`${btnSecondaryCls} w-full justify-center`}
                >
                  <Sparkles className="h-3.5 w-3.5 text-orange-400" /> {generatingPairs ? 'Generating…' : 'Generate 4 Q&A Pairs'}
                </button>
              </div>
              <div className="pt-2 border-t border-slate-800 space-y-2">
                <button
                  type="button"
                  disabled={evaluating}
                  onClick={async () => {
                    setEvaluating(true);
                    try {
                      const res = await apiCall('/api/training/evaluate', {
                        method: 'POST',
                        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, providerId: ragProviderId || undefined, limit: 5 }),
                      });
                      setEvalSummary(res);
                      notify(`Evaluation complete: avg ${res.avgScorePct}%, pass rate ${res.passRatePct}%.`, 'success');
                      await onRefresh();
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Evaluation failed', 'error');
                    } finally {
                      setEvaluating(false);
                    }
                  }}
                  className={`${btnPrimaryCls} w-full justify-center`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> {evaluating ? 'Evaluating…' : 'Run Real RAG Evaluation'}
                </button>
                {evalSummary && (
                  <div className="rounded-xl bg-[#070b15] border border-emerald-500/30 p-2.5 text-[11px] flex justify-between">
                    <span className="text-slate-300">Avg Score: <strong className="text-emerald-400">{evalSummary.avgScorePct}%</strong></span>
                    <span className="text-slate-300">Pass Rate: <strong className="text-sky-400">{evalSummary.passRatePct}%</strong></span>
                  </div>
                )}
              </div>
            </Panel>

            {/* Export JSONL & Ollama Modelfile */}
            <Panel className="p-4 space-y-3">
              <h3 className="font-display text-sm font-bold text-white">Fine-Tuning & Ollama Export</h3>
              <div className="grid grid-cols-1 gap-1.5">
                {(['chatml', 'alpaca', 'openai'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => downloadAuthedFile(`/api/training/export?workspaceId=${data.activeWorkspaceId}&format=${fmt}`, `multiverse-training-${fmt}.jsonl`)}
                    className={`${btnSecondaryCls} justify-between`}
                  >
                    <span className="uppercase">{fmt} JSONL Dataset</span>
                    <Download className="h-3.5 w-3.5 text-orange-400" />
                  </button>
                ))}
              </div>
              <div className="pt-2 border-t border-slate-800 space-y-2">
                <label className="text-[11px] text-slate-400 block">Build Ollama Modelfile for AI Employee</label>
                <select value={modelfileAgentId} onChange={(e) => setModelfileAgentId(e.target.value)} className={inputCls}>
                  {data.agents.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.role})</option>)}
                </select>
                <input value={modelfileBase} onChange={(e) => setModelfileBase(e.target.value)} className={inputCls} placeholder="Base model e.g. llama3.2, qwen2.5:7b" />
                <button
                  type="button"
                  onClick={() => downloadAuthedFile(`/api/training/modelfile?workspaceId=${data.activeWorkspaceId}&agentId=${modelfileAgentId}&baseModel=${encodeURIComponent(modelfileBase)}`, 'Modelfile')}
                  className={`${btnPrimaryCls} w-full justify-center`}
                >
                  <FileCode2 className="h-3.5 w-3.5" /> Download Ollama Modelfile
                </button>
              </div>
            </Panel>
          </div>

          <Panel className="overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 border-b border-slate-800">
              <div className="text-xs font-bold text-white">
                Training Examples ({training.length}) · <span className="text-emerald-400">{training.filter((e) => e.status === 'approved').length} approved</span>
              </div>
              {training.some((e) => e.status !== 'approved') && (
                <button
                  type="button"
                  disabled={approvingAll}
                  onClick={handleApproveAllTraining}
                  className={btnSecondaryCls}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  {approvingAll ? 'Approving…' : `Approve All Pending (${training.filter((e) => e.status !== 'approved').length})`}
                </button>
              )}
            </div>
            <table className="w-full text-xs">
              <thead className="border-b border-slate-800 text-slate-500 text-left">
                <tr>
                  <th className="p-3">Question</th>
                  <th className="p-3">Ideal Grounded Answer</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Eval Score</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {training.map((ex) => (
                  <tr key={ex.id}>
                    <td className="p-3 text-white font-medium max-w-[260px]">{ex.question}</td>
                    <td className="p-3 text-slate-400 max-w-[320px]">{ex.idealAnswer}</td>
                    <td className="p-3 font-mono text-[10px] text-orange-400 uppercase">{ex.category}</td>
                    <td className="p-3 font-mono">
                      {ex.lastEvalScore !== null ? (
                        <span className={ex.lastEvalScore >= 60 ? 'text-emerald-400' : 'text-amber-400'}>{ex.lastEvalScore}%</span>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                    <td className="p-3"><StatusBadge status={ex.status === 'approved' ? 'active' : 'pending'} /></td>
                    <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                      {ex.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiCall(`/api/training/examples/${ex.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ workspaceId: data.activeWorkspaceId, status: 'approved' }),
                            });
                            await onRefresh();
                          }}
                          className="text-[10px] text-emerald-400 font-semibold cursor-pointer"
                        >
                          Approve
                        </button>
                      )}
                      <button aria-label="Delete"
                        type="button"
                        onClick={async () => {
                          await apiCall(`/api/training/examples/${ex.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                          await onRefresh();
                        }}
                        className="text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </div>
      )}

      {/* TAB 5: CHUNKS & DIAGNOSTICS */}
      {tab === 'diagnostics' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Documents', value: String(docs.length), color: 'text-white' },
              { label: 'Total Chunks', value: String(chunks.length), color: 'text-sky-400' },
              { label: 'Total Tokens', value: diagnostics.totalTokens.toLocaleString(), color: 'text-orange-400' },
              { label: 'Dense Vector %', value: `${diagnostics.vectorPct}%`, color: 'text-emerald-400' },
              { label: 'Avg Latency', value: diagnostics.avgLatency !== null ? `${diagnostics.avgLatency}ms` : '—', color: 'text-amber-300' },
              { label: 'RAG Success', value: diagnostics.successRate !== null ? `${diagnostics.successRate}%` : '—', color: 'text-emerald-400' },
            ].map((k) => (
              <Panel key={k.label} className="p-3.5">
                <div className="text-[10px] uppercase font-mono text-slate-500">{k.label}</div>
                <div className={`text-xl font-bold font-mono mt-1 ${k.color}`}>{k.value}</div>
              </Panel>
            ))}
          </div>

          <input value={chunkSearch} onChange={(e) => setChunkSearch(e.target.value)} className={inputCls} placeholder="Search indexed chunks by heading, text, scope, or hash…" />
          <Panel className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="border-b border-slate-800 text-slate-500 text-left">
                <tr>
                  <th className="p-3">Heading</th>
                  <th className="p-3">Scope</th>
                  <th className="p-3">Tokens</th>
                  <th className="p-3">Index Mode</th>
                  <th className="p-3">Hash</th>
                  <th className="p-3">Preview</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {chunks
                  .filter((c) => {
                    if (!chunkSearch.trim()) return true;
                    const q = chunkSearch.toLowerCase();
                    return c.heading.toLowerCase().includes(q) || c.content.toLowerCase().includes(q) || c.scope.toLowerCase().includes(q) || c.contentHash.includes(q);
                  })
                  .slice(0, 80)
                  .map((c) => (
                    <tr key={c.id}>
                      <td className="p-3 text-white font-medium">{c.heading}</td>
                      <td className="p-3 text-orange-400 text-[11px]">{c.scope}</td>
                      <td className="p-3 font-mono text-slate-300">{c.tokenCount}</td>
                      <td className="p-3 font-mono text-[10px] text-sky-300">{c.hasEmbedding ? c.embeddingModel : 'bm25-lexical'}</td>
                      <td className="p-3 font-mono text-[10px] text-slate-500">{c.contentHash}</td>
                      <td className="p-3 text-slate-400 max-w-xs truncate">{c.content}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </Panel>
        </div>
      )}

      {/* Document Editor Modal */}
      {editorOpen && (
        <ModalShell title={editingDoc ? 'Edit Knowledge Base Document' : 'New Knowledge Base Document'} onClose={() => setEditorOpen(false)} maxWidth="max-w-2xl">
          <form onSubmit={saveDocument} className="space-y-3 text-xs">
            <input required value={docForm.title} onChange={(e) => setDocForm((p) => ({ ...p, title: e.target.value }))} className={inputCls} placeholder="Document Title" />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select value={docForm.scope} onChange={(e) => setDocForm((p) => ({ ...p, scope: e.target.value }))} className={inputCls}>
                {KB_SCOPES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select value={docForm.category} onChange={(e) => setDocForm((p) => ({ ...p, category: e.target.value }))} className={inputCls}>
                {KB_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={docForm.status} onChange={(e) => setDocForm((p) => ({ ...p, status: e.target.value }))} className={inputCls}>
                <option value="published">Published</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>
              </select>
            </div>
            <input value={docForm.tags} onChange={(e) => setDocForm((p) => ({ ...p, tags: e.target.value }))} className={inputCls} placeholder="Tags (comma-separated, e.g. policy, finance, approvals)" />
            <input required value={docForm.summary} onChange={(e) => setDocForm((p) => ({ ...p, summary: e.target.value }))} className={inputCls} placeholder="Short executive summary" />
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-slate-700 bg-[#070b15] px-3 py-2">
              <span className="text-[11px] text-slate-400">Load content directly from a local Markdown or text file</span>
              <label className={`${btnSecondaryCls} cursor-pointer`}>
                <Upload className="h-3 w-3 text-sky-400" /> Upload .md / .txt
                <input type="file" accept=".md,.markdown,.txt,text/plain,text/markdown" onChange={handleUploadDocFile} className="hidden" />
              </label>
            </div>
            <textarea required rows={9} value={docForm.content} onChange={(e) => setDocForm((p) => ({ ...p, content: e.target.value }))} className={`${inputCls} font-mono`} placeholder="Full Markdown document content (# Headings create smart RAG chunk boundaries)…" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditorOpen(false)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>{editingDoc ? 'Save & Re-Index' : 'Create & Index'}</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Chunk Inspector Modal */}
      {inspectDocId && (
        <ModalShell title={`Indexed Chunks (${inspectedChunks.length})`} onClose={() => setInspectDocId(null)} maxWidth="max-w-2xl">
          <div className="space-y-2 max-h-[60vh] overflow-y-auto text-xs">
            {inspectedChunks.map((c) => (
              <div key={c.id} className="rounded-xl bg-[#070b15] border border-slate-800 p-3">
                <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                  <span className="text-orange-400">#{c.chunkIndex + 1} · {c.heading}</span>
                  <span className="text-slate-400">{c.tokenCount} tok · {c.hasEmbedding ? c.embeddingModel : 'bm25-lexical'} · {c.contentHash}</span>
                </div>
                <p className="text-slate-300 mt-1.5 whitespace-pre-wrap">{c.content}</p>
              </div>
            ))}
            {inspectedChunks.length === 0 && <div className="text-slate-500 text-center py-6">No chunks indexed yet.</div>}
          </div>
        </ModalShell>
      )}

      {/* Create / Edit Open-Source AI Provider Modal */}
      {newProviderOpen && (
        <ModalShell
          title={editingProvider ? `Edit AI Provider · ${editingProvider.name}` : 'Add Open-Source AI Provider (Ollama / vLLM / OpenAI-Compatible)'}
          onClose={() => { setNewProviderOpen(false); setEditingProvider(null); }}
          maxWidth="max-w-xl"
        >
          <form onSubmit={handleSaveProvider} className="space-y-3 text-xs">
            {!editingProvider && (
              <select
                value={providerForm.providerType}
                onChange={(e) => {
                  const preset = PROVIDER_TYPES.find((pt) => pt.value === e.target.value) ?? PROVIDER_TYPES[0];
                  setProviderForm((p) => ({
                    ...p,
                    providerType: preset.value,
                    baseUrl: preset.defaultUrl,
                    chatModel: preset.chat,
                    embeddingModel: preset.embed,
                    apiKeyEnvVar: preset.envHint,
                    name: p.name || preset.label,
                  }));
                }}
                className={inputCls}
              >
                {PROVIDER_TYPES.map((pt) => <option key={pt.value} value={pt.value}>{pt.label}</option>)}
              </select>
            )}
            <input required value={providerForm.name} onChange={(e) => setProviderForm((p) => ({ ...p, name: e.target.value }))} className={inputCls} placeholder="Display Name (e.g. Production Ollama / Groq Llama)" />
            <input
              required
              disabled={editingProvider?.providerType === 'gemini'}
              value={providerForm.baseUrl}
              onChange={(e) => setProviderForm((p) => ({ ...p, baseUrl: e.target.value }))}
              className={inputCls}
              placeholder="Base URL (use env:OLLAMA_BASE_URL or public https://...)"
            />
            <div className="grid grid-cols-2 gap-2">
              <input required value={providerForm.chatModel} onChange={(e) => setProviderForm((p) => ({ ...p, chatModel: e.target.value }))} className={inputCls} placeholder="Chat Model" />
              <input value={providerForm.embeddingModel} onChange={(e) => setProviderForm((p) => ({ ...p, embeddingModel: e.target.value }))} className={inputCls} placeholder="Embedding Model (optional)" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input value={providerForm.apiKeyEnvVar} onChange={(e) => setProviderForm((p) => ({ ...p, apiKeyEnvVar: e.target.value.toUpperCase() }))} className={inputCls} placeholder="Server Env Var Name (e.g. OPENAI_COMPAT_API_KEY)" />
              <input type="number" min={2048} value={providerForm.contextWindow} onChange={(e) => setProviderForm((p) => ({ ...p, contextWindow: Number(e.target.value) }))} className={inputCls} placeholder="Context Window" />
            </div>
            <textarea rows={2} value={providerForm.notes} onChange={(e) => setProviderForm((p) => ({ ...p, notes: e.target.value }))} className={inputCls} placeholder="Optional notes" />
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-2.5 text-[11px] text-amber-300 flex gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              Never paste raw API keys here. Provide only the server environment variable name.
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { setNewProviderOpen(false); setEditingProvider(null); }} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>{editingProvider ? 'Save Changes' : 'Register Provider'}</button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
