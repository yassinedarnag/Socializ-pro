import React from 'react';
import { X } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { useDialog } from '../useDialog.ts';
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
    s === 'won' ||
    s === 'verified'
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
            s === 'changes_requested' ||
            s === 'warning' ||
            s === 'partial'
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
  const box = useDialog(onClose);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`w-full ${maxWidth} max-h-[90dvh] overflow-y-auto rounded-2xl outline-none border border-slate-700 bg-white dark:bg-[#0c1322] shadow-2xl`}
      >
        <div className="sticky top-0 flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] z-10">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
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

/** A date some days from today, as YYYY-MM-DD. */
export function isoDay(daysFromToday: number): string {
  return new Date(Date.now() + daysFromToday * 86_400_000).toISOString().slice(0, 10);
}

/** The quarter of today, such as 2027-Q1. */
export function quarterName(date = new Date()): string {
  return `${date.getUTCFullYear()}-Q${Math.floor(date.getUTCMonth() / 3) + 1}`;
}

/** Shown next to a tool whose service is missing on the server. Names the setting that switches it on. */
export function NotSetUp({ ready, setting }: { ready: boolean | undefined; setting: string }) {
  if (ready) return null;
  return (
    <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-200">
      Not available yet. Set <code className="font-mono break-all">{setting}</code> on the server to switch it on.
    </p>
  );
}

/** Opens a stored picture, sound or video. Loaded on demand, because files can be large. */
export function StoredFile({ id, workspaceId, title, mimeType, bytes }: { id: string; workspaceId: string; title: string; mimeType: string; bytes: number }) {
  const [url, setUrl] = React.useState('');
  const [state, setState] = React.useState<'closed' | 'loading' | 'failed'>('closed');
  React.useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const open = async () => {
    setState('loading');
    try {
      const res = await authFetch(`/api/media-assets/${id}/file?workspaceId=${encodeURIComponent(workspaceId)}`);
      if (!res.ok) throw new Error();
      setUrl(URL.createObjectURL(await res.blob()));
      setState('closed');
    } catch {
      setState('failed');
    }
  };
  if (!url) {
    return (
      <button type="button" onClick={() => void open()} disabled={state === 'loading'} className="text-[11px] text-sky-500 hover:underline cursor-pointer">
        {state === 'loading' ? 'Opening…' : state === 'failed' ? 'Could not open the file. Try again' : `Open the file (${Math.max(1, Math.round(bytes / 1024)).toLocaleString('en-US')} KB)`}
      </button>
    );
  }
  return (
    <div className="space-y-1">
      {mimeType.startsWith('image/') && <img src={url} alt={title} className="rounded-lg max-h-40 object-contain" />}
      {mimeType.startsWith('audio/') && <audio controls src={url} className="w-full h-9" />}
      {mimeType.startsWith('video/') && <video controls src={url} className="w-full rounded-lg max-h-48" />}
      <a href={url} download={title} className="text-[11px] text-emerald-500 hover:underline">Save to my device</a>
    </div>
  );
}
