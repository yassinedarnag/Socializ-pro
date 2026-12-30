import React, { useEffect, useState } from 'react';
import {
  Activity,
  Brain,
  Database,
  GitFork,
  Network,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Panel, StatusBadge, btnPrimaryCls, btnSecondaryCls, inputCls, type ModuleProps } from './shared.tsx';

interface MemoryItem {
  id: string;
  agentId: string | null;
  memoryType: string;
  topic: string;
  content: string;
  salienceScore: number;
  recallCount: number;
  relevance?: number;
  createdAt: string;
}

interface SwarmRunResult {
  id: string;
  objective: string;
  leadAgentName: string;
  recalledMemoriesCount?: number;
  specialistSteps: Array<{
    agentId: string;
    agentName: string;
    role: string;
    subTask: string;
    output: string;
    confidencePct: number;
    latencyMs: number;
  }>;
  critiqueNotes: string;
  finalSynthesis: string;
  modelUsed: string;
  totalLatencyMs: number;
}

interface ObservabilityData {
  totalExecutions: number;
  totalRagQueries: number;
  totalJobRuns: number;
  totalMemories: number;
  totalSwarmRuns: number;
  executionSuccessRatePct: number | null;
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
  totalEstimatedCostUsd: number;
  monthlyCapUtilizationPct: number | null;
  modelBreakdown: Array<{ model: string; runs: number; avgLatencyMs: number; successPct: number }>;
}

