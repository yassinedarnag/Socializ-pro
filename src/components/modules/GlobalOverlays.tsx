import { useDialog } from '../useDialog.ts';
import React, { useEffect, useState } from 'react';
import { Search, Sparkles, X, CheckCircle2, XCircle, Send } from 'lucide-react';
import type { ApprovalRecord, BosBootstrapPayload, NavModuleId, SearchHit } from '../../types/bos.ts';
import { formatCurrency } from '../../utils/bosMetrics.ts';
import { ModalShell, StatusBadge, btnPrimaryCls, btnSecondaryCls, inputCls } from './shared.tsx';

export function GlobalSearchModal({
  workspaceId,
  apiCall,
  onNavigate,
  onClose,
}: {
  workspaceId: string;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  onNavigate: (mod: NavModuleId) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      if (!q.trim()) {
        setHits([]);
        return;
      }
      setLoading(true);
      try {
        const res = await apiCall(`/api/search?workspaceId=${workspaceId}&q=${encodeURIComponent(q.trim())}`);
        setHits(res.hits || []);
      } finally {
        setLoading(false);
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [q, workspaceId, apiCall]);

  const types = Array.from(new Set(hits.map((h) => h.type)));
  const visibleHits = typeFilter === 'all' ? hits : hits.filter((h) => h.type === typeFilter);

  return (
    <ModalShell title="Global Workspace Search" onClose={onClose}>
      <div className="relative">
        <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search AI agents, departments, tasks, clients, invoices, SOPs…"
          className={`${inputCls} pl-9`}
        />
      </div>
      {types.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {['all', ...types].map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`px-2 py-0.5 rounded-md text-[10px] font-mono uppercase cursor-pointer ${
                typeFilter === t ? 'bg-orange-500 text-white' : 'bg-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              {t} {t === 'all' ? `(${hits.length})` : `(${hits.filter((h) => h.type === t).length})`}
            </button>
          ))}
        </div>
      )}
      <div className="mt-3 max-h-72 overflow-y-auto space-y-1.5">
        {loading && <div className="text-xs text-slate-500 py-4 text-center">Searching PostgreSQL…</div>}
        {!loading && visibleHits.map((h) => (
          <button
            key={`${h.type}-${h.id}`}
            type="button"
            onClick={() => {
              onNavigate(h.module);
              onClose();
            }}
            className="w-full text-left flex items-center justify-between gap-3 rounded-xl bg-[#070b15] border border-slate-800 hover:border-orange-500/50 p-2.5 cursor-pointer"
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">{h.title}</div>
              <div className="text-[10px] text-slate-400 truncate">{h.subtitle}</div>
            </div>
            <span className="font-mono text-[9px] uppercase px-1.5 py-0.5 rounded bg-slate-800 text-orange-400 shrink-0">
              {h.type}
            </span>
          </button>
        ))}
        {!loading && q.trim() && visibleHits.length === 0 && (
          <div className="text-xs text-slate-500 py-6 text-center">No matching authorized records found.</div>
        )}
      </div>
    </ModalShell>
  );
}

export function AiCommandDrawer({
  workspaceId,
  apiCall,
  onRefresh,
  onClose,
}: {
  workspaceId: string;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  onRefresh: () => Promise<void>;
  onClose: () => void;
}) {
  const box = useDialog(onClose);
  const [prompt, setPrompt] = useState('');
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState<Array<{ prompt: string; action: string; details: string; provider?: string; latencyMs?: number; isError?: boolean }>>([]);

  const submitCommand = async (text: string) => {
    if (!text.trim()) return;
    setRunning(true);
    try {
      const res = await apiCall('/api/command', {
        method: 'POST',
        body: JSON.stringify({ workspaceId, prompt: text.trim() }),
      });
      setHistory((prev) => [
        {
          prompt: text.trim(),
          action: res.executedAction || res.intent,
          details: res.details || res.summary,
          provider: res.provider,
          latencyMs: res.latencyMs,
        },
        ...prev,
      ]);
      setPrompt('');
      await onRefresh();
    } catch (err) {
      setHistory((prev) => [
        { prompt: text.trim(), action: 'Command Failed', details: err instanceof Error ? err.message : 'Error', isError: true },
        ...prev,
      ]);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
      <div ref={box} role="dialog" aria-modal="true" aria-label="AI command center" tabIndex={-1} className="w-full max-w-md h-full bg-[#070b15] border-l border-slate-800 flex flex-col outline-none">
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-orange-400" />
            <h3 className="font-display text-sm font-bold text-white">AI Command Center</h3>
          </div>
          <div className="flex items-center gap-2">
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => setHistory([])}
                className="text-[10px] font-semibold px-2 py-1 rounded-lg border border-slate-700 text-slate-400 hover:text-white cursor-pointer"
              >
                Clear
              </button>
            )}
            <button aria-label="Close" type="button" onClick={onClose} className="text-slate-400 hover:text-white cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-3 border-b border-slate-800 flex flex-wrap gap-1.5">
          {[
            'Scan risks & anomalies',
            'Search knowledge base for SOPs',
            'Analyze last month expenses',
            'Identify overdue invoices',
            'Investigate failed AI jobs',
            'Give executive summary',
          ].map((ex) => (
            <button
              key={ex}
              type="button"
              disabled={running}
              onClick={() => submitCommand(ex)}
              className="px-2 py-1 rounded-lg bg-[#0c1322] border border-slate-700 text-[10px] text-slate-300 hover:border-orange-500/60 cursor-pointer disabled:opacity-50"
            >
              {ex}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {history.map((h, i) => (
            <div key={i} className={`rounded-xl border p-3 text-xs ${h.isError ? 'border-rose-500/40 bg-rose-500/10' : 'border-slate-800 bg-[#0c1322]'}`}>
              <div className="text-[11px] font-semibold text-white">“{h.prompt}”</div>
              <div className="flex items-center justify-between gap-2 mt-1.5">
                <span className={`text-[10px] font-mono uppercase ${h.isError ? 'text-rose-400' : 'text-emerald-400'}`}>
                  {h.action}
                </span>
                {h.provider && (
                  <span className="text-[9px] font-mono text-slate-500 shrink-0">
                    {h.provider}{h.latencyMs ? ` · ${h.latencyMs}ms` : ''}
                  </span>
                )}
              </div>
              <div className="text-slate-300 mt-1 whitespace-pre-wrap leading-relaxed">{h.details}</div>
            </div>
          ))}
          {history.length === 0 && (
            <div className="text-xs text-slate-500 text-center py-10">
              Issue natural-language instructions. Commands route through your default AI provider (Gemini or Ollama/open-source), execute strictly against PostgreSQL, and report actual results.
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitCommand(prompt);
          }}
          className="p-3 border-t border-slate-800 flex gap-2"
        >
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask or command MULTIVERSE…"
            className={inputCls}
            disabled={running}
          />
          <button aria-label="Send" type="submit" disabled={running} className={btnPrimaryCls}>
            <Send className="h-3.5 w-3.5" />
          </button>
        </form>
      </div>
    </div>
  );
}

export function ApprovalReviewModal({
  approval,
  workspaceId,
  apiCall,
  onRefresh,
  notify,
  onClose,
}: {
  approval: ApprovalRecord;
  workspaceId: string;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  onRefresh: () => Promise<void>;
  notify: (m: string, t?: 'success' | 'error' | 'info') => void;
  onClose: () => void;
}) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const decide = async (decision: 'approved' | 'rejected' | 'changes_requested') => {
    setSaving(true);
    try {
      await apiCall(`/api/approvals/${approval.id}/decide`, {
        method: 'POST',
        body: JSON.stringify({ workspaceId, decision, note }),
      });
      notify(`Approval marked ${decision}.`, decision === 'approved' ? 'success' : 'info');
      await onRefresh();
      onClose();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Decision failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title="Human Approval Review" onClose={onClose}>
      <div className="space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <h4 className="font-display text-base font-bold text-white">{approval.title}</h4>
          <StatusBadge status={approval.status} />
        </div>
        <p className="text-slate-300">{approval.description}</p>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5">
            <div className="text-[10px] text-slate-500">Category / Risk</div>
            <div className="font-semibold text-white mt-0.5">{approval.category} · {approval.riskLevel}</div>
          </div>
          <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5">
            <div className="text-[10px] text-slate-500">Amount</div>
            <div className="font-mono font-bold text-orange-400 mt-0.5">
              {approval.amountUsd ? formatCurrency(approval.amountUsd) : 'Non-monetary'}
            </div>
          </div>
        </div>
        {approval.rationale && (
          <div className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5">
            <strong>Policy Gate:</strong> {approval.rationale}
          </div>
        )}
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} placeholder="Optional decision note for audit log…" />
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <button type="button" disabled={saving} onClick={() => decide('rejected')} className={btnSecondaryCls}>
            <XCircle className="h-3.5 w-3.5 text-rose-400" /> Reject
          </button>
          <button type="button" disabled={saving} onClick={() => decide('changes_requested')} className={btnSecondaryCls}>
            Request Changes
          </button>
          <button type="button" disabled={saving} onClick={() => decide('approved')} className={btnPrimaryCls}>
            <CheckCircle2 className="h-3.5 w-3.5" /> Approve &amp; Release
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

export function NewWorkspaceModal({
  apiCall,
  onCreated,
  onClose,
}: {
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  onCreated: (wsId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [plan, setPlan] = useState('Growth SaaS');
  const [monthlyFee, setMonthlyFee] = useState(990);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const ws = await apiCall('/api/workspaces', {
        method: 'POST',
        body: JSON.stringify({ name, industry, plan, monthlyFee }),
      });
      await onCreated(ws.id);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title="Onboard Customer SaaS Workspace" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        <input required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="Customer Company Name" />
        <input value={industry} onChange={(e) => setIndustry(e.target.value)} className={inputCls} placeholder="Industry" />
        <div className="grid grid-cols-2 gap-3">
          <select value={plan} onChange={(e) => setPlan(e.target.value)} className={inputCls}>
            <option value="Starter SaaS">Starter SaaS</option>
            <option value="Growth SaaS">Growth SaaS</option>
            <option value="Enterprise SaaS">Enterprise SaaS</option>
          </select>
          <input type="number" min="0" value={monthlyFee} onChange={(e) => setMonthlyFee(Number(e.target.value))} className={inputCls} placeholder="Monthly Fee USD" />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={btnSecondaryCls}>Cancel</button>
          <button type="submit" disabled={saving} className={btnPrimaryCls}>{saving ? 'Provisioning…' : 'Create Workspace'}</button>
        </div>
      </form>
    </ModalShell>
  );
}

export function NotificationsDrawer({
  data,
  apiCall,
  onRefresh,
  notify,
  onClose,
}: {
  data: BosBootstrapPayload;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  onRefresh: () => Promise<void>;
  notify: (m: string, t?: 'success' | 'error' | 'info') => void;
  onClose: () => void;
}) {
  const box = useDialog(onClose);
  const [marking, setMarking] = useState(false);
  const unreadCount = data.notifications.filter((n) => !n.read).length;

  const markAllRead = async () => {
    setMarking(true);
    try {
      await apiCall('/api/notifications/mark-all-read', {
        method: 'POST',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
      });
      notify('All notifications marked as read.', 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to mark notifications read', 'error');
    } finally {
      setMarking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
      <div ref={box} role="dialog" aria-modal="true" aria-label="Notifications" tabIndex={-1} className="w-full max-w-sm h-full bg-[#070b15] border-l border-slate-800 flex flex-col outline-none">
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="font-display text-sm font-bold text-white">Notifications</h3>
            {unreadCount > 0 && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300">
                {unreadCount} unread
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={marking}
                onClick={markAllRead}
                className="text-[10px] font-semibold px-2 py-1 rounded-lg border border-slate-700 text-slate-300 hover:border-orange-500/50 hover:text-orange-400 cursor-pointer"
              >
                {marking ? 'Saving…' : 'Mark All Read'}
              </button>
            )}
            <button aria-label="Close" type="button" onClick={onClose} className="text-slate-400 hover:text-white cursor-pointer"><X className="h-4 w-4" /></button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {data.notifications.map((n) => (
            <div
              key={n.id}
              className={`rounded-xl border p-3 text-xs ${
                n.read ? 'bg-[#0c1322]/70 border-slate-800/70 opacity-80' : 'bg-[#0c1322] border-orange-500/30'
              }`}
            >
              <div className="font-semibold text-white">{n.title}</div>
              <div className="text-slate-400 mt-0.5">{n.body}</div>
              <div className="text-[9px] font-mono text-slate-500 mt-1">{String(n.createdAt).slice(0, 16).replace('T', ' ')}</div>
            </div>
          ))}
          {data.notifications.length === 0 && (
            <div className="text-xs text-slate-500 text-center py-8">No notifications yet.</div>
          )}
        </div>
      </div>
    </div>
  );
}
