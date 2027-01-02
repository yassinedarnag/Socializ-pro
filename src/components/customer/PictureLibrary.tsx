import React, { useRef, useState } from 'react';
import { Download, PencilRuler, RefreshCw, Scissors, Trash2, Upload, Wand2 } from 'lucide-react';
import { pictureUrl } from '../../utils/pictures.ts';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import type { AiStart } from './AiMediaMaker.tsx';
import { uploadFile, type ApiCall, type Library, type Picture } from './pictureFiles.ts';

interface PictureLibraryProps {
  workspaceId: string;
  data: Library | null;
  error: string;
  mayWork: boolean;
  apiCall: ApiCall;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  reload: () => Promise<void>;
  onOpenDesign: (picture: Picture) => void;
  onOpenAi: (start: AiStart) => void;
}

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function Details({ picture, workspaceId, mayWork, apiCall, notify, reload, onOpenDesign, onOpenAi, onClose }: Omit<PictureLibraryProps, 'data' | 'error'> & { picture: Picture; onClose: () => void }) {
  const [name, setName] = useState(picture.name);
  const [alt, setAlt] = useState(picture.alt);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await apiCall(`/api/customer/pictures/${picture.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId, name, alt }) });
      notify('Saved.', 'success');
      await reload();
    });
  };
  const remove = () => {
    if (!window.confirm(`Delete "${picture.name}" for good?`)) return;
    void run(async () => {
      await apiCall(`/api/customer/pictures/${picture.id}`, { method: 'DELETE', body: JSON.stringify({ workspaceId }) });
      notify('Picture deleted.', 'success');
      onClose();
      await reload();
    });
  };
  return (
    <section aria-label={picture.name} className={`${cardCls} grid grid-cols-1 md:grid-cols-2 gap-5`}>
      <img src={pictureUrl(picture.id)} alt={picture.alt} className="w-full max-h-96 rounded-lg bg-slate-300 object-contain" />
      <form onSubmit={save} className="space-y-3">
        <fieldset disabled={!mayWork} className="space-y-3">
          <label className={`block ${mutedCls}`}>Name<input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className={`${inputCls} mt-1`} /></label>
          <label className={`block ${mutedCls}`}>What does it show?<textarea rows={2} maxLength={200} value={alt} placeholder="Read aloud to people who cannot see it" onChange={(e) => setAlt(e.target.value)} className={`${inputCls} mt-1`} /></label>
        </fieldset>
        <p className={mutedCls}>{picture.width} × {picture.height} pixels, {mb(picture.bytes)}{picture.aiModel !== null && ' · made with AI'}</p>
        <p className="text-sm">{picture.usedIn.length > 0 ? `Used in: ${picture.usedIn.join(', ')}` : 'Not used right now.'}</p>
        <div className="flex flex-wrap gap-2">
          {mayWork && <button type="submit" disabled={busy || (name === picture.name && alt === picture.alt)} className={primaryBtnCls}>Save</button>}
          {mayWork && picture.design && <button type="button" onClick={() => onOpenDesign(picture)} className={secondaryBtnCls}><PencilRuler className="h-3.5 w-3.5" /> Change this graphic</button>}
          {mayWork && <button type="button" onClick={() => onOpenAi({ kind: 'edit', pictureId: picture.id })} className={secondaryBtnCls}><Wand2 className="h-3.5 w-3.5" /> Change with AI</button>}
          {mayWork && <button type="button" onClick={() => onOpenAi({ kind: 'cutout', pictureId: picture.id, pictureName: picture.name })} className={secondaryBtnCls}><Scissors className="h-3.5 w-3.5" /> Remove background</button>}
          <a href={pictureUrl(picture.id)} download={`${picture.name}.${picture.type === 'image/png' ? 'png' : 'jpg'}`} className={secondaryBtnCls}><Download className="h-3.5 w-3.5" /> Download</a>
          {mayWork && <button type="button" disabled={busy || picture.usedIn.length > 0} title={picture.usedIn.length > 0 ? 'Choose another picture where it is used first' : ''} onClick={remove} className={secondaryBtnCls}><Trash2 className="h-3.5 w-3.5" /> Delete</button>}
          <button type="button" onClick={onClose} className={secondaryBtnCls}>Close</button>
        </div>
      </form>
    </section>
  );
}

export function PictureLibrary(props: PictureLibraryProps) {
  const { workspaceId, data, error, mayWork, apiCall, notify, reload } = props;
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState('');
  const [progress, setProgress] = useState('');
  const input = useRef<HTMLInputElement | null>(null);

  const upload = async (files: File[]) => {
    let saved = 0;
    let known = 0;
    const problems: string[] = [];
    for (const [i, file] of files.entries()) {
      setProgress(`Saving ${i + 1} of ${files.length}…`);
      try {
        if ((await uploadFile(file, workspaceId, apiCall)).isNew) saved += 1;
        else known += 1;
      } catch (err) {
        problems.push(err instanceof Error ? err.message : `"${file.name}" was not saved.`);
      }
    }
    setProgress('');
    const parts = [saved > 0 && `${saved} saved.`, known > 0 && `${known} already in your library.`, ...new Set(problems)].filter(Boolean);
    if (parts.length > 0) notify(parts.join(' '), problems.length > 0 ? 'error' : 'success');
    await reload();
  };

  if (!data) {
    return error ? (
      <div role="alert" className={`${cardCls} text-center space-y-3`}>
        <p className="text-sm">{error}</p>
        <button type="button" onClick={() => void reload()} className={secondaryBtnCls}><RefreshCw className="h-3.5 w-3.5" /> Try again</button>
      </div>
    ) : (
      <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>Loading your pictures…</div>
    );
  }
  const { pictures, storage, results } = data;
  const shown = pictures.filter((p) => `${p.name} ${p.alt}`.toLowerCase().includes(search.trim().toLowerCase()));
  const open = pictures.find((p) => p.id === openId);
  const total = results.withPicture.posts + results.without.posts;
  return (
    <div className="space-y-5">
      {mayWork && (
        <div className={`${cardCls} space-y-2`} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (!progress) void upload([...e.dataTransfer.files]); }}>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={progress !== ''} onClick={() => input.current?.click()} className={primaryBtnCls}><Upload className="h-3.5 w-3.5" /> {progress || 'Upload pictures'}</button>
            <span className={mutedCls}>or drop them here</span>
          </div>
          <input ref={input} type="file" multiple accept="image/*" aria-label="Upload pictures" className="hidden" onChange={(e) => { void upload([...(e.target.files ?? [])]); e.target.value = ''; }} />
          <p className={mutedCls}>Large pictures are made smaller, and hidden details such as the place of a photo are removed. Anyone who has the address of a picture can open it, so do not keep private photos here.</p>
        </div>
      )}
      {open && <Details key={open.id} {...props} picture={open} onClose={() => setOpenId('')} />}
      {pictures.length === 0 ? (
        <div className={`${cardCls} text-center text-sm text-slate-500`}>No pictures yet.{mayWork && ' Start with your logo and a few real photos of your work.'}</div>
      ) : (
        <section aria-label="Your pictures" className={`${cardCls} space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input aria-label="Search pictures" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputCls} !w-56`} />
            <span className={mutedCls}>{storage.count} of {storage.maxCount} pictures, {mb(storage.bytes)} of {mb(storage.maxBytes)}</span>
          </div>
          {shown.length === 0 && <p className="text-sm text-slate-500">Nothing found.</p>}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            {shown.map((p) => (
              <button key={p.id} type="button" onClick={() => { setOpenId(p.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className="min-w-0 text-left space-y-1 cursor-pointer group">
                <span className={`block aspect-square overflow-hidden rounded-lg border bg-slate-300 group-hover:border-orange-500 ${p.id === openId ? 'border-orange-500' : 'border-slate-200 dark:border-slate-700'}`}>
                  <img src={pictureUrl(p.id, true)} alt={p.alt} loading="lazy" className="h-full w-full object-contain" />
                </span>
                <span className="block truncate text-xs">{p.aiModel !== null && <span className="mr-1 rounded bg-orange-500/15 px-1 font-semibold text-orange-700 dark:text-orange-300">AI</span>}{p.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      <section aria-label="Results" className={`${cardCls} space-y-3`}>
        <h2 className="font-display text-base font-semibold">Posts with and without a picture</h2>
        {total === 0 ? (
          <p className="text-sm text-slate-500">No posts published in the last {results.days} days yet.</p>
        ) : (
          <>
            <table className="w-full text-sm text-left">
              <thead className={mutedCls}><tr><th className="py-1 font-medium">Last {results.days} days</th><th className="font-medium text-right">Posts</th><th className="font-medium text-right">Visits</th><th className="font-medium text-right">Requests</th></tr></thead>
              <tbody className="tabular-nums">
                {([['With a picture', results.withPicture], ['Without', results.without]] as const).map(([label, r]) => (
                  <tr key={label} className="border-t border-slate-200 dark:border-slate-800"><td className="py-2">{label}</td><td className="text-right">{r.posts}</td><td className="text-right">{r.visits}</td><td className="text-right">{r.requests}</td></tr>
                ))}
              </tbody>
            </table>
            <p className={mutedCls}>Actual results. Visits count only for posts with a tracked link to a landing page. This does not prove that the picture made the difference.</p>
          </>
        )}
      </section>
    </div>
  );
}
