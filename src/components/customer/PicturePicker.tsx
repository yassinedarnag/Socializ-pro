import React, { useRef, useState } from 'react';
import { ImagePlus, Upload, X } from 'lucide-react';
import { pictureUrl } from '../../utils/pictures.ts';
import { mutedCls, secondaryBtnCls } from './growthUi.ts';
import { uploadFile, useLibrary, type ApiCall, type Picture } from './pictureFiles.ts';

interface PicturePickerProps {
  workspaceId: string;
  label: string;
  value: string | null;
  apiCall: ApiCall;
  onChange: (picture: Picture | null) => void;
  /** Writers choose from the library, designers also add to it. */
  mayUpload?: boolean;
}

/** The library to pick from. `stayOpen`: several can be picked, one after the other. */
export function PictureChoices({ workspaceId, apiCall, onPick, stayOpen = false, mayUpload = true }: { workspaceId: string; apiCall: ApiCall; onPick: (picture: Picture) => void; stayOpen?: boolean; mayUpload?: boolean }) {
  const { data, error, load } = useLibrary(workspaceId, apiCall);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const input = useRef<HTMLInputElement | null>(null);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setProblem('');
    try {
      onPick((await uploadFile(file, workspaceId, apiCall)).picture);
      if (stayOpen) {
        await load();
        setBusy(false);
      }
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'Could not save this picture.');
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3">
      {mayUpload && <button type="button" disabled={busy} onClick={() => input.current?.click()} className={secondaryBtnCls}>
        <Upload className="h-3.5 w-3.5" /> {busy ? 'Saving…' : 'Upload a new one'}
      </button>}
      <input ref={input} type="file" accept="image/*" aria-label="Upload a picture" className="hidden" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
      {problem && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{problem}</p>}
      {error ? (
        <p role="alert" className="text-sm">{error} <button type="button" onClick={() => void load()} className="underline cursor-pointer">Try again</button></p>
      ) : !data ? (
        <p role="status" className={mutedCls}>Loading your pictures…</p>
      ) : data.pictures.length === 0 ? (
        <p className={mutedCls}>Your library is empty.</p>
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 max-h-64 overflow-y-auto">
          {data.pictures.map((p) => (
            <button key={p.id} type="button" disabled={busy} title={p.name} aria-label={`Use ${p.name}`} onClick={() => onPick(p)} className="aspect-square overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-300 hover:border-orange-500 cursor-pointer">
              <img src={pictureUrl(p.id, true)} alt="" loading="lazy" className="h-full w-full object-contain" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Shows the chosen picture, and lets people choose another from the library or upload one. */
export function PicturePicker({ workspaceId, label, value, apiCall, onChange, mayUpload }: PicturePickerProps) {
  const [open, setOpen] = useState(false);
  return (
    <div role="group" aria-label={label} className="space-y-2">
      <p className={mutedCls}>{label}</p>
      <div className="flex flex-wrap items-center gap-3">
        {value && <img src={pictureUrl(value, true)} alt="Chosen picture" className="h-20 w-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-300 object-contain" />}
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={secondaryBtnCls}>
          <ImagePlus className="h-3.5 w-3.5" /> {open ? 'Close' : value ? 'Change' : 'Choose a picture'}
        </button>
        {value && (
          <button type="button" onClick={() => onChange(null)} className={secondaryBtnCls}>
            <X className="h-3.5 w-3.5" /> No picture
          </button>
        )}
      </div>
      {open && <PictureChoices mayUpload={mayUpload} workspaceId={workspaceId} apiCall={apiCall} onPick={(p) => { onChange(p); setOpen(false); }} />}
    </div>
  );
}
