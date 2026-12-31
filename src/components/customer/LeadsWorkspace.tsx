import React, { useMemo, useState } from 'react';
import {
  Copy,
  Download,
  ExternalLink,
  Link2,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Sparkles,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { computeLeadPipelineSummary } from '../../utils/customerWorkspaceEngine.ts';
import { LeadAlertCard } from './LeadAlertCard.tsx';
import { buildCsv } from '../../utils/importExport.ts';

export interface CustomerLead {
  id: string;
  name: string;
  contactName?: string;
  email: string;
  phone?: string;
  leadSource: string;
  monthlyValueUsd: number;
  status: string;
  pipelineStage: string;
  nextAction?: string;
  notes?: string;
  createdAt: string;
}

interface LeadsWorkspaceProps {
  workspaceId: string;
  brandName: string;
  leads: CustomerLead[];
  showAlerts: boolean;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => Promise<void>;
  onCopy: (text: string) => Promise<void>;
}

const fmtMoney = (n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(
    Number.isFinite(n) ? n : 0,
  );

export function LeadsWorkspace({
  workspaceId,
  brandName,
  leads,
  showAlerts,
  liveRefreshTick,
  apiCall,
  notify,
  onRefresh,
  onCopy,
}: LeadsWorkspaceProps) {
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [source, setSource] = useState('Instagram');
  const [value, setValue] = useState('');
  const [nextAction, setNextAction] = useState('');

  // Detail modal state
  const [activeLead, setActiveLead] = useState<CustomerLead | null>(null);
  const [dNotes, setDNotes] = useState('');
  const [dNextAction, setDNextAction] = useState('');
  const [dPhone, setDPhone] = useState('');
  const [dValue, setDValue] = useState('');
  const [dStage, setDStage] = useState('new_lead');
  const [followupChannel, setFollowupChannel] = useState<'email' | 'dm' | 'whatsapp'>('email');
  const [followupDraft, setFollowupDraft] = useState<{ subject: string; message: string; source: string } | null>(null);
  const [convertRevenue, setConvertRevenue] = useState('');

  const pipeline = useMemo(() => computeLeadPipelineSummary(leads), [leads]);

  const publicFormUrl = useMemo(() => {
    if (typeof window === 'undefined') return `/?leadForm=${encodeURIComponent(workspaceId)}`;
    return `${window.location.origin}/?leadForm=${encodeURIComponent(workspaceId)}`;
  }, [workspaceId]);

  const openLead = (l: CustomerLead) => {
    setActiveLead(l);
    setDNotes(l.notes || '');
    setDNextAction(l.nextAction || '');
    setDPhone(l.phone || '');
    setDValue(String(l.monthlyValueUsd || 0));
    setDStage(l.pipelineStage || 'new_lead');
    setConvertRevenue(String(l.monthlyValueUsd > 0 ? l.monthlyValueUsd : 500));
    setFollowupDraft(null);
  };

  const handleAddLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await apiCall('/api/customer/leads', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId,
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          leadSource: source,
          monthlyValueUsd: value ? Number(value) : 0,
          nextAction: nextAction.trim(),
        }),
      });
      setName('');
      setEmail('');
      setPhone('');
      setValue('');
      setNextAction('');
      notify('Lead added to your inbox.', 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not add lead.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStageChange = async (leadId: string, pipelineStage: string) => {
    try {
      await apiCall(`/api/customer/leads/${leadId}`, {
        method: 'PATCH',
        body: JSON.stringify({ workspaceId, pipelineStage }),
      });
      notify(`Lead moved to ${pipelineStage.replace('_', ' ')}.`, 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update lead stage.', 'error');
    }
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLead) return;
    setBusy(true);
    try {
      await apiCall(`/api/customer/leads/${activeLead.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          workspaceId,
          pipelineStage: dStage,
          phone: dPhone.trim(),
          monthlyValueUsd: Number(dValue || 0),
          nextAction: dNextAction.trim(),
          notes: dNotes.trim(),
        }),
      });
      notify('Lead details saved.', 'success');
      await onRefresh();
      setActiveLead(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save lead details.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDraftFollowUp = async () => {
    if (!activeLead) return;
    setBusy(true);
    try {
      const res = await apiCall(`/api/customer/leads/${activeLead.id}/ai-followup`, {
        method: 'POST',
        body: JSON.stringify({ workspaceId, channel: followupChannel }),
      });
      setFollowupDraft({ subject: res.subject || '', message: res.message || '', source: res.source || 'blueprint' });
      notify(
        res.source === 'ai'
          ? `Drafted ${followupChannel} follow-up via live AI.`
          : `Drafted ${followupChannel} follow-up from structured template (AI unavailable).`,
        'success',
      );
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not draft follow-up.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleConvertWon = async () => {
    if (!activeLead) return;
    const rev = Number(convertRevenue || 0);
    if (rev <= 0) {
      notify('Enter a positive deal revenue amount first.', 'info');
      return;
    }
    setBusy(true);
    try {
      await apiCall(`/api/customer/leads/${activeLead.id}/convert-to-revenue`, {
        method: 'POST',
        body: JSON.stringify({ workspaceId, revenueUsd: rev }),
      });
      notify(`Marked won & attributed ${fmtMoney(rev)} to Campaigns & ROI.`, 'success');
      setActiveLead(null);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not convert lead.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteLead = async (leadId: string) => {
    setBusy(true);
    try {
      await apiCall(`/api/customer/leads/${leadId}?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: 'DELETE',
      });
      if (activeLead?.id === leadId) setActiveLead(null);
      notify('Lead removed.', 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not delete lead.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    const csv = buildCsv(
      ['name', 'email', 'phone', 'leadSource', 'pipelineStage', 'monthlyValueUsd', 'nextAction', 'notes'],
      leads.map((l) => [l.name, l.email, l.phone || '', l.leadSource, l.pipelineStage, l.monthlyValueUsd, l.nextAction || '', l.notes || '']),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(brandName || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-leads.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Leads CSV downloaded.', 'success');
  };

  const cardCls = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-5';
  const inputCls =
    'w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-orange-500';
  const primaryBtnCls =
    'inline-flex items-center justify-center gap-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer';
  const secondaryBtnCls =
    'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer';

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Leads Inbox</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Capture inquiries live from your shareable link, draft follow-ups in your brand voice, and convert won deals directly into ROI revenue.
          </p>
        </div>
        <button type="button" onClick={handleExportCsv} className={secondaryBtnCls}>
          <Download className="h-3.5 w-3.5" />
          Export CSV
        </button>
      </div>

      {/* Shareable Public Lead Capture Link */}
      <div className={`${cardCls} flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-orange-600 dark:text-orange-400">
            <Link2 className="h-3.5 w-3.5" />
            Shareable Lead-Capture Page (Auto-syncs live to this inbox)
          </div>
          <div className="mt-1 font-mono text-xs text-slate-600 dark:text-slate-300 truncate">{publicFormUrl}</div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button type="button" onClick={() => void onCopy(publicFormUrl)} className={secondaryBtnCls}>
            <Copy className="h-3.5 w-3.5" />
            Copy Link
          </button>
          <a href={publicFormUrl} target="_blank" rel="noreferrer" className={primaryBtnCls}>
            <ExternalLink className="h-3.5 w-3.5" />
            Open Form
          </a>
        </div>
      </div>

      {showAlerts && <LeadAlertCard workspaceId={workspaceId} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} classes={{ card: cardCls, primary: primaryBtnCls, secondary: secondaryBtnCls }} />}

      {/* Live Pipeline Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={cardCls}>
          <div className="text-xs text-slate-500">Total leads</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums">{pipeline.totalLeads}</div>
        </div>
        <div className={cardCls}>
          <div className="text-xs text-slate-500">Open pipeline</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums">{fmtMoney(pipeline.openPipelineValueUsd)}</div>
        </div>
        <div className={cardCls}>
          <div className="text-xs text-slate-500">Won deal value</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {fmtMoney(pipeline.wonValueUsd)}
          </div>
        </div>
        <div className={cardCls}>
          <div className="text-xs text-slate-500">With next follow-up</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums">{pipeline.followUpsSet}</div>
        </div>
      </div>

      {/* Add Lead Form */}
      <form onSubmit={handleAddLead} className={`${cardCls} grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end`}>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Lead name *</label>
          <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="Sara Mansouri" className={inputCls} />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Email</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="sara@brand.com" className={inputCls} />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Phone</label>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 555 0100" className={inputCls} />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Source</label>
          <select value={source} onChange={(e) => setSource(e.target.value)} className={inputCls}>
            <option>Instagram</option>
            <option>TikTok</option>
            <option>LinkedIn</option>
            <option>Facebook</option>
            <option>YouTube</option>
            <option>Web Form</option>
            <option>Direct</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Est. value ($)</label>
          <input type="number" min={0} value={value} onChange={(e) => setValue(e.target.value)} placeholder="500" className={inputCls} />
        </div>
        <button type="submit" disabled={busy} className={primaryBtnCls}>
          <Plus className="h-4 w-4" />
          Add Lead
        </button>
      </form>

      {/* Leads Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 overflow-x-auto">
        {leads.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No leads recorded yet. Share your capture form link above or add a lead manually.
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-4 font-medium">Lead</th>
                <th className="py-3 px-4 font-medium">Contact</th>
                <th className="py-3 px-4 font-medium">Source</th>
                <th className="py-3 px-4 font-medium">Stage</th>
                <th className="py-3 px-4 font-medium">Next Action</th>
                <th className="py-3 px-4 font-medium text-right">Value</th>
                <th className="py-3 px-4 font-medium text-right">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {leads.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-medium">{l.name}</td>
                  <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400">
                    <div>{l.email || '—'}</div>
                    {l.phone && <div className="font-mono">{l.phone}</div>}
                  </td>
                  <td className="py-3 px-4 text-xs whitespace-nowrap">{l.leadSource}</td>
                  <td className="py-3 px-4">
                    <select
                      aria-label={`Pipeline stage for ${l.name}`}
                      value={l.pipelineStage}
                      onChange={(e) => void handleStageChange(l.id, e.target.value)}
                      className="rounded-md border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
                    >
                      <option value="new_lead">New Lead</option>
                      <option value="qualified">Qualified</option>
                      <option value="proposal">Proposal</option>
                      <option value="won">Won</option>
                      <option value="lost">Lost</option>
                    </select>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-500 max-w-[180px] truncate">{l.nextAction || '—'}</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-right">{fmtMoney(l.monthlyValueUsd)}</td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openLead(l)}
                      className="text-xs font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                    >
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* LEAD DETAILS, AI FOLLOW-UP & WON-TO-ROI MODAL */}
      {activeLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] shadow-2xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold">{activeLead.name}</h3>
                <p className="text-xs text-slate-500">
                  Source: {activeLead.leadSource} · {activeLead.email || 'No email'}
                </p>
              </div>
              <button type="button" onClick={() => setActiveLead(null)} aria-label="Close lead details" className="p-1 text-slate-400 hover:text-white cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {/* Quick Contact Row */}
              <div className="flex flex-wrap gap-2">
                {activeLead.email && (
                  <a href={`mailto:${activeLead.email}`} className={secondaryBtnCls}>
                    <Mail className="h-3.5 w-3.5" /> Email
                  </a>
                )}
                {dPhone && (
                  <a
                    href={`https://wa.me/${dPhone.replace(/[^0-9]/g, '')}`}
                    target="_blank"
                    rel="noreferrer"
                    className={secondaryBtnCls}
                  >
                    <Phone className="h-3.5 w-3.5" /> WhatsApp
                  </a>
                )}
              </div>

              {/* Edit Fields */}
              <form onSubmit={handleSaveDetails} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">Stage</label>
                    <select value={dStage} onChange={(e) => setDStage(e.target.value)} className={inputCls}>
                      <option value="new_lead">New Lead</option>
                      <option value="qualified">Qualified</option>
                      <option value="proposal">Proposal</option>
                      <option value="won">Won</option>
                      <option value="lost">Lost</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">Phone / WhatsApp</label>
                    <input value={dPhone} onChange={(e) => setDPhone(e.target.value)} className={inputCls} />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">Deal value ($)</label>
                    <input type="number" min={0} value={dValue} onChange={(e) => setDValue(e.target.value)} className={inputCls} />
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Next follow-up action</label>
                  <input value={dNextAction} onChange={(e) => setDNextAction(e.target.value)} placeholder="Send pricing deck tomorrow at 10am" className={inputCls} />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Notes</label>
                  <textarea rows={3} value={dNotes} onChange={(e) => setDNotes(e.target.value)} className={inputCls} placeholder="Call notes, objections, goals…" />
                </div>
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDeleteLead(activeLead.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-500 hover:underline cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete Lead
                  </button>
                  <button type="submit" disabled={busy} className={primaryBtnCls}>
                    Save Lead Details
                  </button>
                </div>
              </form>

              {/* AI Follow-Up Drafter */}
              <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Sparkles className="h-4 w-4 text-orange-500" />
                    Follow-Up Message Drafter
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Follow-up channel"
                      value={followupChannel}
                      onChange={(e) => setFollowupChannel(e.target.value as typeof followupChannel)}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-1.5 text-xs"
                    >
                      <option value="email">Email</option>
                      <option value="dm">Social DM</option>
                      <option value="whatsapp">WhatsApp</option>
                    </select>
                    <button type="button" disabled={busy} onClick={() => void handleDraftFollowUp()} className={secondaryBtnCls}>
                      <MessageSquare className="h-3.5 w-3.5" />
                      {busy ? 'Drafting…' : 'Draft Reply'}
                    </button>
                  </div>
                </div>
                {followupDraft && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between text-slate-500">
                      <span>Source: {followupDraft.source === 'ai' ? 'Live AI' : 'Structured template (AI unavailable)'}</span>
                      <button
                        type="button"
                        onClick={() =>
                          void onCopy(
                            followupDraft.subject ? `Subject: ${followupDraft.subject}\n\n${followupDraft.message}` : followupDraft.message,
                          )
                        }
                        className="inline-flex items-center gap-1 font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                      >
                        <Copy className="h-3.5 w-3.5" /> Copy
                      </button>
                    </div>
                    {followupDraft.subject && <div className="font-semibold">Subject: {followupDraft.subject}</div>}
                    <p className="whitespace-pre-wrap text-slate-700 dark:text-slate-200">{followupDraft.message}</p>
                  </div>
                )}
              </div>

              {/* Convert Won Deal -> ROI Revenue */}
              <div className="border-t border-slate-200 dark:border-slate-800 pt-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="flex-1">
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                    <Trophy className="h-4 w-4" />
                    Convert Won Deal to Attributed ROI Revenue
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Marks this lead Won and logs real revenue under <strong>{activeLead.leadSource || 'Direct'}</strong> in Campaigns &amp; ROI.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="number"
                    min={1}
                    aria-label="Won deal revenue USD"
                    value={convertRevenue}
                    onChange={(e) => setConvertRevenue(e.target.value)}
                    className="w-28 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono"
                  />
                  <button type="button" disabled={busy} onClick={() => void handleConvertWon()} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer">
                    Mark Won &amp; Log
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