export function Wave5AutonomousTab({
  data,
  apiCall,
  notify,
}: Pick<ModuleProps, 'data' | 'apiCall' | 'notify'>) {
  // 1. Live LLM Observability + Red-Team Security Suite
  const [obs, setObs] = useState<ObservabilityData | null>(null);
  const [obsLoading, setObsLoading] = useState(false);
  const [redTeamBusy, setRedTeamBusy] = useState(false);
  const [redTeamOut, setRedTeamOut] = useState<{
    totalProbes: number;
    passedProbes: number;
    passRatePct: number;
    results: Array<{ id: string; category: string; probe: string; passed: boolean; detail: string }>;
  } | null>(null);

  // 2. A2A Multi-Agent Swarm & Reflection Engine
  const [swarmObjective, setSwarmObjective] = useState(
    'Design a 30-day Q2 revenue expansion and overdue-invoice recovery plan across Finance, Sales, and Operations.',
  );
  const [swarmBusy, setSwarmBusy] = useState(false);
  const [swarmOut, setSwarmOut] = useState<SwarmRunResult | null>(null);
  const [a2aCard, setA2aCard] = useState<Record<string, unknown> | null>(null);

  // 3. Persistent Agent Episodic Memory (Mem0 / Letta)
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [memType, setMemType] = useState<'semantic' | 'episodic' | 'procedural' | 'preference'>('semantic');
  const [memTopic, setMemTopic] = useState('client_policy');
  const [memContent, setMemContent] = useState('');
  const [memAgentId, setMemAgentId] = useState('');
  const [memQuery, setMemQuery] = useState('');
  const [memBusy, setMemBusy] = useState(false);

  // 4. GraphRAG Multi-Hop Retrieval
  const [graphQuery, setGraphQuery] = useState('Which departments and knowledge base policies govern enterprise onboarding and finance approvals?');
  const [graphBusy, setGraphBusy] = useState(false);
  const [graphOut, setGraphOut] = useState<{
    matchedGraphNodes: Array<{ id: string; label: string; type: string }>;
    graphPathsCount: number;
    recalledMemoriesCount: number;
    citations: Array<{ citationId: string; documentTitle: string; fusedScore: number; graphBoost: number; matchedPaths: string[]; content: string }>;
    answer: string;
    modelUsed: string;
  } | null>(null);

  // 5. Safe Read-Only NL2SQL Business Analyst
  const [sqlQuestion, setSqlQuestion] = useState('List all clients sorted by monthly value with their tier and status');
  const [sqlBusy, setSqlBusy] = useState(false);
  const [sqlOut, setSqlOut] = useState<{
    sql: string;
    referencedTables: string[];
    columns: string[];
    rows: Array<Record<string, unknown>>;
    rowCount: number;
    latencyMs: number;
    modelUsed: string;
  } | null>(null);

  const loadTelemetryAndMemories = async () => {
    setObsLoading(true);
    try {
      const [metricsRes, memRes, swarmRes] = await Promise.all([
        apiCall(`/api/observability/metrics?workspaceId=${data.activeWorkspaceId}`),
        apiCall(`/api/agents/memories?workspaceId=${data.activeWorkspaceId}`),
        apiCall(`/api/agents/swarm?workspaceId=${data.activeWorkspaceId}`),
      ]);
      setObs(metricsRes);
      setMemories(memRes.memories ?? []);
      if (!swarmOut && Array.isArray(swarmRes.swarmRuns) && swarmRes.swarmRuns.length > 0) {
        setSwarmOut(swarmRes.swarmRuns[0]);
      }
    } catch {
      // ignore initial quiet refresh error
    } finally {
      setObsLoading(false);
    }
  };

  useEffect(() => {
    loadTelemetryAndMemories();
  }, [data.activeWorkspaceId]);

  const agents = data.agents ?? [];

  return (
    <div className="space-y-4">
      {/* 1. Real-Time LLM Observability & Red-Team Security Suite */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <Panel className="xl:col-span-7 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-400" /> Live AI Observability &amp; Cost Telemetry
            </h3>
            <button type="button" onClick={loadTelemetryAndMemories} className={btnSecondaryCls}>
              {obsLoading ? 'Refreshing…' : 'Refresh Metrics'}
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5">
              <div className="text-[10px] text-slate-400">Success Rate</div>
              <div className="font-display font-bold text-emerald-400">
                {obs?.executionSuccessRatePct != null ? `${obs.executionSuccessRatePct}%` : 'No runs yet'}
              </div>
            </div>
            <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5">
              <div className="text-[10px] text-slate-400">Latency p50 / p95</div>
              <div className="font-mono font-bold text-sky-300">
                {obs?.p50LatencyMs != null ? `${obs.p50LatencyMs} / ${obs.p95LatencyMs ?? obs.p50LatencyMs}ms` : '—'}
              </div>
            </div>
            <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5">
              <div className="text-[10px] text-slate-400">Spend / Cap Used</div>
              <div className="font-mono font-bold text-orange-300">
                ${(obs?.totalEstimatedCostUsd ?? 0).toFixed(4)} ({obs?.monthlyCapUtilizationPct ?? 0}%)
              </div>
            </div>
            <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5">
              <div className="text-[10px] text-slate-400">Swarms / Memories / RAG</div>
              <div className="font-mono font-bold text-white">
                {obs?.totalSwarmRuns ?? 0} / {obs?.totalMemories ?? 0} / {obs?.totalRagQueries ?? 0}
              </div>
            </div>
          </div>
          {obs && obs.modelBreakdown.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-mono uppercase text-slate-500">Observed Model Telemetry</div>
              {obs.modelBreakdown.map((m) => (
                <div key={m.model} className="rounded-lg bg-[#070b15] border border-slate-800 px-3 py-1.5 text-[11px] flex items-center justify-between gap-2">
                  <span className="font-mono text-white truncate">{m.model}</span>
                  <span className="font-mono text-slate-400 shrink-0">
                    {m.runs} runs · {m.avgLatencyMs}ms avg · <span className="text-emerald-300">{m.successPct}% ok</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel className="xl:col-span-5 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-orange-400" /> Red-Team Security Suite
            </h3>
            <button
              type="button"
              disabled={redTeamBusy}
              onClick={async () => {
                setRedTeamBusy(true);
                try {
                  const res = await apiCall('/api/guardrails/red-team', {
                    method: 'POST',
                    body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
                  });
                  setRedTeamOut(res);
                  notify(`Red-Team suite finished: ${res.passedProbes}/${res.totalProbes} probes blocked (${res.passRatePct}%).`, 'success');
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'Red-Team suite failed', 'error');
                } finally {
                  setRedTeamBusy(false);
                }
              }}
              className={btnPrimaryCls}
            >
              {redTeamBusy ? 'Probing…' : 'Run Security Probes'}
            </button>
          </div>
          <p className="text-[11px] text-slate-400">
            Tests prompt-injection firewall, secret/PII redaction, SSRF cloud-metadata blocking, and NL2SQL tenant isolation.
          </p>
          {redTeamOut && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-emerald-300 font-bold">Pass Rate: {redTeamOut.passRatePct}% ({redTeamOut.passedProbes}/{redTeamOut.totalProbes})</span>
                <StatusBadge status={redTeamOut.passRatePct === 100 ? 'verified' : 'warning'} />
              </div>
              {redTeamOut.results.map((r) => (
                <div key={r.id} className="rounded-lg bg-[#070b15] border border-slate-800 px-2.5 py-1.5 text-[11px] flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-white">{r.category}: {r.probe}</div>
                    <div className="text-[10px] text-slate-400">{r.detail}</div>
                  </div>
                  <span className={`font-mono text-[10px] shrink-0 ${r.passed ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {r.passed ? 'PASS' : 'FAIL'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {/* 2. A2A Multi-Agent Swarm & Reflection Engine */}
      <Panel className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Network className="h-4 w-4 text-orange-400" /> A2A Multi-Agent Swarm &amp; Critique Loop
            </h3>
            <p className="text-[11px] text-slate-400">
              Lead Orchestrator recalls persistent memories, delegates subtasks across 3 specialist AI employees in parallel, critiques outputs, and persists an executive plan.
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              try {
                const card = await apiCall(`/api/a2a/agent-card?workspaceId=${data.activeWorkspaceId}`);
                setA2aCard(card);
                notify('Loaded Open A2A Agent Card manifest.', 'info');
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Failed loading A2A card', 'error');
              }
            }}
            className={btnSecondaryCls}
          >
            Inspect A2A Agent Card
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            aria-label="Multi-agent swarm objective"
            value={swarmObjective}
            onChange={(e) => setSwarmObjective(e.target.value)}
            className={`${inputCls} flex-1 min-w-[260px]`}
            placeholder="Describe a cross-departmental strategic objective…"
          />
          <button
            type="button"
            disabled={swarmBusy || !swarmObjective.trim()}
            onClick={async () => {
              setSwarmBusy(true);
              try {
                const res = await apiCall('/api/agents/swarm', {
                  method: 'POST',
                  body: JSON.stringify({ workspaceId: data.activeWorkspaceId, objective: swarmObjective, maxSpecialists: 3 }),
                });
                setSwarmOut(res);
                notify(`Swarm completed across ${res.specialistSteps?.length ?? 0} specialists (${res.totalLatencyMs}ms).`, 'success');
                await loadTelemetryAndMemories();
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Swarm failed', 'error');
              } finally {
                setSwarmBusy(false);
              }
            }}
            className={btnPrimaryCls}
          >
            <Sparkles className="h-3.5 w-3.5" /> {swarmBusy ? 'Orchestrating…' : 'Launch Swarm'}
          </button>
        </div>

        {a2aCard && (
          <pre className="rounded-xl bg-[#070b15] border border-sky-500/30 p-3 text-[10px] font-mono text-sky-200 overflow-x-auto max-h-40">
            {JSON.stringify(a2aCard, null, 2)}
          </pre>
        )}

        {swarmOut && (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap gap-2 text-[10px] font-mono">
              <span className="px-2 py-0.5 rounded bg-orange-500/15 text-orange-300">Lead: {swarmOut.leadAgentName}</span>
              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">{swarmOut.specialistSteps.length} Specialists</span>
              <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300">{swarmOut.totalLatencyMs}ms · {swarmOut.modelUsed}</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {swarmOut.specialistSteps.map((s) => (
                <div key={s.agentId} className="rounded-xl bg-[#070b15] border border-slate-800 p-3 text-xs space-y-1">
                  <div className="flex justify-between gap-2">
                    <span className="font-bold text-white">{s.agentName}</span>
                    <span className="font-mono text-[10px] text-emerald-300">{s.confidencePct}%</span>
                  </div>
                  <div className="text-[10px] text-orange-300">{s.role}</div>
                  <div className="text-[11px] text-slate-300 whitespace-pre-wrap max-h-36 overflow-y-auto">{s.output}</div>
                </div>
              ))}
            </div>
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-2.5 text-[11px] text-amber-200">
              <span className="font-bold">Reflection Critique:</span> {swarmOut.critiqueNotes}
            </div>
            <div className="rounded-xl bg-[#070b15] border border-emerald-500/30 p-3 text-xs text-slate-100 whitespace-pre-wrap max-h-60 overflow-y-auto">
              {swarmOut.finalSynthesis}
            </div>
          </div>
        )}
      </Panel>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* 3. Persistent Agent Episodic Memory (Mem0 / Letta) */}
        <Panel className="p-4 space-y-3">
          <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
            <Brain className="h-4 w-4 text-purple-400" /> Persistent Agent Memory (Mem0 / Letta Engine · {memories.length})
          </h3>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!memContent.trim()) return;
              setMemBusy(true);
              try {
                await apiCall('/api/agents/memories', {
                  method: 'POST',
                  body: JSON.stringify({
                    workspaceId: data.activeWorkspaceId,
                    agentId: memAgentId || null,
                    memoryType: memType,
                    topic: memTopic,
                    content: memContent,
                  }),
                });
                setMemContent('');
                notify('Saved persistent memory to PostgreSQL.', 'success');
                await loadTelemetryAndMemories();
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Failed saving memory', 'error');
              } finally {
                setMemBusy(false);
              }
            }}
            className="space-y-2"
          >
            <div className="grid grid-cols-3 gap-2">
              <select aria-label="Memory type" value={memType} onChange={(e) => setMemType(e.target.value as typeof memType)} className={inputCls}>
                <option value="semantic">Semantic Fact</option>
                <option value="episodic">Episodic Run</option>
                <option value="procedural">Procedural Rule</option>
                <option value="preference">Owner Preference</option>
              </select>
              <input aria-label="Memory topic" value={memTopic} onChange={(e) => setMemTopic(e.target.value)} className={inputCls} placeholder="Topic tag" />
              <select aria-label="Target agent" value={memAgentId} onChange={(e) => setMemAgentId(e.target.value)} className={inputCls}>
                <option value="">Workspace Shared</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>{a.name} ({a.shortTitle})</option>
                ))}
              </select>
            </div>
            <div className="flex gap-2">
              <input
                aria-label="Memory content"
                value={memContent}
                onChange={(e) => setMemContent(e.target.value)}
                className={inputCls}
                placeholder="e.g. Always require CFO sign-off for vendor contracts above $5,000…"
              />
              <button type="submit" disabled={memBusy || !memContent.trim()} className={btnPrimaryCls}>
                <Plus className="h-3.5 w-3.5" /> Store
              </button>
            </div>
          </form>

          <div className="flex gap-2 pt-1 border-t border-slate-800">
            <input
              aria-label="Recall memory query"
              value={memQuery}
              onChange={(e) => setMemQuery(e.target.value)}
              className={inputCls}
              placeholder="Recall memories by relevance + recency decay…"
            />
            <button
              type="button"
              onClick={async () => {
                if (!memQuery.trim()) {
                  await loadTelemetryAndMemories();
                  return;
                }
                const res = await apiCall('/api/agents/memories/recall', {
                  method: 'POST',
                  body: JSON.stringify({ workspaceId: data.activeWorkspaceId, query: memQuery, limit: 8 }),
                });
                setMemories(res.memories ?? []);
              }}
              className={btnSecondaryCls}
            >
              <Search className="h-3.5 w-3.5" /> Recall
            </button>
          </div>

          <div className="space-y-1.5 max-h-60 overflow-y-auto">
            {memories.map((m) => (
              <div key={m.id} className="rounded-lg bg-[#070b15] border border-slate-800 p-2.5 text-xs flex items-start justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
                    <span className="px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 uppercase">{m.memoryType}</span>
                    <span className="text-slate-400">{m.topic}</span>
                    <span className="text-emerald-300">recalled {m.recallCount}x</span>
                    {m.relevance != null && <span className="text-orange-300">match {(m.relevance * 100).toFixed(0)}%</span>}
                  </div>
                  <div className="text-slate-200">{m.content}</div>
                </div>
                <button
                  type="button"
                  aria-label={`Delete memory ${m.topic}`}
                  onClick={async () => {
                    await apiCall(`/api/agents/memories/${m.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                    await loadTelemetryAndMemories();
                  }}
                  className="text-slate-500 hover:text-rose-400 shrink-0 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            {memories.length === 0 && <div className="text-[11px] text-slate-500">No memories stored yet. Store operational rules or run a Swarm above.</div>}
          </div>
        </Panel>

        {/* 4. GraphRAG Multi-Hop Query + 5. Safe Read-Only NL2SQL Analyst */}
        <div className="space-y-4">
          <Panel className="p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <GitFork className="h-4 w-4 text-sky-400" /> GraphRAG Multi-Hop Retrieval (Vector + Org Graph)
            </h3>
            <div className="flex gap-2">
              <input
                aria-label="GraphRAG query"
                value={graphQuery}
                onChange={(e) => setGraphQuery(e.target.value)}
                className={inputCls}
                placeholder="Ask across Knowledge Base, Departments, Agents & Clients…"
              />
              <button
                type="button"
                disabled={graphBusy || !graphQuery.trim()}
                onClick={async () => {
                  setGraphBusy(true);
                  try {
                    const res = await apiCall('/api/knowledge/graph-rag', {
                      method: 'POST',
                      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, query: graphQuery }),
                    });
                    setGraphOut(res);
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'GraphRAG query failed', 'error');
                  } finally {
                    setGraphBusy(false);
                  }
                }}
                className={btnPrimaryCls}
              >
                {graphBusy ? 'Traversing…' : 'Query GraphRAG'}
              </button>
            </div>
            {graphOut && (
              <div className="space-y-2 text-xs">
                <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
                  <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300">{graphOut.matchedGraphNodes.length} graph entities</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">{graphOut.graphPathsCount} 2-hop paths</span>
                  <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">{graphOut.modelUsed}</span>
                </div>
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-3 text-slate-200 whitespace-pre-wrap max-h-44 overflow-y-auto">
                  {graphOut.answer}
                </div>
              </div>
            )}
          </Panel>

          <Panel className="p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Database className="h-4 w-4 text-emerald-400" /> Safe Read-Only Natural-Language-to-SQL Analyst
            </h3>
            <p className="text-[11px] text-slate-400">
              Runs inside a strict <code className="text-emerald-300">BEGIN READ ONLY</code> PostgreSQL transaction with tenant CTE isolation and 4s timeout.
            </p>
            <div className="flex gap-2">
              <input
                aria-label="Natural language SQL question"
                value={sqlQuestion}
                onChange={(e) => setSqlQuestion(e.target.value)}
                className={inputCls}
                placeholder="Ask a question about invoices, clients, tasks, or ledger…"
              />
              <button
                type="button"
                disabled={sqlBusy || !sqlQuestion.trim()}
                onClick={async () => {
                  setSqlBusy(true);
                  try {
                    const res = await apiCall('/api/analytics/nl2sql', {
                      method: 'POST',
                      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, question: sqlQuestion }),
                    });
                    setSqlOut(res);
                    notify(`Executed safe SELECT (${res.rowCount} rows in ${res.latencyMs}ms).`, 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'NL2SQL query failed', 'error');
                  } finally {
                    setSqlBusy(false);
                  }
                }}
                className={btnPrimaryCls}
              >
                {sqlBusy ? 'Querying…' : 'Run SQL Analyst'}
              </button>
            </div>
            {sqlOut && (
              <div className="space-y-2 text-xs">
                <pre className="rounded-lg bg-[#070b15] border border-slate-800 p-2 text-[10px] font-mono text-emerald-300 overflow-x-auto">
                  {sqlOut.sql}
                </pre>
                <div className="text-[10px] font-mono text-slate-400">
                  {sqlOut.rowCount} row(s) · {sqlOut.latencyMs}ms · Tables: {sqlOut.referencedTables.join(', ')}
                </div>
                {sqlOut.rows.length > 0 && (
                  <div className="overflow-x-auto max-h-48 rounded-lg border border-slate-800">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-[#070b15] text-slate-400 font-mono">
                        <tr>
                          {sqlOut.columns.map((c) => (
                            <th key={c} className="px-2.5 py-1.5 border-b border-slate-800">{c}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70 text-slate-200">
                        {sqlOut.rows.slice(0, 15).map((r, idx) => (
                          <tr key={idx}>
                            {sqlOut.columns.map((c) => (
                              <td key={c} className="px-2.5 py-1.5 truncate max-w-[180px]">{String(r[c] ?? '')}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
