import React, { useEffect, useMemo, useState } from 'react';
import { Plus, CheckCircle2, Upload, Trash2, Printer, Download, Sparkles, RotateCcw, Edit3 } from 'lucide-react';
import {
  computeBudgetUtilization,
  computeFinancialStatements,
  formatCurrency,
  isInvoiceOverdue,
} from '../../utils/bosMetrics.ts';
import { buildCsv } from '../../utils/importExport.ts';
import type { InvoiceRecord } from '../../types/bos.ts';
import {
  HonestNotice,
  ModalShell,
  PageHeader,
  Panel,
  StatusBadge,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
  isoDay,
  quarterName,
  type ModuleProps,
} from './shared.tsx';

export function FinanceModule({ data, onRefresh, apiCall, notify, onOpenImport }: ModuleProps) {
  const [tab, setTab] = useState<'statements' | 'ledger' | 'invoices' | 'accounts' | 'budgets'>('statements');
  const [previewInv, setPreviewInv] = useState<InvoiceRecord | null>(null);
  const [je, setJe] = useState({
    entryDate: new Date().toISOString().slice(0, 10),
    reference: '',
    description: '',
    debitAccountCode: data.accounts[0]?.code || '1000',
    creditAccountCode: data.accounts[4]?.code || '4000',
    amountUsd: 500,
  });
  const [inv, setInv] = useState({
    number: '',
    counterparty: '',
    clientId: '',
    type: 'receivable',
    amountUsd: 1000,
    dueDate: isoDay(30),
  });
  const [accForm, setAccForm] = useState({ code: '', name: '', accountType: 'expense' });
  const [invSearch, setInvSearch] = useState('');
  const [invFilter, setInvFilter] = useState<'all' | 'open' | 'overdue' | 'paid'>('all');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerStatus, setLedgerStatus] = useState<'all' | 'posted' | 'reversed'>('all');
  const [editingInv, setEditingInv] = useState<{ id: string; number: string; counterparty: string; amountUsd: number; dueDate: string; status: string } | null>(null);
  const [editingAcc, setEditingAcc] = useState<{ id: string; code: string; name: string } | null>(null);
  const [editingBdg, setEditingBdg] = useState<{ id: string; period: string; allocatedUsd: number; spentUsd: number } | null>(null);
  const [bdgForm, setBdgForm] = useState({ departmentId: data.departments[0]?.id || '', period: quarterName(), allocatedUsd: 5000, spentUsd: 0 });
  const [cfoFocus, setCfoFocus] = useState('');
  const [cfoLoading, setCfoLoading] = useState(false);
  const [cfoReport, setCfoReport] = useState<{ text: string; provider: string; latencyMs: number } | null>(null);

  useEffect(() => {
    if (data.accounts.length > 0 && !data.accounts.some((a) => a.code === je.debitAccountCode)) {
      setJe((p) => ({
        ...p,
        debitAccountCode: data.accounts[0]?.code || '1000',
        creditAccountCode: data.accounts[Math.min(4, data.accounts.length - 1)]?.code || '4000',
      }));
    }
  }, [data.activeWorkspaceId, data.accounts, je.debitAccountCode]);

  const filteredLedger = useMemo(
    () =>
      data.journalEntries.filter((j) => {
        const matchText = !ledgerSearch.trim() || `${j.reference} ${j.description} ${j.debitAccountCode} ${j.creditAccountCode}`.toLowerCase().includes(ledgerSearch.toLowerCase());
        const matchStatus = ledgerStatus === 'all' || j.status === ledgerStatus;
        return matchText && matchStatus;
      }),
    [data.journalEntries, ledgerSearch, ledgerStatus],
  );

  const fs = useMemo(
    () => computeFinancialStatements(data.accounts, data.journalEntries, data.invoices),
    [data.accounts, data.journalEntries, data.invoices],
  );
  const budgetUtils = useMemo(() => computeBudgetUtilization(data.budgets), [data.budgets]);
  const filteredInvoices = useMemo(
    () =>
      data.invoices.filter((i) => {
        const matchesText = !invSearch.trim() || `${i.number} ${i.counterparty}`.toLowerCase().includes(invSearch.toLowerCase());
        const overdue = isInvoiceOverdue(i);
        if (invFilter === 'paid') return matchesText && i.status === 'paid';
        if (invFilter === 'overdue') return matchesText && overdue;
        if (invFilter === 'open') return matchesText && i.status !== 'paid';
        return matchesText;
      }),
    [data.invoices, invSearch, invFilter],
  );

  return (
    <div>
      <PageHeader
        title="13 · Finance & Accounting"
        subtitle="Double-entry General Ledger, Chart of Accounts CRUD, AR/AP Invoices, CSV Import, Trial Balance, P&L, and Balance Sheet."
        actions={
          <>
            <button type="button" onClick={() => onOpenImport?.('journal_entries')} className={btnSecondaryCls}><Upload className="h-3.5 w-3.5" /> Import Journals</button>
            <button type="button" onClick={() => onOpenImport?.('invoices')} className={btnSecondaryCls}><Upload className="h-3.5 w-3.5" /> Import Invoices</button>
          </>
        }
      />
      <HonestNotice
        tone="sky"
        title="Statutory Accounting Notice"
        message="This double-entry ledger handles operational tracking and reconciled trial balances. For regulated local tax/VAT filing, integrate with ERPNext or export journals to a licensed accountant."
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Panel className="p-3.5"><div className="text-[10px] text-slate-500 uppercase">Cash Balance</div><div className="font-mono text-lg font-bold text-white mt-0.5">{formatCurrency(fs.cashBalance)}</div></Panel>
        <Panel className="p-3.5"><div className="text-[10px] text-slate-500 uppercase">Net Profit</div><div className="font-mono text-lg font-bold text-emerald-400 mt-0.5">{formatCurrency(fs.netProfit)}</div></Panel>
        <Panel className="p-3.5"><div className="text-[10px] text-slate-500 uppercase">Open AR / AP</div><div className="font-mono text-lg font-bold text-sky-400 mt-0.5">{formatCurrency(fs.receivablesOpen)} / {formatCurrency(fs.payablesOpen)}</div></Panel>
        <Panel className="p-3.5"><div className="text-[10px] text-slate-500 uppercase">Trial Balance</div><div className={`font-mono text-lg font-bold mt-0.5 ${fs.isBalanced ? 'text-emerald-400' : 'text-rose-400'}`}>{fs.isBalanced ? 'BALANCED' : 'UNBALANCED'}</div></Panel>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        {(['statements', 'ledger', 'invoices', 'accounts', 'budgets'] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize cursor-pointer ${tab === t ? 'bg-orange-500 text-white' : 'bg-[#0c1322] border border-slate-700/60 text-slate-300'}`}>
            {t}
          </button>
        ))}
      </div>

      {tab === 'statements' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Panel className="lg:col-span-8 overflow-x-auto">
            <div className="p-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-white">
              <span>Trial Balance (DR {formatCurrency(fs.totalDebits)} = CR {formatCurrency(fs.totalCredits)})</span>
              <button
                type="button"
                onClick={() => {
                  const csv = buildCsv(
                    ['code', 'name', 'accountType', 'debitTotal', 'creditTotal', 'netBalance'],
                    fs.trialBalance.map((l) => [l.code, l.name, l.accountType, l.debitTotal, l.creditTotal, l.netBalance]),
                  );
                  const blob = new Blob([csv], { type: 'text/csv' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a'); a.href = url; a.download = 'multiverse-trial-balance.csv'; a.click();
                  URL.revokeObjectURL(url);
                }}
                className={btnSecondaryCls}
              >
                <Download className="h-3 w-3" /> Export CSV
              </button>
            </div>
            <table className="w-full text-xs">
              <thead className="border-b border-slate-800 text-slate-500 text-left">
                <tr><th className="p-3">Code</th><th className="p-3">Account</th><th className="p-3">Type</th><th className="p-3 text-right">Debits</th><th className="p-3 text-right">Credits</th><th className="p-3 text-right">Net</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {fs.trialBalance.map((l) => (
                  <tr key={l.code}>
                    <td className="p-3 font-mono text-orange-400">{l.code}</td>
                    <td className="p-3 font-semibold text-white">{l.name}</td>
                    <td className="p-3 uppercase text-[10px] text-slate-400">{l.accountType}</td>
                    <td className="p-3 text-right font-mono">{formatCurrency(l.debitTotal)}</td>
                    <td className="p-3 text-right font-mono">{formatCurrency(l.creditTotal)}</td>
                    <td className="p-3 text-right font-mono font-bold text-white">{formatCurrency(l.netBalance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
          <Panel className="lg:col-span-4 p-4 space-y-3 text-xs">
            <h3 className="font-display text-sm font-bold text-white">P&L, Cash Flow & Balance Sheet</h3>
            <div className="space-y-1.5 border-b border-slate-800 pb-3">
              <div className="flex justify-between"><span className="text-slate-400">Revenue</span><span className="font-mono text-emerald-400">{formatCurrency(fs.revenue)}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Expenses</span><span className="font-mono text-rose-400">{formatCurrency(fs.expenses)}</span></div>
              <div className="flex justify-between font-bold text-white pt-1"><span>Net Profit</span><span className="font-mono">{formatCurrency(fs.netProfit)}</span></div>
            </div>
            <div className="space-y-1.5 border-b border-slate-800 pb-3">
              <div className="flex justify-between"><span className="text-slate-400">Operating Cash</span><span className="font-mono text-sky-400">{formatCurrency(fs.cashBalance)}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Overdue Invoices</span><span className="font-mono text-amber-400">{fs.overdueInvoicesCount}</span></div>
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between"><span className="text-slate-400">Total Assets</span><span className="font-mono text-white">{formatCurrency(fs.assets)}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Total Liabilities</span><span className="font-mono text-white">{formatCurrency(fs.liabilities)}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Equity + Retained</span><span className="font-mono text-sky-400">{formatCurrency(fs.equity + fs.netProfit)}</span></div>
            </div>
            <div className="pt-3 border-t border-slate-800 space-y-2">
              <input value={cfoFocus} onChange={(e) => setCfoFocus(e.target.value)} className={inputCls} placeholder="CFO focus (e.g. cash runway, overdue AR)…" />
              <button
                type="button"
                disabled={cfoLoading}
                onClick={async () => {
                  setCfoLoading(true);
                  try {
                    const res = await apiCall('/api/finance/ai-analyze', {
                      method: 'POST',
                      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, focus: cfoFocus.trim() || undefined }),
                    });
                    setCfoReport({ text: res.analysis, provider: res.provider, latencyMs: res.latencyMs });
                    notify(`AI CFO analysis completed via ${res.provider}.`, 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'CFO analysis failed', 'error');
                  } finally {
                    setCfoLoading(false);
                  }
                }}
                className={`${btnPrimaryCls} w-full justify-center`}
              >
                <Sparkles className="h-3.5 w-3.5" /> {cfoLoading ? 'Analyzing Ledger…' : 'AI CFO Analysis'}
              </button>
            </div>
          </Panel>
          {cfoReport && (
            <Panel className="lg:col-span-12 p-4 border border-sky-500/30 text-xs">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="font-mono text-[10px] uppercase font-bold text-sky-400">AI CFO Financial Analysis</span>
                <span className="font-mono text-[10px] text-slate-500">{cfoReport.provider} · {cfoReport.latencyMs}ms</span>
              </div>
              <div className="text-slate-200 whitespace-pre-wrap leading-relaxed">{cfoReport.text}</div>
            </Panel>
          )}
        </div>
      )}

      {tab === 'ledger' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Panel className="lg:col-span-4 p-4">
            <h3 className="font-display text-sm font-bold text-white mb-3">Post Double-Entry Journal</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiCall('/api/journal-entries', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, ...je }) });
                  setJe({ ...je, reference: '', description: '' });
                  notify('Balanced journal entry posted.', 'success');
                  await onRefresh();
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'Journal post failed', 'error');
                }
              }}
              className="space-y-2.5"
            >
              <input type="date" value={je.entryDate} onChange={(e) => setJe({ ...je, entryDate: e.target.value })} className={inputCls} />
              <input value={je.reference} onChange={(e) => setJe({ ...je, reference: e.target.value })} className={inputCls} placeholder="Reference" required />
              <input value={je.description} onChange={(e) => setJe({ ...je, description: e.target.value })} className={inputCls} placeholder="Description" required />
              <select value={je.debitAccountCode} onChange={(e) => setJe({ ...je, debitAccountCode: e.target.value })} className={inputCls}>
                {data.accounts.map((a) => <option key={a.code} value={a.code}>DR {a.code} — {a.name}</option>)}
              </select>
              <select value={je.creditAccountCode} onChange={(e) => setJe({ ...je, creditAccountCode: e.target.value })} className={inputCls}>
                {data.accounts.map((a) => <option key={a.code} value={a.code}>CR {a.code} — {a.name}</option>)}
              </select>
              <input type="number" min="0.01" step="0.01" value={je.amountUsd} onChange={(e) => setJe({ ...je, amountUsd: Number(e.target.value) })} className={inputCls} required />
              <button type="submit" className={`${btnPrimaryCls} w-full justify-center`}><Plus className="h-3.5 w-3.5" /> Post Entry</button>
            </form>
          </Panel>
          <Panel className="lg:col-span-8 overflow-x-auto">
            <div className="p-3 border-b border-slate-800 flex flex-wrap gap-2">
              <input value={ledgerSearch} onChange={(e) => setLedgerSearch(e.target.value)} className={`${inputCls} max-w-xs`} placeholder="Search ref, description, or GL code…" />
              <select value={ledgerStatus} onChange={(e) => setLedgerStatus(e.target.value as any)} className={`${inputCls} max-w-[140px]`}>
                <option value="all">All Entries</option>
                <option value="posted">Posted</option>
                <option value="reversed">Reversed</option>
              </select>
            </div>
            <table className="w-full text-xs">
              <thead className="border-b border-slate-800 text-slate-500 text-left">
                <tr><th className="p-3">Date</th><th className="p-3">Ref</th><th className="p-3">Description</th><th className="p-3">DR / CR</th><th className="p-3">Status</th><th className="p-3 text-right">Amount</th><th className="p-3"></th></tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredLedger.map((j) => (
                  <tr key={j.id} className={j.status === 'reversed' ? 'opacity-60' : ''}>
                    <td className="p-3 font-mono text-slate-400">{j.entryDate}</td>
                    <td className="p-3 font-mono text-orange-400">{j.reference}</td>
                    <td className="p-3 text-white">{j.description}</td>
                    <td className="p-3 font-mono text-[11px]">{j.debitAccountCode} → {j.creditAccountCode}</td>
                    <td className="p-3"><StatusBadge status={j.status} /></td>
                    <td className="p-3 text-right font-mono font-bold text-emerald-400">{formatCurrency(j.amountUsd)}</td>
                    <td className="p-3 text-right">
                      {j.status === 'posted' && !j.reference.startsWith('REV-') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const res = await apiCall(`/api/journal-entries/${j.id}/reverse`, {
                                method: 'POST',
                                body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
                              });
                              notify(`Posted balanced reversal ${res.reversal.reference}.`, 'info');
                              await onRefresh();
                            } catch (err) {
                              notify(err instanceof Error ? err.message : 'Reversal failed', 'error');
                            }
                          }}
                          className={btnSecondaryCls}
                          title="Post balanced reversing entry"
                        >
                          <RotateCcw className="h-3 w-3 text-amber-400" /> Reverse
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </div>
      )}

      {tab === 'invoices' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Panel className="lg:col-span-4 p-4">
            <h3 className="font-display text-sm font-bold text-white mb-3">New AR/AP Invoice</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiCall('/api/resources/invoices', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, ...inv, clientId: inv.clientId || null, category: 'Services', currency: 'USD', status: 'sent' }) });
                setInv({ ...inv, number: '', counterparty: '', clientId: '' });
                notify('Invoice created.', 'success');
                await onRefresh();
              }}
              className="space-y-2.5"
            >
              <input value={inv.number} onChange={(e) => setInv({ ...inv, number: e.target.value })} className={inputCls} placeholder="Number (empty: the next free one)" aria-label="Invoice number" />
              <select
                value={inv.clientId}
                onChange={(e) => {
                  const id = e.target.value;
                  const c = data.clients.find((cl) => cl.id === id);
                  setInv({ ...inv, clientId: id, counterparty: c ? c.name : inv.counterparty });
                }}
                className={inputCls}
              >
                <option value="">Link CRM Client (optional)</option>
                {data.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <input value={inv.counterparty} onChange={(e) => setInv({ ...inv, counterparty: e.target.value })} className={inputCls} placeholder="Client or Vendor" required />
              <select value={inv.type} onChange={(e) => setInv({ ...inv, type: e.target.value })} className={inputCls}>
                <option value="receivable">Receivable (AR)</option>
                <option value="payable">Payable (AP)</option>
              </select>
              <input type="number" min="1" value={inv.amountUsd} onChange={(e) => setInv({ ...inv, amountUsd: Number(e.target.value) })} className={inputCls} required />
              <input type="date" value={inv.dueDate} onChange={(e) => setInv({ ...inv, dueDate: e.target.value })} className={inputCls} />
              <button type="submit" className={`${btnPrimaryCls} w-full justify-center`}><Plus className="h-3.5 w-3.5" /> Create Invoice</button>
            </form>
          </Panel>
          <Panel className="lg:col-span-8 overflow-x-auto">
            <div className="p-3 border-b border-slate-800 flex flex-wrap gap-2">
              <input value={invSearch} onChange={(e) => setInvSearch(e.target.value)} className={`${inputCls} max-w-xs`} placeholder="Search invoice # or counterparty…" />
              <select value={invFilter} onChange={(e) => setInvFilter(e.target.value as any)} className={`${inputCls} max-w-[140px]`}>
                <option value="all">All Invoices</option>
                <option value="open">Open</option>
                <option value="overdue">Overdue</option>
                <option value="paid">Paid</option>
              </select>
            </div>
            <table className="w-full text-xs">
              <thead className="border-b border-slate-800 text-slate-500 text-left">
                <tr><th className="p-3">Number</th><th className="p-3">Counterparty</th><th className="p-3">Type</th><th className="p-3">Due</th><th className="p-3">Amount</th><th className="p-3">Status</th><th className="p-3"></th></tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredInvoices.map((i) => {
                  const overdue = isInvoiceOverdue(i);
                  return (
                  <tr key={i.id}>
                    <td className="p-3 font-mono text-orange-400">{i.number}</td>
                    <td className="p-3 text-white font-semibold">{i.counterparty}</td>
                    <td className="p-3 uppercase text-[10px]">{i.type}</td>
                    <td className={`p-3 font-mono ${overdue ? 'text-rose-400 font-bold' : 'text-slate-400'}`}>{i.dueDate}</td>
                    <td className="p-3 font-mono font-bold text-white">{formatCurrency(i.amountUsd)}</td>
                    <td className="p-3"><StatusBadge status={overdue ? 'overdue' : i.status} /></td>
                    <td className="p-3 text-right flex justify-end gap-1.5">
                      <button aria-label="Edit invoice"
                        type="button"
                        onClick={() => setEditingInv({ id: i.id, number: i.number, counterparty: i.counterparty, amountUsd: i.amountUsd, dueDate: i.dueDate || '', status: i.status })}
                        className="text-slate-400 hover:text-sky-400 cursor-pointer"
                        title="Edit invoice"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button aria-label="Printable Invoice" type="button" onClick={() => setPreviewInv(i)} className={btnSecondaryCls} title="Printable Invoice">
                        <Printer className="h-3 w-3 text-sky-400" />
                      </button>
                      {i.status !== 'paid' && (
                        <button type="button" onClick={async () => { await apiCall(`/api/resources/invoices/${i.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, status: 'paid' }) }); notify(`Invoice ${i.number} paid.`, 'success'); await onRefresh(); }} className={btnSecondaryCls}>
                          <CheckCircle2 className="h-3 w-3 text-emerald-400" /> Paid
                        </button>
                      )}
                      <button aria-label="Delete" type="button" onClick={async () => { await apiCall(`/api/resources/invoices/${i.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' }); await onRefresh(); }} className="text-slate-500 hover:text-rose-400 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="p-3 border-t border-slate-800 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const csv = buildCsv(
                    ['number', 'counterparty', 'type', 'dueDate', 'amountUsd', 'status'],
                    data.invoices.map((r) => [r.number, r.counterparty, r.type, r.dueDate, r.amountUsd, r.status]),
                  );
                  const blob = new Blob([csv], { type: 'text/csv' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a'); a.href = url; a.download = 'multiverse-invoices.csv'; a.click();
                  URL.revokeObjectURL(url);
                }}
                className={btnSecondaryCls}
              >
                <Download className="h-3.5 w-3.5" /> Export Invoices CSV
              </button>
              <button
                type="button"
                onClick={() => {
                  const csv = buildCsv(
                    ['entryDate', 'reference', 'description', 'debitAccountCode', 'creditAccountCode', 'amountUsd', 'status'],
                    data.journalEntries.map((r) => [r.entryDate, r.reference, r.description, r.debitAccountCode, r.creditAccountCode, r.amountUsd, r.status]),
                  );
                  const blob = new Blob([csv], { type: 'text/csv' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a'); a.href = url; a.download = 'multiverse-ledger.csv'; a.click();
                  URL.revokeObjectURL(url);
                }}
                className={btnSecondaryCls}
              >
                <Download className="h-3.5 w-3.5" /> Export Ledger CSV
              </button>
            </div>
          </Panel>
          {previewInv && (
            <ModalShell title={`Invoice ${previewInv.number}`} onClose={() => setPreviewInv(null)} maxWidth="max-w-lg">
              <div className="bg-white text-slate-900 rounded-xl p-6 space-y-4 text-xs">
                <div className="flex justify-between items-start border-b border-slate-200 pb-4">
                  <div>
                    <div className="font-display text-lg font-bold tracking-tight">MULTIVERSE ADVANCE</div>
                    <div className="text-[11px] text-slate-500">AI Business Operating System</div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono font-bold text-orange-600 text-sm">{previewInv.number}</div>
                    <div className="text-[11px] text-slate-500 uppercase">{previewInv.type} · {previewInv.status}</div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <div className="text-[10px] uppercase text-slate-400 font-semibold">Counterparty</div>
                    <div className="font-bold text-sm mt-0.5">{previewInv.counterparty}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] uppercase text-slate-400 font-semibold">Due Date</div>
                    <div className="font-mono font-semibold mt-0.5">{previewInv.dueDate || 'Due on receipt'}</div>
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 flex justify-between items-center">
                  <span className="font-semibold text-slate-600">Total Amount Due</span>
                  <span className="font-mono text-2xl font-bold text-slate-900">{formatCurrency(previewInv.amountUsd)}</span>
                </div>
                <div className="text-[10px] text-slate-400">
                  Generated from PostgreSQL operational ledger. For statutory VAT/tax filing, export to ERPNext or your licensed accountant.
                </div>
              </div>
              <div className="flex justify-end gap-2 mt-4">
                <button type="button" onClick={() => setPreviewInv(null)} className={btnSecondaryCls}>Close</button>
                <button type="button" onClick={() => window.print()} className={btnPrimaryCls}>
                  <Printer className="h-3.5 w-3.5" /> Print / Save PDF
                </button>
              </div>
            </ModalShell>
          )}
        </div>
      )}

      {tab === 'accounts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Panel className="lg:col-span-4 p-4">
            <h3 className="font-display text-sm font-bold text-white mb-3">Add GL Account</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiCall('/api/accounts', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, ...accForm }) });
                  setAccForm({ code: '', name: '', accountType: 'expense' });
                  notify('Account added to Chart of Accounts.', 'success');
                  await onRefresh();
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'Error adding account', 'error');
                }
              }}
              className="space-y-3"
            >
              <input required value={accForm.code} onChange={(e) => setAccForm({ ...accForm, code: e.target.value })} className={inputCls} placeholder="Code (e.g. 5400)" />
              <input required value={accForm.name} onChange={(e) => setAccForm({ ...accForm, name: e.target.value })} className={inputCls} placeholder="Account Name" />
              <select value={accForm.accountType} onChange={(e) => setAccForm({ ...accForm, accountType: e.target.value })} className={inputCls}>
                <option value="asset">Asset</option>
                <option value="liability">Liability</option>
                <option value="equity">Equity</option>
                <option value="revenue">Revenue</option>
                <option value="expense">Expense</option>
              </select>
              <button type="submit" className={`${btnPrimaryCls} w-full justify-center`}><Plus className="h-3.5 w-3.5" /> Add Account</button>
            </form>
          </Panel>
          <Panel className="lg:col-span-8 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="border-b border-slate-800 text-slate-500 text-left"><tr><th className="p-3">Code</th><th className="p-3">Name</th><th className="p-3">Type</th><th className="p-3"></th></tr></thead>
              <tbody className="divide-y divide-slate-800/70">
                {data.accounts.map((a) => (
                  <tr key={a.id}>
                    <td className="p-3 font-mono text-orange-400">{a.code}</td>
                    <td className="p-3 text-white font-semibold">{a.name}</td>
                    <td className="p-3 uppercase text-[10px] text-slate-400">{a.accountType}</td>
                    <td className="p-3 text-right whitespace-nowrap space-x-2">
                      <button aria-label="Rename GL account"
                        type="button"
                        onClick={() => setEditingAcc({ id: a.id, code: a.code, name: a.name })}
                        className="text-slate-400 hover:text-sky-400 cursor-pointer"
                        title="Rename GL account"
                      >
                        <Edit3 className="h-3.5 w-3.5 inline" />
                      </button>
                      <button aria-label="Delete unused GL account"
                        type="button"
                        onClick={async () => {
                          try {
                            await apiCall(`/api/accounts/${a.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                            notify(`Deleted account ${a.code}.`, 'info');
                            await onRefresh();
                          } catch (err) {
                            notify(err instanceof Error ? err.message : 'Cannot delete account', 'error');
                          }
                        }}
                        className="text-slate-500 hover:text-rose-400 cursor-pointer"
                        title="Delete unused GL account"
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

      {tab === 'budgets' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Panel className="lg:col-span-4 p-4">
            <h3 className="font-display text-sm font-bold text-white mb-3">Create Department Budget</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiCall('/api/resources/budgets', {
                  method: 'POST',
                  body: JSON.stringify({
                    workspaceId: data.activeWorkspaceId,
                    departmentId: bdgForm.departmentId || null,
                    period: bdgForm.period,
                    allocatedUsd: Number(bdgForm.allocatedUsd),
                    spentUsd: Number(bdgForm.spentUsd),
                    status: 'active',
                  }),
                });
                notify('Budget created.', 'success');
                await onRefresh();
              }}
              className="space-y-2.5"
            >
              <select value={bdgForm.departmentId} onChange={(e) => setBdgForm({ ...bdgForm, departmentId: e.target.value })} className={inputCls}>
                {data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <input required value={bdgForm.period} onChange={(e) => setBdgForm({ ...bdgForm, period: e.target.value })} className={inputCls} placeholder="Period (e.g. 2027-Q1)" />
              <div className="grid grid-cols-2 gap-2">
                <input type="number" min="0" value={bdgForm.allocatedUsd} onChange={(e) => setBdgForm({ ...bdgForm, allocatedUsd: Number(e.target.value) })} className={inputCls} placeholder="Allocated $" />
                <input type="number" min="0" value={bdgForm.spentUsd} onChange={(e) => setBdgForm({ ...bdgForm, spentUsd: Number(e.target.value) })} className={inputCls} placeholder="Spent $" />
              </div>
              <button type="submit" className={`${btnPrimaryCls} w-full justify-center`}><Plus className="h-3.5 w-3.5" /> Save Budget</button>
            </form>
          </Panel>
          <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-3">
            {budgetUtils.map((u) => {
              const dept = data.departments.find((d) => d.id === u.departmentId);
              const pct = Math.min(100, u.utilizationPct ?? 0);
              const barColor = u.status === 'exceeded' ? 'bg-rose-500' : u.status === 'warning' ? 'bg-amber-500' : 'bg-emerald-500';
              return (
                <Panel key={u.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-white">{dept?.name || 'Department'}</div>
                      <div className="text-[10px] text-slate-500">{u.period}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button aria-label="Edit budget"
                        type="button"
                        onClick={() => setEditingBdg({ id: u.id, period: u.period, allocatedUsd: u.allocatedUsd, spentUsd: u.spentUsd })}
                        className="text-slate-400 hover:text-sky-400 cursor-pointer"
                        title="Edit budget"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button aria-label="Delete"
                        type="button"
                        onClick={async () => {
                          await apiCall(`/api/resources/budgets/${u.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                          notify('Budget deleted.', 'info');
                          await onRefresh();
                        }}
                        className="text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex justify-between items-baseline">
                    <span className="font-mono text-base font-bold text-emerald-400">{formatCurrency(u.allocatedUsd)}</span>
                    <span className={`font-mono text-[11px] font-bold ${u.status === 'exceeded' ? 'text-rose-400' : u.status === 'warning' ? 'text-amber-400' : 'text-slate-300'}`}>
                      {u.utilizationPct !== null ? `${u.utilizationPct}% used` : 'Unallocated'}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                    <label className="flex items-center gap-1.5">
                      <span>Spent $</span>
                      <input
                        type="number"
                        min="0"
                        defaultValue={u.spentUsd}
                        onBlur={async (e) => {
                          const nextVal = Number(e.target.value);
                          if (!Number.isFinite(nextVal) || nextVal === u.spentUsd) return;
                          await apiCall(`/api/resources/budgets/${u.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ workspaceId: data.activeWorkspaceId, spentUsd: nextVal }),
                          });
                          notify('Budget spend updated.', 'success');
                          await onRefresh();
                        }}
                        className="w-20 rounded bg-[#070b15] border border-slate-700 px-1.5 py-0.5 font-mono text-white"
                      />
                    </label>
                    <span>Remaining: {formatCurrency(u.remainingUsd)}</span>
                  </div>
                </Panel>
              );
            })}
          </div>
        </div>
      )}
      {editingInv && (
        <ModalShell title={`Edit Invoice ${editingInv.number}`} onClose={() => setEditingInv(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall(`/api/resources/invoices/${editingInv.id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                  workspaceId: data.activeWorkspaceId,
                  counterparty: editingInv.counterparty,
                  amountUsd: Number(editingInv.amountUsd),
                  dueDate: editingInv.dueDate,
                  status: editingInv.status,
                }),
              });
              setEditingInv(null);
              notify('Invoice updated.', 'success');
              await onRefresh();
            }}
            className="space-y-3"
          >
            <input required value={editingInv.counterparty} onChange={(e) => setEditingInv({ ...editingInv, counterparty: e.target.value })} className={inputCls} />
            <div className="grid grid-cols-2 gap-2">
              <input type="number" min="0.01" step="0.01" value={editingInv.amountUsd} onChange={(e) => setEditingInv({ ...editingInv, amountUsd: Number(e.target.value) })} className={inputCls} />
              <input type="date" value={editingInv.dueDate} onChange={(e) => setEditingInv({ ...editingInv, dueDate: e.target.value })} className={inputCls} />
            </div>
            <select value={editingInv.status} onChange={(e) => setEditingInv({ ...editingInv, status: e.target.value })} className={inputCls}>
              <option value="draft">draft</option>
              <option value="sent">sent</option>
              <option value="awaiting_approval">awaiting_approval</option>
              <option value="paid">paid</option>
              <option value="overdue">overdue</option>
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingInv(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save Invoice</button>
            </div>
          </form>
        </ModalShell>
      )}
      {editingAcc && (
        <ModalShell title={`Rename GL Account ${editingAcc.code}`} onClose={() => setEditingAcc(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall(`/api/accounts/${editingAcc.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ workspaceId: data.activeWorkspaceId, name: editingAcc.name }),
              });
              setEditingAcc(null);
              notify('GL account renamed.', 'success');
              await onRefresh();
            }}
            className="space-y-3"
          >
            <input required value={editingAcc.name} onChange={(e) => setEditingAcc({ ...editingAcc, name: e.target.value })} className={inputCls} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingAcc(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save Name</button>
            </div>
          </form>
        </ModalShell>
      )}
      {editingBdg && (
        <ModalShell title="Edit Department Budget" onClose={() => setEditingBdg(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall(`/api/resources/budgets/${editingBdg.id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                  workspaceId: data.activeWorkspaceId,
                  period: editingBdg.period,
                  allocatedUsd: Number(editingBdg.allocatedUsd),
                  spentUsd: Number(editingBdg.spentUsd),
                }),
              });
              setEditingBdg(null);
              notify('Budget updated.', 'success');
              await onRefresh();
            }}
            className="space-y-3"
          >
            <input required value={editingBdg.period} onChange={(e) => setEditingBdg({ ...editingBdg, period: e.target.value })} className={inputCls} placeholder="Period" />
            <div className="grid grid-cols-2 gap-2">
              <input type="number" min="0" value={editingBdg.allocatedUsd} onChange={(e) => setEditingBdg({ ...editingBdg, allocatedUsd: Number(e.target.value) })} className={inputCls} placeholder="Allocated $" />
              <input type="number" min="0" value={editingBdg.spentUsd} onChange={(e) => setEditingBdg({ ...editingBdg, spentUsd: Number(e.target.value) })} className={inputCls} placeholder="Spent $" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingBdg(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save Budget</button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}

export function HrModule({ data, onRefresh, apiCall, notify, onOpenImport }: ModuleProps) {
  const [fullName, setFullName] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [email, setEmail] = useState('');
  const [departmentId, setDepartmentId] = useState(data.departments[0]?.id || '');
  const [role, setRole] = useState('admin');
  const [hrSearch, setHrSearch] = useState('');
  const [hrRoleFilter, setHrRoleFilter] = useState('all');
  const [editingStaff, setEditingStaff] = useState<{ id: string; fullName: string; jobTitle: string; email: string; departmentId: string } | null>(null);
  const filteredStaff = data.humanStaff.filter((h) => {
    const matchText = !hrSearch.trim() || `${h.fullName} ${h.jobTitle} ${h.email}`.toLowerCase().includes(hrSearch.toLowerCase());
    const matchRole = hrRoleFilter === 'all' || h.role === hrRoleFilter;
    return matchText && matchRole;
  });

  return (
    <div>
      <PageHeader
        title="14 · Human Resources"
        subtitle="Human personnel administration strictly separated from the AI Workforce, plus CSV/JSON import."
        actions={
          <button type="button" onClick={() => onOpenImport?.('human_staff')} className={btnSecondaryCls}>
            <Upload className="h-3.5 w-3.5" /> Import Staff CSV
          </button>
        }
      />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Panel className="lg:col-span-4 p-4">
          <h3 className="font-display text-sm font-bold text-white mb-3">Add Human Team Member</h3>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall('/api/resources/human-staff', {
                method: 'POST',
                body: JSON.stringify({
                  workspaceId: data.activeWorkspaceId,
                  fullName,
                  jobTitle,
                  email,
                  departmentId: departmentId || null,
                  role,
                  status: 'active',
                }),
              });
              setFullName(''); setJobTitle(''); setEmail('');
              notify('Human personnel record added.', 'success');
              await onRefresh();
            }}
            className="space-y-3"
          >
            <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputCls} placeholder="Full Name" />
            <input required value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} className={inputCls} placeholder="Job Title" />
            <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} placeholder="Email" />
            <div className="grid grid-cols-2 gap-2">
              <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className={inputCls}>
                <option value="">No Department</option>
                {data.departments.map((d) => <option key={d.id} value={d.id}>{d.shortName}</option>)}
              </select>
              <select value={role} onChange={(e) => setRole(e.target.value)} className={inputCls}>
                <option value="owner">Owner</option>
                <option value="admin">Admin</option>
                <option value="manager">Manager</option>
                <option value="viewer">Viewer</option>
              </select>
            </div>
            <button type="submit" className={`${btnPrimaryCls} w-full justify-center`}><Plus className="h-3.5 w-3.5" /> Add Human Staff</button>
          </form>
        </Panel>
        <div className="lg:col-span-8 space-y-4">
          <Panel className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="font-display text-sm font-bold text-white">Human Personnel ({filteredStaff.length}/{data.humanStaff.length})</h3>
              <div className="flex flex-wrap gap-2">
                <input value={hrSearch} onChange={(e) => setHrSearch(e.target.value)} className={`${inputCls} max-w-[180px]`} placeholder="Search staff…" />
                <select value={hrRoleFilter} onChange={(e) => setHrRoleFilter(e.target.value)} className={`${inputCls} max-w-[130px]`}>
                  <option value="all">All Roles</option>
                  <option value="owner">Owner</option>
                  <option value="admin">Admin</option>
                  <option value="manager">Manager</option>
                  <option value="viewer">Viewer</option>
                </select>
              </div>
            </div>
            <div className="space-y-2">
              {filteredStaff.map((h) => {
                const dept = data.departments.find((d) => d.id === h.departmentId);
                return (
                  <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#070b15] border border-slate-800 p-3 text-xs">
                    <div>
                      <div className="font-bold text-white">{h.fullName}</div>
                      <div className="text-[11px] text-slate-400">{h.jobTitle}{dept ? ` · ${dept.shortName}` : ''} · {h.email}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={h.role}
                        onChange={async (e) => {
                          await apiCall(`/api/resources/human-staff/${h.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ workspaceId: data.activeWorkspaceId, role: e.target.value }),
                          });
                          notify('Staff role updated.', 'success');
                          await onRefresh();
                        }}
                        className="rounded-lg bg-[#0c1322] border border-slate-700 px-2 py-1 text-[10px] font-mono uppercase text-sky-400"
                      >
                        <option value="owner">owner</option>
                        <option value="admin">admin</option>
                        <option value="manager">manager</option>
                        <option value="viewer">viewer</option>
                      </select>
                      <select
                        value={h.status}
                        onChange={async (e) => {
                          await apiCall(`/api/resources/human-staff/${h.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ workspaceId: data.activeWorkspaceId, status: e.target.value }),
                          });
                          await onRefresh();
                        }}
                        className="rounded-lg bg-[#0c1322] border border-slate-700 px-2 py-1 text-[10px] text-slate-200"
                      >
                        <option value="active">active</option>
                        <option value="inactive">inactive</option>
                      </select>
                      <button aria-label="Edit team member"
                        type="button"
                        onClick={() => setEditingStaff({ id: h.id, fullName: h.fullName, jobTitle: h.jobTitle, email: h.email, departmentId: h.departmentId || '' })}
                        className="text-slate-400 hover:text-sky-400 cursor-pointer"
                        title="Edit team member"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button aria-label="Delete"
                        type="button"
                        onClick={async () => {
                          await apiCall(`/api/resources/human-staff/${h.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                          notify('Staff member removed.', 'info');
                          await onRefresh();
                        }}
                        className="text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </Panel>
          <Panel className="p-4">
            <h3 className="font-display text-sm font-bold text-white">AI Workforce Administration Separation</h3>
            <p className="text-xs text-slate-400 mt-1">
              {data.agents.length} AI employees are governed separately under Module <strong>03 · AI Workforce</strong> with instruction sets, model assignments, memory notes, and autonomy thresholds.
            </p>
          </Panel>
        </div>
      </div>
      {editingStaff && (
        <ModalShell title="Edit Human Team Member" onClose={() => setEditingStaff(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall(`/api/resources/human-staff/${editingStaff.id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                  workspaceId: data.activeWorkspaceId,
                  fullName: editingStaff.fullName,
                  jobTitle: editingStaff.jobTitle,
                  email: editingStaff.email,
                  departmentId: editingStaff.departmentId || null,
                }),
              });
              setEditingStaff(null);
              notify('Staff member updated.', 'success');
              await onRefresh();
            }}
            className="space-y-3"
          >
            <input required value={editingStaff.fullName} onChange={(e) => setEditingStaff({ ...editingStaff, fullName: e.target.value })} className={inputCls} />
            <input required value={editingStaff.jobTitle} onChange={(e) => setEditingStaff({ ...editingStaff, jobTitle: e.target.value })} className={inputCls} />
            <input required type="email" value={editingStaff.email} onChange={(e) => setEditingStaff({ ...editingStaff, email: e.target.value })} className={inputCls} />
            <select value={editingStaff.departmentId} onChange={(e) => setEditingStaff({ ...editingStaff, departmentId: e.target.value })} className={inputCls}>
              <option value="">No Department</option>
              {data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingStaff(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save Member</button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
