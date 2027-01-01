import React, { useState } from 'react';
import { Plus, Send, Sparkles, CheckCircle2, Upload, Trash2, CheckCheck, ShieldAlert, Edit3, ListPlus, Ticket, Receipt } from 'lucide-react';
import type { ClientRecord } from '../../types/bos.ts';
import { formatCurrency } from '../../utils/bosMetrics.ts';
import {
  ModalShell,
  PageHeader,
  Panel,
  StatusBadge,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
  type ModuleProps,
} from './shared.tsx';

export function CommunicationModule({ data, onRefresh, apiCall, notify, onOpenApproval }: ModuleProps) {
  const [tab, setTab] = useState<'messages' | 'meetings' | 'announcements' | 'escalations'>('messages');
  const [fromId, setFromId] = useState(data.agents[0]?.id || '');
  const [toId, setToId] = useState(data.agents[1]?.id || data.agents[0]?.id || '');
  const [channel, setChannel] = useState('#management');
  const [channelFilter, setChannelFilter] = useState('all');
  const [customChannels, setCustomChannels] = useState<string[]>([]);
  const [newChannelName, setNewChannelName] = useState('');
  const [convertingMtgId, setConvertingMtgId] = useState<string | null>(null);
  const [topic, setTopic] = useState('');
  const [sending, setSending] = useState(false);
  const [generatingMtg, setGeneratingMtg] = useState<string | null>(null);
  const [notesFor, setNotesFor] = useState<string | null>(null);
  const [mtgNotes, setMtgNotes] = useState('');
  const [directBody, setDirectBody] = useState('');
  const [mtgTitle, setMtgTitle] = useState('');
  const [mtgObj, setMtgObj] = useState('');
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');

  const filteredMessages = data.messages.filter((m) => channelFilter === 'all' || m.channel === channelFilter);
  const uniqueChannels = Array.from(new Set(['#executive', '#management', '#marketing', '#sales', '#operations', '#finance', ...customChannels, ...data.messages.map((m) => m.channel)]));

  const handleAddChannel = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newChannelName.trim().toLowerCase().replace(/^#+/, '').replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '');
    if (!cleaned) return;
    const ch = `#${cleaned}`;
    if (!customChannels.includes(ch)) {
      setCustomChannels((prev) => [...prev, ch]);
    }
    setChannel(ch);
    setChannelFilter(ch);
    setNewChannelName('');
    notify(`Channel ${ch} ready. Post a message to persist it.`, 'info');
  };

  const handleConvertActionItems = async (mtg: { id: string; title: string; actionItems?: string[] }) => {
    const items = (mtg.actionItems || []).map((s) => s.trim()).filter(Boolean);
    if (items.length === 0) return;
    setConvertingMtgId(mtg.id);
    try {
      const deptId = data.departments[0]?.id || undefined;
      for (const item of items) {
        await apiCall('/api/tasks', {
          method: 'POST',
          body: JSON.stringify({
            workspaceId: data.activeWorkspaceId,
            title: item.slice(0, 120),
            objective: `Action item from meeting: ${mtg.title}`,
            priority: 'medium',
            departmentId: deptId,
          }),
        });
      }
      notify(`Created ${items.length} task(s) from meeting action items.`, 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to create action tasks', 'error');
    } finally {
      setConvertingMtgId(null);
    }
  };

  const handleAiMemo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim()) return;
    setSending(true);
    try {
      await apiCall('/api/agents/communicate', {
        method: 'POST',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, fromAgentId: fromId, toAgentId: toId, topic: topic.trim(), channel }),
      });
      setTopic('');
      notify('AI-to-AI memo dispatched and saved.', 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Memo failed', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleHumanMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directBody.trim()) return;
    await apiCall('/api/resources/messages', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: data.activeWorkspaceId,
        channel,
        channelType: 'management',
        senderId: data.user.uid,
        senderName: data.user.displayName,
        subject: 'Owner Directive',
        body: directBody.trim(),
        read: true,
      }),
    });
    setDirectBody('');
    notify('Directive posted.', 'success');
    await onRefresh();
  };

  const handleAddMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiCall('/api/resources/meetings', {
      method: 'POST',
      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: mtgTitle, objective: mtgObj, participants: [fromId, toId].filter(Boolean), status: 'scheduled' }),
    });
    setMtgTitle('');
    setMtgObj('');
    notify('Meeting saved.', 'success');
    await onRefresh();
  };

  const handleGenerateMinutes = async (mtgId: string) => {
    setGeneratingMtg(mtgId);
    try {
      await apiCall(`/api/meetings/${mtgId}/generate-minutes`, {
        method: 'POST',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, notes: mtgNotes }),
      });
      notify('Minutes written from your notes and saved.', 'success');
      setNotesFor(null);
      setMtgNotes('');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to generate minutes', 'error');
    } finally {
      setGeneratingMtg(null);
    }
  };

  const escalations = data.tasks.filter((t) => t.status === 'failed' || t.status === 'awaiting_approval');

  return (
    <div>
      <PageHeader
        title="06 · Communication Center"
        subtitle="Internal AI messaging channels, agent-to-agent AI memos, meeting minutes from your notes, announcements, and escalations."
        actions={
          <button
            type="button"
            onClick={async () => {
              await apiCall('/api/messages/mark-all-read', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId }) });
              notify('All messages marked read.', 'success');
              await onRefresh();
            }}
            className={btnSecondaryCls}
          >
            <CheckCheck className="h-3.5 w-3.5" /> Mark All Read
          </button>
        }
      />

      <div className="flex flex-wrap gap-2 mb-4">
        {(['messages', 'meetings', 'announcements', 'escalations'] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize cursor-pointer ${tab === t ? 'bg-orange-500 text-white' : 'bg-[#0c1322] border border-slate-700/50 text-slate-300'}`}>
            {t} {t === 'escalations' && escalations.length > 0 ? `(${escalations.length})` : ''}
          </button>
        ))}
      </div>

      {tab === 'messages' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Panel className="lg:col-span-4 p-4 space-y-5">
            <form onSubmit={handleAiMemo} className="space-y-3">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-orange-400" /> AI-to-AI Memo
              </h3>
              <select value={fromId} onChange={(e) => setFromId(e.target.value)} className={inputCls}>
                {data.agents.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.shortTitle})</option>)}
              </select>
              <select value={toId} onChange={(e) => setToId(e.target.value)} className={inputCls}>
                {data.agents.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.shortTitle})</option>)}
              </select>
              <select value={channel} onChange={(e) => setChannel(e.target.value)} className={inputCls}>
                {uniqueChannels.map((ch) => <option key={ch} value={ch}>{ch}</option>)}
              </select>
              <textarea rows={2} required value={topic} onChange={(e) => setTopic(e.target.value)} className={inputCls} placeholder="Coordination topic…" />
              <button type="submit" disabled={sending} className={`${btnPrimaryCls} w-full justify-center`}>
                <Send className="h-3.5 w-3.5" /> {sending ? 'Generating…' : 'Send via Active AI'}
              </button>
            </form>
            <form onSubmit={handleHumanMessage} className="space-y-2.5 pt-4 border-t border-slate-800">
              <h4 className="text-xs font-bold text-slate-200">Post Owner Directive ({channel})</h4>
              <textarea rows={2} value={directBody} onChange={(e) => setDirectBody(e.target.value)} className={inputCls} placeholder={`Broadcast note to ${channel}…`} />
              <button type="submit" className={`${btnSecondaryCls} w-full justify-center`}>Post Message</button>
            </form>
          </Panel>

          <Panel className="lg:col-span-8 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-white">Channel Feed ({filteredMessages.length})</span>
              <div className="flex flex-wrap items-center gap-2">
                <form onSubmit={handleAddChannel} className="flex items-center gap-1">
                  <input
                    value={newChannelName}
                    onChange={(e) => setNewChannelName(e.target.value)}
                    placeholder="+ #new-channel"
                    className={`${inputCls} w-32 py-1 text-[11px]`}
                  />
                  <button type="submit" className={`${btnSecondaryCls} py-1 px-2 text-[11px]`}>Add</button>
                </form>
                <select value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)} className={`${inputCls} max-w-[150px]`}>
                  <option value="all">All Channels</option>
                  {uniqueChannels.map((ch) => <option key={ch} value={ch}>{ch}</option>)}
                </select>
              </div>
            </div>
            {filteredMessages.map((m) => (
              <div key={m.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070b15] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    {m.senderName} <span className="font-mono text-[10px] text-orange-400 ml-1">{m.channel}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] text-slate-500">{String(m.createdAt).slice(0, 16).replace('T', ' ')}</span>
                    <button aria-label="Delete"
                      type="button"
                      onClick={async () => {
                        await apiCall(`/api/resources/messages/${m.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                        await onRefresh();
                      }}
                      className="text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 mt-1">{m.subject}</div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 whitespace-pre-wrap">{m.body}</p>
              </div>
            ))}
          </Panel>
        </div>
      )}

      {tab === 'meetings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Panel className="lg:col-span-4 p-4">
            <h3 className="font-display text-sm font-bold text-white mb-3">Plan a meeting</h3>
            <form onSubmit={handleAddMeeting} className="space-y-3">
              <input required value={mtgTitle} onChange={(e) => setMtgTitle(e.target.value)} className={inputCls} placeholder="Meeting Title" />
              <textarea required rows={3} value={mtgObj} onChange={(e) => setMtgObj(e.target.value)} className={inputCls} placeholder="Objective & expected decisions" />
              <button type="submit" className={`${btnPrimaryCls} w-full justify-center`}><Plus className="h-3.5 w-3.5" /> Schedule Meeting</button>
            </form>
          </Panel>
          <Panel className="lg:col-span-8 p-4 space-y-3">
            {data.meetings.map((m) => (
              <div key={m.id} className="rounded-xl border border-slate-800 bg-[#070b15] p-3.5 space-y-2 text-xs">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-sm font-bold text-white">{m.title}</span>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={m.status} />
                    <button type="button" onClick={() => { setNotesFor(notesFor === m.id ? null : m.id); setMtgNotes(''); }} className={btnSecondaryCls}>
                      <Sparkles className="h-3 w-3 text-orange-400" /> Write minutes
                    </button>
                    <button aria-label="Delete" type="button" onClick={async () => { await apiCall(`/api/resources/meetings/${m.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' }); await onRefresh(); }} className="text-slate-500 hover:text-rose-400 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                </div>
                <p className="text-slate-400">{m.objective}</p>
                {notesFor === m.id && (
                  <div className="space-y-2">
                    <label className="block text-slate-400" htmlFor={`notes-${m.id}`}>Paste your notes or the transcript. The AI writes the minutes from this text only.</label>
                    <textarea id={`notes-${m.id}`} rows={5} value={mtgNotes} onChange={(e) => setMtgNotes(e.target.value)} className={inputCls} />
                    <button type="button" disabled={generatingMtg === m.id || mtgNotes.trim().length < 20} onClick={() => handleGenerateMinutes(m.id)} className={btnPrimaryCls}>
                      {generatingMtg === m.id ? 'Writing…' : 'Write the minutes'}
                    </button>
                  </div>
                )}
                {m.discussionSummary && <p className="text-slate-300 bg-[#0c1322] p-2.5 rounded-lg border border-slate-800 whitespace-pre-wrap">{m.discussionSummary}</p>}
                {m.actionItems?.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-300 pt-1">
                    <div>
                      <strong>Action Items:</strong> {m.actionItems.join(' · ')}
                    </div>
                    <button
                      type="button"
                      disabled={convertingMtgId === m.id}
                      onClick={() => handleConvertActionItems(m)}
                      className={btnSecondaryCls}
                    >
                      <ListPlus className="h-3 w-3 text-emerald-400" />
                      {convertingMtgId === m.id ? 'Creating…' : `Create Action Tasks (${m.actionItems.length})`}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </Panel>
        </div>
      )}

      {tab === 'announcements' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Panel className="lg:col-span-4 p-4">
            <h3 className="font-display text-sm font-bold text-white mb-3">Post Announcement</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiCall('/api/resources/announcements', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: annTitle, body: annBody, authorName: data.user.displayName, priority: 'normal' }) });
                setAnnTitle(''); setAnnBody('');
                notify('Announcement published.', 'success');
                await onRefresh();
              }}
              className="space-y-3"
            >
              <input required value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} className={inputCls} placeholder="Headline" />
              <textarea required rows={3} value={annBody} onChange={(e) => setAnnBody(e.target.value)} className={inputCls} placeholder="Details" />
              <button type="submit" className={`${btnPrimaryCls} w-full justify-center`}>Publish</button>
            </form>
          </Panel>
          <Panel className="lg:col-span-8 p-4 space-y-3">
            {data.announcements.map((a) => (
              <div key={a.id} className="rounded-xl border border-slate-800 bg-[#070b15] p-3.5 flex justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-white">{a.title}</div>
                  <div className="text-[10px] text-orange-400 mt-0.5">By {a.authorName}</div>
                  <p className="text-xs text-slate-300 mt-1.5">{a.body}</p>
                </div>
                <button aria-label="Delete" type="button" onClick={async () => { await apiCall(`/api/resources/announcements/${a.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' }); await onRefresh(); }} className="text-slate-500 hover:text-rose-400 shrink-0 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            ))}
          </Panel>
        </div>
      )}

      {tab === 'escalations' && (
        <Panel className="p-4 space-y-2.5">
          {escalations.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
              <div>
                <div className="font-bold text-white flex items-center gap-1.5"><ShieldAlert className="h-3.5 w-3.5 text-amber-400" /> {t.taskCode} · {t.title}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">{t.error || 'Awaiting human approval sign-off.'}</div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={t.status} />
                {t.status === 'awaiting_approval' && t.approvalId && onOpenApproval && (
                  <button type="button" onClick={() => onOpenApproval(t.approvalId!)} className={btnSecondaryCls}>
                    Review Approval
                  </button>
                )}
              </div>
            </div>
          ))}
          {escalations.length === 0 && <div className="text-xs text-emerald-400 py-6 text-center">No active escalations.</div>}
        </Panel>
      )}
    </div>
  );
}

const ONBOARDING_STEPS = ['Profile Created', 'Account Manager', 'Brand Kit', 'Account Mapping', 'Kickoff Project', 'Sprint Tasks', 'Approval Policy', 'Live Reporting'];
const PIPELINE_STAGES = ['new_lead', 'qualified', 'proposal', 'negotiation', 'won'] as const;

export function CrmModule({ data, onRefresh, apiCall, notify, onOpenImport }: ModuleProps) {
  const [tab, setTab] = useState<'directory' | 'pipeline'>('directory');
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState('all');
  const [selectedClient, setSelectedClient] = useState<ClientRecord | null>(null);
  const [editingClient, setEditingClient] = useState(false);
  const [clientEditForm, setClientEditForm] = useState({
    name: '',
    industry: '',
    contactName: '',
    email: '',
    monthlyValueUsd: 0,
    status: 'active',
  });
  const [quickMode, setQuickMode] = useState<'none' | 'task' | 'ticket' | 'invoice'>('none');
  const [quickTitle, setQuickTitle] = useState('');
  const [quickAmount, setQuickAmount] = useState(1500);
  const [quickDue, setQuickDue] = useState('');
  const [quickSaving, setQuickSaving] = useState(false);
  const [clientBrief, setClientBrief] = useState<{ text: string; provider: string; latencyMs: number } | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', industry: '', contactName: '', email: '', tier: 'Growth', monthlyValueUsd: 2500, leadSource: 'Direct', pipelineStage: 'qualified' });

  const openClient360 = (c: ClientRecord) => {
    setSelectedClient(c);
    setEditingClient(false);
    setQuickMode('none');
    setQuickTitle('');
    setQuickAmount(c.monthlyValueUsd || 1500);
    setClientBrief(null);
    setClientEditForm({
      name: c.name,
      industry: c.industry || '',
      contactName: c.contactName || '',
      email: c.email || '',
      monthlyValueUsd: c.monthlyValueUsd,
      status: c.status,
    });
  };

  const handleSaveClientEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClient) return;
    try {
      const updated = await apiCall(`/api/resources/clients/${selectedClient.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, ...clientEditForm }),
      });
      setSelectedClient({ ...selectedClient, ...updated });
      setEditingClient(false);
      notify('Client profile updated.', 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleQuickCreateLinked = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClient || !quickTitle.trim()) return;
    setQuickSaving(true);
    try {
      if (quickMode === 'task') {
        await apiCall('/api/tasks', {
          method: 'POST',
          body: JSON.stringify({
            workspaceId: data.activeWorkspaceId,
            title: quickTitle.trim(),
            objective: `Linked client task for ${selectedClient.name}`,
            clientId: selectedClient.id,
            departmentId: data.departments[0]?.id || undefined,
            priority: 'medium',
          }),
        });
        notify('Linked task created.', 'success');
      } else if (quickMode === 'ticket') {
        await apiCall('/api/resources/tickets', {
          method: 'POST',
          body: JSON.stringify({
            workspaceId: data.activeWorkspaceId,
            clientId: selectedClient.id,
            subject: quickTitle.trim(),
            priority: 'medium',
            status: 'open',
          }),
        });
        notify('Linked support ticket opened.', 'success');
      } else if (quickMode === 'invoice') {
        await apiCall('/api/resources/invoices', {
          method: 'POST',
          body: JSON.stringify({
            workspaceId: data.activeWorkspaceId,
            clientId: selectedClient.id,
            counterparty: selectedClient.name,
            type: 'receivable',
            category: quickTitle.trim() || 'Retainer',
            amountUsd: Number(quickAmount) || 0,
            dueDate: quickDue,
            status: 'sent',
          }),
        });
        notify('Linked receivable invoice created.', 'success');
      }
      setQuickTitle('');
      setQuickMode('none');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create linked item', 'error');
    } finally {
      setQuickSaving(false);
    }
  };

  const filteredClients = data.clients.filter((c) => {
    const matchText = !search.trim() || `${c.name} ${c.code} ${c.industry} ${c.contactName} ${c.email}`.toLowerCase().includes(search.toLowerCase());
    const matchStage = stageFilter === 'all' || c.pipelineStage === stageFilter;
    return matchText && matchStage;
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiCall('/api/resources/clients', {
      method: 'POST',
      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, ...form, status: form.pipelineStage === 'won' ? 'active' : 'onboarding', onboardingStep: form.pipelineStage === 'won' ? 8 : 1, leadScore: 75 }),
    });
    setShowCreate(false);
    setForm({ ...form, name: '', industry: '', contactName: '', email: '' });
    notify('Client record added to CRM.', 'success');
    await onRefresh();
  };

  const advanceOnboarding = async (clientId: string, step: number) => {
    const next = Math.min(8, step + 1);
    await apiCall(`/api/resources/clients/${clientId}`, {
      method: 'PATCH',
      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, onboardingStep: next, status: next >= 8 ? 'active' : 'onboarding' }),
    });
    notify(`Onboarding advanced to step ${next}/8.`, 'success');
    await onRefresh();
  };

  return (
    <div>
      <PageHeader
        title="07 · Clients & CRM"
        subtitle="Client directory, pipeline board, profile view, CSV/JSON import, and 8-step onboarding workflow."
        actions={
          <>
            <button type="button" onClick={() => onOpenImport?.('clients')} className={btnSecondaryCls}>
              <Upload className="h-3.5 w-3.5" /> Import CSV/JSON
            </button>
            <button type="button" onClick={() => setShowCreate(true)} className={btnPrimaryCls}>
              <Plus className="h-3.5 w-3.5" /> Add Client / Lead
            </button>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex gap-2">
          {(['directory', 'pipeline'] as const).map((t) => (
            <button key={t} type="button" onClick={() => setTab(t)} className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize cursor-pointer ${tab === t ? 'bg-orange-500 text-white' : 'bg-[#0c1322] border border-slate-700/60 text-slate-300'}`}>
              {t}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search clients…" className={`${inputCls} max-w-xs`} />
          <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} className={`${inputCls} max-w-[160px]`}>
            <option value="all">All Stages</option>
            {PIPELINE_STAGES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
          </select>
        </div>
      </div>

      {tab === 'directory' ? (
        <Panel className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
              <tr><th className="p-3">Client</th><th className="p-3">Industry</th><th className="p-3">Stage</th><th className="p-3">Monthly Value</th><th className="p-3">Onboarding</th><th className="p-3">Status</th><th className="p-3 text-right">Action</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
              {filteredClients.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                  <td className="p-3 cursor-pointer" onClick={() => openClient360(c)}>
                    <div className="font-bold text-slate-900 dark:text-white">{c.name}</div>
                    <div className="text-[10px] text-slate-500">{c.code} · {c.contactName || c.email}</div>
                  </td>
                  <td className="p-3 text-slate-400">{c.industry || '—'}</td>
                  <td className="p-3">
                    <select
                      value={c.pipelineStage}
                      onChange={async (e) => {
                        await apiCall(`/api/resources/clients/${c.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ workspaceId: data.activeWorkspaceId, pipelineStage: e.target.value }),
                        });
                        await onRefresh();
                      }}
                      className="rounded-lg bg-[#070b15] border border-slate-700 px-2 py-1 text-[10px] uppercase text-slate-200"
                    >
                      {PIPELINE_STAGES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
                    </select>
                  </td>
                  <td className="p-3 font-mono font-bold text-emerald-400">{formatCurrency(c.monthlyValueUsd)}</td>
                  <td className="p-3"><span className="font-mono text-[10px] text-slate-300">{c.onboardingStep}/8</span> <span className="text-[10px] text-slate-500">{ONBOARDING_STEPS[Math.max(0, c.onboardingStep - 1)]}</span></td>
                  <td className="p-3"><StatusBadge status={c.status} /></td>
                  <td className="p-3 text-right">
                    {c.onboardingStep < 8 ? (
                      <button type="button" onClick={() => advanceOnboarding(c.id, c.onboardingStep)} className={btnSecondaryCls}>
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Next Step
                      </button>
                    ) : <span className="text-[10px] text-emerald-400 font-semibold">Complete</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-3">
          {PIPELINE_STAGES.map((stage) => (
            <div key={stage} className="w-[240px] shrink-0 rounded-2xl border border-slate-800 bg-[#090e1a] p-2.5">
              <div className="text-[10px] font-bold uppercase text-slate-400 px-1 mb-2">{stage.replace(/_/g, ' ')}</div>
              <div className="space-y-2">
                {data.clients.filter((c) => c.pipelineStage === stage).map((c) => (
                  <div key={c.id} onClick={() => openClient360(c)} className="rounded-xl bg-[#0c1322] border border-slate-800 p-3 cursor-pointer hover:border-orange-500/50">
                    <div className="text-xs font-bold text-white">{c.name}</div>
                    <div className="font-mono text-[11px] text-emerald-400 mt-1">{formatCurrency(c.monthlyValueUsd)}/mo</div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedClient && (
        <ModalShell title={`${selectedClient.name} (${selectedClient.code})`} onClose={() => { setSelectedClient(null); setClientBrief(null); setEditingClient(false); setQuickMode('none'); }} maxWidth="max-w-2xl">
          <div className="space-y-3 text-xs">
            {!editingClient ? (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5"><div className="text-[10px] text-slate-500">Monthly Value</div><div className="font-mono font-bold text-emerald-400">{formatCurrency(selectedClient.monthlyValueUsd)}</div></div>
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5"><div className="text-[10px] text-slate-500">Onboarding</div><div className="font-mono font-bold text-white">{selectedClient.onboardingStep}/8</div></div>
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5"><div className="text-[10px] text-slate-500">Contact</div><div className="text-white truncate">{selectedClient.email || selectedClient.contactName || '—'}</div></div>
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] text-slate-500">Status</div>
                    <StatusBadge status={selectedClient.status} />
                  </div>
                  <button type="button" onClick={() => setEditingClient(true)} className={`${btnSecondaryCls} px-2 py-1`} title="Edit client profile">
                    <Edit3 className="h-3 w-3" /> Edit
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSaveClientEdit} className="rounded-xl bg-[#070b15] border border-orange-500/30 p-3 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input required value={clientEditForm.name} onChange={(e) => setClientEditForm((p) => ({ ...p, name: e.target.value }))} className={inputCls} placeholder="Company Name" />
                  <input value={clientEditForm.industry} onChange={(e) => setClientEditForm((p) => ({ ...p, industry: e.target.value }))} className={inputCls} placeholder="Industry" />
                  <input value={clientEditForm.contactName} onChange={(e) => setClientEditForm((p) => ({ ...p, contactName: e.target.value }))} className={inputCls} placeholder="Contact Name" />
                  <input type="email" value={clientEditForm.email} onChange={(e) => setClientEditForm((p) => ({ ...p, email: e.target.value }))} className={inputCls} placeholder="Email" />
                  <input type="number" min="0" value={clientEditForm.monthlyValueUsd} onChange={(e) => setClientEditForm((p) => ({ ...p, monthlyValueUsd: Number(e.target.value) }))} className={inputCls} placeholder="Monthly Value USD" />
                  <select value={clientEditForm.status} onChange={(e) => setClientEditForm((p) => ({ ...p, status: e.target.value }))} className={inputCls}>
                    <option value="prospect">Prospect</option>
                    <option value="onboarding">Onboarding</option>
                    <option value="active">Active</option>
                    <option value="at_risk">At Risk</option>
                    <option value="overdue">Overdue</option>
                    <option value="paused">Paused</option>
                  </select>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setEditingClient(false)} className={btnSecondaryCls}>Cancel</button>
                  <button type="submit" className={btnPrimaryCls}>Save Profile</button>
                </div>
              </form>
            )}

            <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-mono uppercase text-slate-500 mr-1">Quick Create:</span>
                <button type="button" onClick={() => setQuickMode(quickMode === 'task' ? 'none' : 'task')} className={quickMode === 'task' ? btnPrimaryCls : btnSecondaryCls}>
                  <ListPlus className="h-3 w-3" /> Task
                </button>
                <button type="button" onClick={() => setQuickMode(quickMode === 'ticket' ? 'none' : 'ticket')} className={quickMode === 'ticket' ? btnPrimaryCls : btnSecondaryCls}>
                  <Ticket className="h-3 w-3" /> Ticket
                </button>
                <button type="button" onClick={() => setQuickMode(quickMode === 'invoice' ? 'none' : 'invoice')} className={quickMode === 'invoice' ? btnPrimaryCls : btnSecondaryCls}>
                  <Receipt className="h-3 w-3" /> Invoice
                </button>
              </div>
              {quickMode !== 'none' && (
                <form onSubmit={handleQuickCreateLinked} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
                  <input
                    required
                    value={quickTitle}
                    onChange={(e) => setQuickTitle(e.target.value)}
                    className={`${inputCls} ${quickMode === 'invoice' ? 'sm:col-span-2' : 'sm:col-span-3'}`}
                    placeholder={quickMode === 'task' ? 'Task title…' : quickMode === 'ticket' ? 'Support issue subject…' : 'Invoice description / category…'}
                  />
                  {quickMode === 'invoice' && (
                    <>
                      <input type="number" min="1" required value={quickAmount} onChange={(e) => setQuickAmount(Number(e.target.value))} className={inputCls} placeholder="USD Amount" />
                      <input type="date" value={quickDue} onChange={(e) => setQuickDue(e.target.value)} className={`${inputCls} sm:col-span-2`} />
                    </>
                  )}
                  <button type="submit" disabled={quickSaving} className={`${btnPrimaryCls} justify-center ${quickMode === 'invoice' ? 'sm:col-span-2' : ''}`}>
                    {quickSaving ? 'Saving…' : `Create ${quickMode}`}
                  </button>
                </form>
              )}
            </div>
            <div className="rounded-xl bg-[#070b15] border border-sky-500/25 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sky-400 flex items-center gap-1.5"><Sparkles className="h-3.5 w-3.5" /> AI Account Intelligence Brief</span>
                <button
                  type="button"
                  disabled={briefLoading}
                  onClick={async () => {
                    setBriefLoading(true);
                    try {
                      const res = await apiCall(`/api/clients/${selectedClient.id}/ai-brief`, {
                        method: 'POST',
                        body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
                      });
                      setClientBrief({ text: res.brief, provider: res.provider, latencyMs: res.latencyMs });
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Brief failed', 'error');
                    } finally {
                      setBriefLoading(false);
                    }
                  }}
                  className={btnSecondaryCls}
                >
                  {briefLoading ? 'Analyzing…' : 'Generate Brief'}
                </button>
              </div>
              {clientBrief ? (
                <div className="text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {clientBrief.text}
                  <div className="text-[9px] font-mono text-slate-500 mt-2">{clientBrief.provider} · {clientBrief.latencyMs}ms</div>
                </div>
              ) : (
                <div className="text-[11px] text-slate-500">Analyzes real invoices, pipeline deals, tickets, tasks, and Knowledge Base context.</div>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="rounded-lg bg-[#070b15] border border-slate-800 p-2.5">
                <div className="font-semibold text-slate-300 mb-1">Invoices ({data.invoices.filter((i) => i.clientId === selectedClient.id).length})</div>
                {data.invoices.filter((i) => i.clientId === selectedClient.id).map((i) => (
                  <div key={i.id} className="flex justify-between text-[11px] py-0.5">
                    <span className="truncate">{i.number}</span><span className="font-mono text-emerald-400">{formatCurrency(i.amountUsd)}</span>
                  </div>
                ))}
              </div>
              <div className="rounded-lg bg-[#070b15] border border-slate-800 p-2.5">
                <div className="font-semibold text-slate-300 mb-1">Deals ({data.opportunities.filter((o) => o.clientId === selectedClient.id).length})</div>
                {data.opportunities.filter((o) => o.clientId === selectedClient.id).map((o) => (
                  <div key={o.id} className="flex justify-between text-[11px] py-0.5">
                    <span className="truncate">{o.title}</span><span className="font-mono text-sky-400">{formatCurrency(o.valueUsd)}</span>
                  </div>
                ))}
              </div>
              <div className="rounded-lg bg-[#070b15] border border-slate-800 p-2.5">
                <div className="font-semibold text-slate-300 mb-1">Tickets / Tasks ({data.tickets.filter((t) => t.clientId === selectedClient.id).length + data.tasks.filter((t) => t.clientId === selectedClient.id).length})</div>
                {data.tickets.filter((t) => t.clientId === selectedClient.id).map((t) => (
                  <div key={t.id} className="flex justify-between text-[11px] py-0.5">
                    <span className="truncate">{t.subject}</span><StatusBadge status={t.status} />
                  </div>
                ))}
                {data.tasks.filter((t) => t.clientId === selectedClient.id).slice(0, 3).map((t) => (
                  <div key={t.id} className="flex justify-between text-[11px] py-0.5">
                    <span className="truncate">{t.taskCode}</span><StatusBadge status={t.status} />
                  </div>
                ))}
              </div>
            </div>
            <div className="flex justify-between pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={async () => {
                  await apiCall(`/api/resources/clients/${selectedClient.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                  setSelectedClient(null); setClientBrief(null);
                  notify('Client removed.', 'info');
                  await onRefresh();
                }}
                className="inline-flex items-center gap-1 text-rose-400 hover:underline cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete Client
              </button>
              <button type="button" onClick={() => { setSelectedClient(null); setClientBrief(null); }} className={btnSecondaryCls}>Close</button>
            </div>
          </div>
        </ModalShell>
      )}

      {showCreate && (
        <ModalShell title="Add Client or Lead" onClose={() => setShowCreate(false)}>
          <form onSubmit={handleCreate} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} placeholder="Company Name" />
              <input value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} className={inputCls} placeholder="Industry" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} className={inputCls} placeholder="Contact Name" />
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} placeholder="Email" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input type="number" min="0" value={form.monthlyValueUsd} onChange={(e) => setForm({ ...form, monthlyValueUsd: Number(e.target.value) })} className={inputCls} placeholder="Monthly Value USD" />
              <select value={form.pipelineStage} onChange={(e) => setForm({ ...form, pipelineStage: e.target.value })} className={inputCls}>
                {PIPELINE_STAGES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save Client</button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
