import React from 'react';
import { X } from 'lucide-react';
import type { BosBootstrapPayload, NavModuleId } from '../../types/bos.ts';
import type { ImportEntityType } from '../../utils/importExport.ts';

export interface ModuleProps {
  data: BosBootstrapPayload;
  onRefresh: () => Promise<void>;
  onNavigate: (mod: NavModuleId) => void;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onOpenApproval?: (approvalId: string) => void;
  onOpenImport?: (entityType?: ImportEntityType) => void;
  onOpenKnowledgeRag?: () => void;
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          {title}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0c1322] kpi-chamfer shadow-sm ${className}`}
    >
      {children}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const s = (status || '').toLowerCase();
  const cls =
    s === 'active' ||
    s === 'completed' ||
    s === 'approved' ||
    s === 'paid' ||
    s === 'succeeded' ||
    s === 'configured' ||
    s === 'resolved' ||
    s === 'won'
      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30'
      : s === 'executing' ||
          s === 'in_progress' ||
          s === 'assigned' ||
          s === 'sent' ||
          s === 'ai_review' ||
          s === 'scheduled'
        ? 'bg-sky-500/15 text-sky-600 dark:text-sky-300 border-sky-500/30'
        : s === 'awaiting_approval' ||
            s === 'pending_approval' ||
            s === 'pending' ||
            s === 'onboarding' ||
            s === 'negotiation' ||
            s === 'changes_requested'
          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30'
          : s === 'error' ||
              s === 'failed' ||
              s === 'rejected' ||
              s === 'overdue' ||
              s === 'cancelled'
            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30'
            : 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30';

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wider border whitespace-nowrap ${cls}`}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
}

export function HonestNotice({
  title,
  message,
  tone = 'amber',
}: {
  title: string;
  message: string;
  tone?: 'amber' | 'sky';
}) {
  const cls =
    tone === 'amber'
      ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-200'
      : 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-200';
  return (
    <div className={`rounded-xl border px-3.5 py-2.5 text-xs mb-4 ${cls}`}>
      <span className="font-semibold">{title}: </span>
      <span className="opacity-90">{message}</span>
    </div>
  );
}

export function ModalShell({
  title,
  onClose,
  children,
  maxWidth = 'max-w-xl',
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div
        className={`w-full ${maxWidth} max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-700 bg-white dark:bg-[#0c1322] shadow-2xl`}
      >
        <div className="sticky top-0 flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] z-10">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export const inputCls =
  'w-full rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#070b15] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-orange-500';
export const btnPrimaryCls =
  'inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 disabled:opacity-50 text-white text-xs font-semibold px-3.5 py-2 shadow-md shadow-orange-500/20 cursor-pointer transition-all';
export const btnSecondaryCls =
  'inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-[#111a2e] hover:border-orange-500/50 text-slate-800 dark:text-slate-200 text-xs font-medium px-3 py-2 cursor-pointer transition-colors';
