import React, { useState } from 'react';
import { AlertTriangle, CircleCheck, Lightbulb, OctagonAlert, ShieldCheck } from 'lucide-react';
import { draftKey, type PostQuality } from '../../utils/postQuality.ts';
import { cardCls, mutedCls, secondaryBtnCls } from './growthUi.ts';

interface Checked {
  platform: string;
  caption: string;
  hashtags: string;
  quality: PostQuality | null;
}
/** A check belongs to one text. After a change it says nothing any more. */
const current = (p: Checked) => (p.quality && p.quality.key === draftKey(p) ? p.quality : null);

const LOOK = {
  ready: { icon: CircleCheck, cls: 'text-emerald-700 dark:text-emerald-300', label: 'Ready to review' },
  improve: { icon: AlertTriangle, cls: 'text-amber-700 dark:text-amber-300', label: 'Could be better' },
  stop: { icon: OctagonAlert, cls: 'text-rose-700 dark:text-rose-300', label: 'Needs a change' },
  unrated: { icon: ShieldCheck, cls: 'text-slate-600 dark:text-slate-300', label: 'Rules checked, no score' },
} as const;

export function QualityChip({ post }: { post: Checked }) {
  const q = current(post);
  if (!q) return null;
  const { icon: Icon, cls, label } = LOOK[q.verdict];
  return (
    <span className={`mt-1 flex items-center gap-1 text-xs font-semibold whitespace-nowrap ${cls}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" /> <span>{label}</span>{q.score !== null && <span className="tabular-nums">{q.score}/100</span>}
    </span>
  );
}

const PARTS = [
  { id: 'hook', label: 'First line' },
  { id: 'tone', label: 'Sounds like you' },
  { id: 'clarity', label: 'Easy to understand' },
] as const;

/** Why the score is what it is. */
export function QualityDetails({ post }: { post: Checked }) {
  const q = current(post);
  if (!q) return null;
  return (
    <div className="space-y-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <QualityChip post={post} />
        {q.improved && <span className={mutedCls}>AI wrote it again after the first check</span>}
      </div>
      {q.parts && (
        <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {PARTS.map((p) => (
            <div key={p.id}>
              <dt className={mutedCls}>{p.label}</dt>
              <dd className="flex items-center gap-2 font-semibold tabular-nums">
                <span aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"><span className="block h-full rounded-full bg-orange-600 dark:bg-orange-400" style={{ width: `${q.parts![p.id] * 10}%` }} /></span>
                <span dir="ltr">{q.parts![p.id]}/10</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {(q.issues.length > 0 || q.advice.length > 0) && (
        <ul className="space-y-1.5">
          {q.issues.map((i) => <li key={i.text} className={`flex gap-2 ${i.level === 'stop' ? 'font-semibold text-rose-700 dark:text-rose-300' : ''}`}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {i.text}</li>)}
          {q.advice.map((a) => <li key={a} dir="auto" className="flex gap-2"><Lightbulb className="mt-0.5 h-4 w-4 shrink-0" /> {a}</li>)}
        </ul>
      )}
    </div>
  );
}

interface PostCheckProps {
  workspaceId: string;
  post: Checked & { id: string; status: string };
  mayCheck: boolean;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onChecked: () => Promise<void>;
}
export function PostCheck({ workspaceId, post, mayCheck, apiCall, notify, onChecked }: PostCheckProps) {
  const [busy, setBusy] = useState(false);
  const q = current(post);
  const open = ['draft', 'pending_review', 'scheduled', 'failed'].includes(post.status);
  if (!q && !(mayCheck && open)) return null;
  const check = async () => {
    setBusy(true);
    try {
      await apiCall(`/api/customer/autopilot/check/${post.id}`, { method: 'POST', body: JSON.stringify({ workspaceId }) });
      await onChecked();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label="Check by AI" className={`${cardCls} space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Check by AI</h3>
          <p className={mutedCls}>{q ? 'The score is the opinion of AI, not a forecast of results.' : 'Compares the saved text with your voice, your rules and your facts. Uses 2 AI credits.'}</p>
        </div>
        {mayCheck && open && <button type="button" disabled={busy} onClick={() => void check()} className={secondaryBtnCls}><ShieldCheck className="h-3.5 w-3.5" /> {busy ? 'Checking…' : q ? 'Check again' : 'Check this text'}</button>}
      </div>
      <QualityDetails post={post} />
    </section>
  );
}
