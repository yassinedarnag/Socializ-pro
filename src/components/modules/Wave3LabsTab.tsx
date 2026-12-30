import React, { useState } from 'react';
import {
  Users,
  Braces,
  Share2,
  Languages,
  Box,
  TableProperties,
  CheckCircle2,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { LABS_ENABLED } from '../../config/features.ts';
import { Panel, btnPrimaryCls, btnSecondaryCls, inputCls, type ModuleProps } from './shared.tsx';

interface GraphNode {
  id: string;
  label: string;
  type: 'department' | 'agent' | 'client' | 'knowledge';
  meta: string;
}

interface GraphEdge {
  source: string;
  target: string;
  relation: string;
}

interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
  metrics: {
    nodeCount: number;
    edgeCount: number;
    hubs: Array<{ id: string; label: string; type: string; degree: number }>;
    orphanIds: string[];
  };
}

const LANG_OPTIONS = ['French', 'Arabic', 'Moroccan Darija', 'Spanish', 'German', 'Portuguese', 'Chinese', 'Japanese'];

const NODE_COLORS: Record<string, string> = {
  department: '#f97316',
  agent: '#a855f7',
  client: '#0ea5e9',
  knowledge: '#10b981',
};

export function Wave3LabsTab({
  data,
  onRefresh,
  apiCall,
  notify,
}: Pick<ModuleProps, 'data' | 'onRefresh' | 'apiCall' | 'notify'>) {
  // 1. Meeting Diarization
  const [meetTitle, setMeetTitle] = useState('Weekly Executive Alignment');
  const [meetTranscript, setMeetTranscript] = useState(
    '[00:00] Yassine: Let us review Q1 paid acquisition budget and confirm the client onboarding checklist.\n[00:40] Nadia: Agreed. I will finalize the social content calendar and prepare 3 Reels storyboards by Friday.\n[01:20] Marcus: We need to follow up on the overdue Atlas invoice before approving extra spend.',
  );
  const [meetBusy, setMeetBusy] = useState(false);
  const [meetOut, setMeetOut] = useState<{
    summary: string;
    sentiment: string;
    totalWords: number;
    estimatedMinutes: number;
    modelUsed: string;
    speakers: Array<{ speaker: string; turns: number; wordCount: number; sharePct: number }>;
    decisions: string[];
    actionItems: Array<{ task: string; owner: string; priority: 'low' | 'medium' | 'high' }>;
  } | null>(null);

  // 2. Structured Schema Extractor
  const [extSchema, setExtSchema] = useState<'lead' | 'invoice' | 'contract_terms' | 'pii_entities' | 'custom_json'>('contract_terms');
  const [extText, setExtText] = useState(
    'Master Services Agreement between MULTIVERSE ADVANCE and Atlas Property Ventures, effective 2027-01-01, annual retainer $42,000 USD, Net 30 payment terms, 30-day termination notice. Contact: finance@atlasproperty.ma.',
  );
  const [extCustom, setExtCustom] = useState('{"vendor":"","amount":"","dueDate":"","risks":[]}');
  const [extBusy, setExtBusy] = useState(false);
  const [extOut, setExtOut] = useState<{
    extracted: Record<string, unknown>;
    deterministicEntities: Record<string, string[]>;
    missingFields: string[];
    modelUsed: string;
  } | null>(null);

  // 3. Workspace Knowledge Graph
  const [graphBusy, setGraphBusy] = useState(false);
  const [graphData, setGraphData] = useState<GraphData | null>(null);

  // 4. Batch Private Translator (NLLB-200)
  const [trText, setTrText] = useState('MULTIVERSE ADVANCE unites 18 AI-operated departments with a live PostgreSQL double-entry ledger.');
  const [trLangs, setTrLangs] = useState<string[]>(['French', 'Arabic', 'Spanish']);
  const [trGlossary, setTrGlossary] = useState('MULTIVERSE ADVANCE, PostgreSQL');
  const [trBusy, setTrBusy] = useState(false);
  const [trOut, setTrOut] = useState<Array<{ language: string; translation: string; engine: string }> | null>(null);

  // 5. 3D Asset Generator (Hunyuan3D-2 / TRELLIS / TripoSR)
  const [assetPrompt, setAssetPrompt] = useState('Minimalist matte-black executive hardware hub with subtle amber rim lighting');
  const [assetStyle, setAssetStyle] = useState('Studio PBR product render');
  const [assetBusy, setAssetBusy] = useState(false);
  const [assetOut, setAssetOut] = useState<{ mode: string; model: string; assetUrl: string; spec: Record<string, unknown> | null; notice: string } | null>(null);

  // 6. Tabular Statistical & Anomaly Diagnostics
  const [tabDataset, setTabDataset] = useState<'invoices' | 'clients' | 'opportunities' | 'tickets' | 'journal_entries'>('invoices');
  const [tabBusy, setTabBusy] = useState(false);
  const [tabOut, setTabOut] = useState<{
    dataset: string;
    rowCount: number;
    totalAnomalies: number;
    commentary: string;
    columns: Array<{
      column: string;
      count: number;
      missingPct: number;
      mean: number;
      stdDev: number;
      min: number;
      max: number;
      outliers: Array<{ rowLabel: string; value: number; zScore: number }>;
    }>;
  } | null>(null);

  const toggleLang = (lang: string) => {
    setTrLangs((prev) => (prev.includes(lang) ? prev.filter((l) => l !== lang) : [...prev, lang]));
  };

  const createTaskFromAction = async (item: { task: string; owner: string; priority: 'low' | 'medium' | 'high' }) => {
    try {
      await apiCall('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: data.activeWorkspaceId,
          title: item.task.slice(0, 120),
          description: `Extracted from meeting "${meetTitle}" (Suggested owner: ${item.owner}).`,
          priority: item.priority,
          status: 'todo',
        }),
      });
      notify('Action item sent to Task Center.', 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to create task', 'error');
    }
  };

  const renderGraphSvg = (g: GraphData) => {
    const shown = g.nodes.slice(0, 48);
    const groups: Record<GraphNode['type'], GraphNode[]> = {
      department: shown.filter((n) => n.type === 'department'),
      agent: shown.filter((n) => n.type === 'agent'),
      client: shown.filter((n) => n.type === 'client'),
      knowledge: shown.filter((n) => n.type === 'knowledge'),
    };
    const idPos = new Map<string, { x: number; y: number }>();
    const cx = 380;
    const cy = 185;
    const placeRing = (list: GraphNode[], rx: number, ry: number, offsetRad = 0) => {
      list.forEach((n, i) => {
        const angle = (i / Math.max(1, list.length)) * Math.PI * 2 - Math.PI / 2 + offsetRad;
        idPos.set(n.id, { x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry });
      });
    };
    placeRing(groups.department, 105, 62, 0.1);
    placeRing(groups.agent, 255, 138, 0.05);
    placeRing(groups.client, 330, 155, -0.4);
    placeRing(groups.knowledge, 195, 105, 0.35);

    const degreeMap = new Map<string, number>();
    for (const e of g.edges) {
      degreeMap.set(e.source, (degreeMap.get(e.source) ?? 0) + 1);
      degreeMap.set(e.target, (degreeMap.get(e.target) ?? 0) + 1);
    }

    return (
      <svg viewBox="0 0 760 370" className="w-full h-80 rounded-xl bg-[#070b15] border border-slate-800">
        {g.edges.map((e, idx) => {
          const a = idPos.get(e.source);
          const b = idPos.get(e.target);
          if (!a || !b) return null;
          return <line key={idx} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#475569" strokeWidth="1" strokeOpacity="0.45" />;
        })}
        {shown.map((n) => {
          const p = idPos.get(n.id)!;
          const color = NODE_COLORS[n.type] || '#94a3b8';
          const deg = degreeMap.get(n.id) ?? 0;
          const r = n.type === 'department' ? 7 : n.type === 'knowledge' ? 6.5 : 5;
          const showLabel = n.type === 'client' || n.type === 'knowledge' || deg >= 3;
          return (
            <g key={n.id}>
              <circle cx={p.x} cy={p.y} r={r} fill={color} stroke="#070b15" strokeWidth="1.5">
                <title>{`${n.type.toUpperCase()}: ${n.label} (${n.meta}) · ${deg} links`}</title>
              </circle>
              {showLabel && (
                <text x={p.x} y={p.y - r - 4} textAnchor="middle" fill="#cbd5e1" fontSize="9" className="select-none">
                  {n.label.length > 15 ? `${n.label.slice(0, 14)}…` : n.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    );
  };

  return (
    <div className="space-y-4">
      {/* Row 1: Meeting Diarization + Zero-Shot Structured Extractor */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Panel className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Users className="h-4 w-4 text-orange-400" /> Meeting Diarization &amp; Action Items
            </h3>
            <span className="text-[10px] font-mono text-slate-400">pyannote / WhisperX flow</span>
          </div>
          <input value={meetTitle} onChange={(e) => setMeetTitle(e.target.value)} placeholder="Meeting title" className={inputCls} />
          <textarea value={meetTranscript} onChange={(e) => setMeetTranscript(e.target.value)} rows={4} className={inputCls} placeholder="Speaker: transcript line..." />
          <button
            type="button"
            disabled={meetBusy}
            onClick={async () => {
              setMeetBusy(true);
              try {
                const res = await apiCall('/api/media/diarize-meeting', {
                  method: 'POST',
                  body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: meetTitle, transcript: meetTranscript }),
                });
                setMeetOut(res);
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Meeting analysis failed', 'error');
              } finally {
                setMeetBusy(false);
              }
            }}
            className={btnPrimaryCls}
          >
            {meetBusy ? 'Analyzing Speakers…' : 'Analyze Meeting'}
          </button>
          {meetOut && (
            <div className="space-y-2.5 text-xs">
              <div className="rounded-xl bg-[#070b15] border border-slate-800 p-3 space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                  <span>{meetOut.totalWords} words · ~{meetOut.estimatedMinutes} min · {meetOut.sentiment}</span>
                  <span>{meetOut.modelUsed}</span>
                </div>
                <p className="text-slate-200">{meetOut.summary}</p>
              </div>
              <div className="space-y-1.5">
                {meetOut.speakers.map((s) => (
                  <div key={s.speaker} className="space-y-0.5">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-200 font-medium">{s.speaker} ({s.turns} turns)</span>
                      <span className="font-mono text-orange-300">{s.sharePct}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div className="h-full bg-orange-500 rounded-full" style={{ width: `${Math.min(100, s.sharePct)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
              {meetOut.decisions.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-mono uppercase text-emerald-400">Key Decisions</div>
                  {meetOut.decisions.map((d, i) => (
                    <div key={i} className="flex items-start gap-1.5 text-[11px] text-slate-300">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" /> {d}
                    </div>
                  ))}
                </div>
              )}
              {meetOut.actionItems.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-mono uppercase text-sky-400">Action Items</div>
                  {meetOut.actionItems.map((a, i) => (
                    <div key={i} className="rounded-lg bg-[#070b15] border border-slate-800 p-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-slate-200 truncate">{a.task}</div>
                        <div className="text-[10px] font-mono text-slate-500">{a.owner} · {a.priority}</div>
                      </div>
                      <button type="button" onClick={() => void createTaskFromAction(a)} className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-[10px] font-semibold cursor-pointer">
                        <Plus className="h-3 w-3" /> Task
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Panel>

        <Panel className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Braces className="h-4 w-4 text-purple-400" /> Zero-Shot Schema Extractor
            </h3>
            <span className="text-[10px] font-mono text-slate-400">NuExtract 1.5 / GLiNER</span>
          </div>
          <select value={extSchema} onChange={(e) => setExtSchema(e.target.value as typeof extSchema)} className={inputCls}>
            <option value="contract_terms">Schema: Contract Terms</option>
            <option value="lead">Schema: Sales Lead Profile</option>
            <option value="invoice">Schema: Invoice Fields</option>
            <option value="pii_entities">Schema: PII &amp; Compliance Entities</option>
            <option value="custom_json">Schema: Custom JSON Template</option>
          </select>
          {extSchema === 'custom_json' && (
            <input value={extCustom} onChange={(e) => setExtCustom(e.target.value)} className={`${inputCls} font-mono text-[11px]`} />
          )}
          <textarea value={extText} onChange={(e) => setExtText(e.target.value)} rows={4} className={inputCls} placeholder="Paste contract, RFP, email, or lead notes..." />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={extBusy}
              onClick={async () => {
                setExtBusy(true);
                try {
                  const res = await apiCall('/api/extract/structured', {
                    method: 'POST',
                    body: JSON.stringify({
                      workspaceId: data.activeWorkspaceId,
                      text: extText,
                      schemaType: extSchema,
                      customSchema: extSchema === 'custom_json' ? extCustom : undefined,
                    }),
                  });
                  setExtOut(res);
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'Extraction failed', 'error');
                } finally {
                  setExtBusy(false);
                }
              }}
              className={btnPrimaryCls}
            >
              {extBusy ? 'Extracting JSON…' : 'Extract Structured JSON'}
            </button>
            {extOut && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiCall('/api/knowledge/documents', {
                      method: 'POST',
                      body: JSON.stringify({
                        workspaceId: data.activeWorkspaceId,
                        title: `Extracted ${extSchema} (${new Date().toISOString().slice(0, 10)})`,
                        scope: 'Company Policies',
                        category: 'research',
                        content: JSON.stringify(extOut.extracted, null, 2),
                      }),
                    });
                    notify('Saved extracted JSON into Knowledge Base.', 'success');
                    await onRefresh();
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Save failed', 'error');
                  }
                }}
                className={btnSecondaryCls}
              >
                Save to KB
              </button>
            )}
          </div>
          {extOut && (
            <div className="space-y-2 text-xs">
              <div className="text-[10px] font-mono text-slate-400">Engine: {extOut.modelUsed} {extOut.missingFields.length > 0 ? `· Missing: ${extOut.missingFields.join(', ')}` : '· All fields filled'}</div>
              <pre className="rounded-xl bg-[#070b15] border border-slate-800 p-3 text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-52">
                {JSON.stringify(extOut.extracted, null, 2)}
              </pre>
            </div>
          )}
        </Panel>
      </div>

      {/* Row 2: Interactive Knowledge Graph */}
      <Panel className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Share2 className="h-4 w-4 text-emerald-400" /> Workspace Knowledge Graph (GLiREL / Entity Relations)
            </h3>
            <p className="text-[11px] text-slate-400">Live connections across Departments, AI Employees, Clients, and Knowledge Base documents.</p>
          </div>
          <button
            type="button"
            disabled={graphBusy}
            onClick={async () => {
              setGraphBusy(true);
              try {
                const res = await apiCall('/api/knowledge/graph', {
                  method: 'POST',
                  body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
                });
                setGraphData(res);
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Graph build failed', 'error');
              } finally {
                setGraphBusy(false);
              }
            }}
            className={btnPrimaryCls}
          >
            <RefreshCw className="h-3.5 w-3.5" /> {graphBusy ? 'Building Graph…' : 'Build Knowledge Graph'}
          </button>
        </div>
        {graphData && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-8 space-y-2">
              {renderGraphSvg(graphData)}
              <div className="flex flex-wrap gap-3 text-[10px] font-mono text-slate-400">
                {Object.entries(NODE_COLORS).map(([t, c]) => (
                  <span key={t} className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c }} /> {t}
                  </span>
                ))}
              </div>
            </div>
            <div className="xl:col-span-4 space-y-2 text-xs">
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-center">
                  <div className="text-lg font-bold text-white font-mono">{graphData.metrics.nodeCount}</div>
                  <div className="text-[10px] text-slate-400">Nodes</div>
                </div>
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-center">
                  <div className="text-lg font-bold text-emerald-400 font-mono">{graphData.metrics.edgeCount}</div>
                  <div className="text-[10px] text-slate-400">Relations</div>
                </div>
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-center">
                  <div className="text-lg font-bold text-amber-400 font-mono">{graphData.metrics.orphanIds.length}</div>
                  <div className="text-[10px] text-slate-400">Orphans</div>
                </div>
              </div>
              <div className="text-[10px] font-mono uppercase text-slate-400 pt-1">Top Connected Hubs</div>
              <div className="space-y-1.5">
                {graphData.metrics.hubs.map((h) => (
                  <div key={h.id} className="rounded-lg bg-[#070b15] border border-slate-800 px-3 py-2 flex items-center justify-between">
                    <span className="text-slate-200 truncate">{h.label} <span className="text-[10px] text-slate-500">({h.type})</span></span>
                    <span className="font-mono text-orange-300 shrink-0">{h.degree} links</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Panel>

      {/* Row 3: Batch Translator + 3D Asset Studio + Tabular Diagnostics */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel className="p-4 space-y-3">
          <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
            <Languages className="h-4 w-4 text-sky-400" /> Batch Private Translator
          </h3>
          <textarea value={trText} onChange={(e) => setTrText(e.target.value)} rows={3} className={inputCls} />
          <div className="flex flex-wrap gap-1">
            {LANG_OPTIONS.map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => toggleLang(lang)}
                className={`px-2 py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                  trLangs.includes(lang) ? 'bg-sky-500 text-white' : 'bg-[#070b15] border border-slate-800 text-slate-400'
                }`}
              >
                {lang}
              </button>
            ))}
          </div>
          <input value={trGlossary} onChange={(e) => setTrGlossary(e.target.value)} placeholder="Locked glossary terms (comma separated)" className={inputCls} />
          <button
            type="button"
            disabled={trBusy}
            onClick={async () => {
              setTrBusy(true);
              try {
                const res = await apiCall('/api/media/translate-text', {
                  method: 'POST',
                  body: JSON.stringify({
                    workspaceId: data.activeWorkspaceId,
                    text: trText,
                    targetLanguages: trLangs,
                    glossary: trGlossary.split(',').map((s) => s.trim()).filter(Boolean),
                  }),
                });
                setTrOut(res.translations ?? []);
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Translation failed', 'error');
              } finally {
                setTrBusy(false);
              }
            }}
            className={btnPrimaryCls}
          >
            {trBusy ? 'Translating…' : 'Translate Batch (NLLB / LLM)'}
          </button>
          {trOut && (
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {trOut.map((t) => (
                <div key={t.language} className="rounded-lg bg-[#070b15] border border-slate-800 p-2.5 text-xs space-y-1">
                  <div className="flex justify-between text-[10px] font-mono text-sky-400">
                    <span>{t.language}</span>
                    <span className="text-slate-500">{t.engine}</span>
                  </div>
                  <p className="text-slate-200">{t.translation}</p>
                </div>
              ))}
            </div>
          )}
        </Panel>

        {LABS_ENABLED && (
        <Panel className="p-4 space-y-3">
          <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
            <Box className="h-4 w-4 text-amber-400" /> 3D &amp; Spatial Studio
          </h3>
          <textarea value={assetPrompt} onChange={(e) => setAssetPrompt(e.target.value)} rows={3} className={inputCls} placeholder="Describe 3D product, logo, or spatial scene..." />
          <input value={assetStyle} onChange={(e) => setAssetStyle(e.target.value)} className={inputCls} placeholder="Render style" />
          <button
            type="button"
            disabled={assetBusy}
            onClick={async () => {
              setAssetBusy(true);
              try {
                const res = await apiCall('/api/media/generate-3d', {
                  method: 'POST',
                  body: JSON.stringify({ workspaceId: data.activeWorkspaceId, prompt: assetPrompt, style: assetStyle }),
                });
                setAssetOut(res);
                notify('Saved 3D output to Media Library.', 'success');
                await onRefresh();
              } catch (err) {
                notify(err instanceof Error ? err.message : '3D generation failed', 'error');
              } finally {
                setAssetBusy(false);
              }
            }}
            className={btnPrimaryCls}
          >
            {assetBusy ? 'Generating 3D…' : 'Generate 3D Asset / Spec'}
          </button>
          {assetOut && (
            <div className="space-y-2 text-xs">
              <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-2 text-[11px] text-amber-200">{assetOut.notice}</div>
              {assetOut.spec && (
                <pre className="rounded-lg bg-[#070b15] border border-slate-800 p-2.5 text-[10px] font-mono text-slate-300 overflow-x-auto max-h-44">
                  {JSON.stringify(assetOut.spec, null, 2)}
                </pre>
              )}
            </div>
          )}
        </Panel>
        )}

        <Panel className="p-4 space-y-3">
          <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
            <TableProperties className="h-4 w-4 text-rose-400" /> Tabular Anomaly Diagnostics
          </h3>
          <select value={tabDataset} onChange={(e) => setTabDataset(e.target.value as typeof tabDataset)} className={inputCls}>
            <option value="invoices">SQL Table: Invoices</option>
            <option value="clients">SQL Table: Clients</option>
            <option value="opportunities">SQL Table: Opportunities</option>
            <option value="tickets">SQL Table: Support Tickets</option>
            <option value="journal_entries">SQL Table: Journal Entries</option>
          </select>
          <button
            type="button"
            disabled={tabBusy}
            onClick={async () => {
              setTabBusy(true);
              try {
                const res = await apiCall('/api/analytics/tabular-diagnostics', {
                  method: 'POST',
                  body: JSON.stringify({ workspaceId: data.activeWorkspaceId, dataset: tabDataset }),
                });
                setTabOut(res);
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Diagnostics failed', 'error');
              } finally {
                setTabBusy(false);
              }
            }}
            className={btnPrimaryCls}
          >
            {tabBusy ? 'Scanning SQL Table…' : 'Run Anomaly Scan'}
          </button>
          {tabOut && (
            <div className="space-y-2 text-xs">
              <div className="rounded-lg bg-[#070b15] border border-slate-800 p-2.5 text-slate-200">
                <div className="text-[10px] font-mono text-rose-300 mb-1">{tabOut.rowCount} rows · {tabOut.totalAnomalies} z-score anomalies</div>
                {tabOut.commentary}
              </div>
              {tabOut.columns.map((c) => (
                <div key={c.column} className="rounded-lg bg-[#070b15] border border-slate-800 p-2 text-[11px] font-mono space-y-1">
                  <div className="flex justify-between text-white">
                    <span>{c.column}</span>
                    <span className="text-slate-400">mean {c.mean} · sd {c.stdDev}</span>
                  </div>
                  <div className="text-[10px] text-slate-400">min {c.min} · max {c.max} · missing {c.missingPct}%</div>
                  {c.outliers.map((o, i) => (
                    <div key={i} className="text-[10px] text-rose-300">Outlier: {o.rowLabel} = {o.value} (z={o.zScore})</div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
