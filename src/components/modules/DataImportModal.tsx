import React, { useMemo, useState } from 'react';
import { Upload, Download, CheckCircle2, AlertTriangle, FileJson, FileSpreadsheet } from 'lucide-react';
import {
  IMPORT_ENTITY_SPECS,
  normalizeImportRows,
  parseCsv,
  validateWorkspaceBackupPayload,
  type ImportEntityType,
} from '../../utils/importExport.ts';
import type { BosBootstrapPayload } from '../../types/bos.ts';
import { ModalShell, btnPrimaryCls, btnSecondaryCls, inputCls } from './shared.tsx';

export function DataImportPanel({
  data,
  initialEntity = 'clients',
  apiCall,
  onRefresh,
  notify,
  onDone,
}: {
  data: BosBootstrapPayload;
  initialEntity?: ImportEntityType;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  onRefresh: () => Promise<void>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onDone?: () => void;
}) {
  const [mode, setMode] = useState<'csv' | 'backup'>('csv');
  const [entityType, setEntityType] = useState<ImportEntityType>(initialEntity);
  const [rawText, setRawText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [backupText, setBackupText] = useState('');

  const spec = IMPORT_ENTITY_SPECS.find((s) => s.type === entityType) ?? IMPORT_ENTITY_SPECS[0];
  const validCodes = useMemo(() => new Set(data.accounts.map((a) => a.code)), [data.accounts]);

  const parsedPreview = useMemo(() => {
    const trimmed = rawText.trim();
    if (!trimmed) return null;
    try {
      let rows: Record<string, unknown>[] = [];
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        const parsed = JSON.parse(trimmed);
        rows = Array.isArray(parsed) ? parsed : [parsed];
      } else {
        rows = parseCsv(trimmed).rows;
      }
      return { total: rows.length, ...normalizeImportRows(entityType, rows, validCodes) };
    } catch (err) {
      return {
        total: 0,
        validRows: [],
        errors: [{ row: 0, message: err instanceof Error ? err.message : 'Unable to parse input.' }],
      };
    }
  }, [rawText, entityType, validCodes]);

  const backupPreview = useMemo(() => {
    const trimmed = backupText.trim();
    if (!trimmed) return null;
    try {
      const json = JSON.parse(trimmed);
      return validateWorkspaceBackupPayload(json);
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : 'Invalid JSON.' };
    }
  }, [backupText]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>, target: 'csv' | 'backup') => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      if (target === 'csv') setRawText(content);
      else setBackupText(content);
    };
    reader.readAsText(file);
  };

  const downloadTemplate = () => {
    const blob = new Blob([spec.sampleCsv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `multiverse-template-${spec.type}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportSubmit = async () => {
    if (!parsedPreview || parsedPreview.validRows.length === 0) return;
    setSubmitting(true);
    setResultMsg(null);
    try {
      const res = await apiCall(`/api/import/${entityType}`, {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: data.activeWorkspaceId,
          rows: parsedPreview.validRows,
        }),
      });
      const msg = `Imported ${res.importedCount} ${spec.label} record(s) into PostgreSQL (${res.skippedCount} skipped).`;
      setResultMsg(msg);
      notify(msg, 'success');
      setRawText('');
      await onRefresh();
      onDone?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Import failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestoreBackup = async () => {
    if (!backupPreview || !backupPreview.ok) return;
    setSubmitting(true);
    setResultMsg(null);
    try {
      const json = JSON.parse(backupText.trim());
      const res = await apiCall('/api/import/workspace-backup', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: data.activeWorkspaceId,
          backup: json,
        }),
      });
      const counts = (rows: Record<string, number>) => Object.entries(rows ?? {}).map(([k, v]) => `${k}: ${v}`).join(', ');
      const left = counts(res.skipped);
      const msg = `Brought back from the backup: ${counts(res.restored) || 'nothing'}.${left ? ` Not brought back: ${left}.` : ''}`;
      setResultMsg(msg);
      notify(msg, 'success');
      setBackupText('');
      await onRefresh();
      onDone?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Backup restore failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => { setMode('csv'); setResultMsg(null); }}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold cursor-pointer ${
            mode === 'csv' ? 'bg-orange-500 text-white' : 'bg-[#070b15] border border-slate-700 text-slate-300'
          }`}
        >
          <FileSpreadsheet className="h-3.5 w-3.5" /> CSV / JSON Bulk Import
        </button>
        <button
          type="button"
          onClick={() => { setMode('backup'); setResultMsg(null); }}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold cursor-pointer ${
            mode === 'backup' ? 'bg-orange-500 text-white' : 'bg-[#070b15] border border-slate-700 text-slate-300'
          }`}
        >
          <FileJson className="h-3.5 w-3.5" /> Restore Workspace Backup JSON
        </button>
      </div>

      {resultMsg && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{resultMsg}</span>
        </div>
      )}

      {mode === 'csv' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <select
              value={entityType}
              onChange={(e) => { setEntityType(e.target.value as ImportEntityType); setResultMsg(null); }}
              className={`${inputCls} max-w-xs`}
            >
              {IMPORT_ENTITY_SPECS.map((s) => (
                <option key={s.type} value={s.type}>{s.label}</option>
              ))}
            </select>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={downloadTemplate} className={btnSecondaryCls}>
                <Download className="h-3.5 w-3.5" /> Template CSV
              </button>
              <button type="button" onClick={() => setRawText(spec.sampleCsv)} className={btnSecondaryCls}>
                Load Sample
              </button>
              <label className={`${btnSecondaryCls} cursor-pointer`}>
                <Upload className="h-3.5 w-3.5" /> Upload File
                <input
                  type="file"
                  accept=".csv,.json,text/csv,application/json"
                  className="hidden"
                  onChange={(e) => handleFileUpload(e, 'csv')}
                />
              </label>
            </div>
          </div>

          <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-[11px] text-slate-400">
            <strong className="text-slate-200">Required:</strong> {spec.requiredFields.join(', ')}
            {spec.optionalFields.length > 0 && (
              <>
                {' · '}
                <strong className="text-slate-200">Optional:</strong> {spec.optionalFields.join(', ')}
              </>
            )}
          </div>

          <textarea
            rows={6}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Paste CSV rows (with header line) or a JSON array of objects here…"
            className={`${inputCls} font-mono text-[11px]`}
          />

          {parsedPreview && (
            <div className="rounded-xl border border-slate-800 bg-[#070b15] p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-white">
                  Preview: <span className="text-emerald-400">{parsedPreview.validRows.length} valid</span>
                  {parsedPreview.errors.length > 0 && (
                    <span className="text-rose-400 ml-2">{parsedPreview.errors.length} error(s)</span>
                  )}
                </div>
              </div>
              {parsedPreview.errors.length > 0 && (
                <div className="space-y-1 text-[11px] text-rose-300 max-h-24 overflow-y-auto">
                  {parsedPreview.errors.slice(0, 8).map((err, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      <span>Row {err.row}: {err.message}</span>
                    </div>
                  ))}
                </div>
              )}
              {parsedPreview.validRows.length > 0 && (
                <div className="overflow-x-auto max-h-40">
                  <table className="w-full text-[10px]">
                    <thead className="border-b border-slate-800 text-slate-400 text-left">
                      <tr>
                        {Object.keys(parsedPreview.validRows[0]).slice(0, 6).map((k) => (
                          <th key={k} className="p-1.5 font-mono">{k}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {parsedPreview.validRows.slice(0, 5).map((row, idx) => (
                        <tr key={idx}>
                          {Object.keys(parsedPreview.validRows[0]).slice(0, 6).map((k) => (
                            <td key={k} className="p-1.5 text-slate-300 truncate max-w-[160px]">{String(row[k] ?? '')}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              disabled={submitting || !parsedPreview || parsedPreview.validRows.length === 0}
              onClick={handleImportSubmit}
              className={btnPrimaryCls}
            >
              <Upload className="h-3.5 w-3.5" />
              {submitting ? 'Importing…' : `Import ${parsedPreview?.validRows.length ?? 0} Record(s)`}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-slate-400">
              Upload or paste a JSON backup generated by <strong>Export JSON Backup</strong>. Records merge safely into your active workspace with remapped IDs.
            </p>
            <label className={`${btnSecondaryCls} cursor-pointer`}>
              <Upload className="h-3.5 w-3.5" /> Choose Backup JSON
              <input
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => handleFileUpload(e, 'backup')}
              />
            </label>
          </div>

          <textarea
            rows={7}
            value={backupText}
            onChange={(e) => setBackupText(e.target.value)}
            placeholder='{"clients": [...], "tasks": [...], "agents": [...], ...}'
            className={`${inputCls} font-mono text-[11px]`}
          />

          {backupPreview && (
            <div className={`rounded-xl border p-3 ${backupPreview.ok ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-rose-500/30 bg-rose-500/10 text-rose-300'}`}>
              {backupPreview.ok ? (
                <div className="flex flex-wrap gap-2">
                  {Object.entries(backupPreview.sections).map(([k, arr]) => (
                    <span key={k} className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 font-mono text-[10px]">
                      {k}: {arr.length}
                    </span>
                  ))}
                </div>
              ) : (
                <span>{backupPreview.error}</span>
              )}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              disabled={submitting || !backupPreview || !backupPreview.ok}
              onClick={handleRestoreBackup}
              className={btnPrimaryCls}
            >
              <Upload className="h-3.5 w-3.5" />
              {submitting ? 'Restoring…' : 'Restore Into Active Workspace'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function DataImportModal({
  data,
  initialEntity = 'clients',
  apiCall,
  onRefresh,
  notify,
  onClose,
}: {
  data: BosBootstrapPayload;
  initialEntity?: ImportEntityType;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  onRefresh: () => Promise<void>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onClose: () => void;
}) {
  return (
    <ModalShell title="Data Import & Workspace Restore Center" onClose={onClose} maxWidth="max-w-3xl">
      <DataImportPanel
        data={data}
        initialEntity={initialEntity}
        apiCall={apiCall}
        onRefresh={onRefresh}
        notify={notify}
      />
    </ModalShell>
  );
}
