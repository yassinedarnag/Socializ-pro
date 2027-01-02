import React from 'react';
import { Plus, X } from 'lucide-react';
import { VOICE_LIMITS, type Persona, type VoiceProfile } from '../../utils/brandVoice.ts';
import { inputCls, mutedCls, secondaryBtnCls } from './growthUi.ts';

/** The voice while someone types: one text per field, so a comma or an empty line is not taken away at once. */
export type VoiceDraft = Record<keyof typeof VOICE_LIMITS, string> & { emojis: VoiceProfile['emojis']; personas: Persona[] };
type Key = keyof typeof VOICE_LIMITS;

const SEPARATOR: Record<Key, string> = { words: ', ', avoid: ', ', dos: '\n', donts: '\n', samples: '\n---\n' };
export const toDraft = (voice: VoiceProfile, personas: Persona[]): VoiceDraft => ({
  words: voice.words.join(SEPARATOR.words),
  avoid: voice.avoid.join(SEPARATOR.avoid),
  dos: voice.dos.join(SEPARATOR.dos),
  donts: voice.donts.join(SEPARATOR.donts),
  samples: voice.samples.join(SEPARATOR.samples),
  emojis: voice.emojis,
  personas,
});
export function fromDraft(d: VoiceDraft): { voiceProfile: VoiceProfile; personas: Persona[] } {
  const part = (key: Key, by: RegExp) => d[key].split(by).map((x) => x.trim()).filter(Boolean);
  return {
    voiceProfile: { words: part('words', /[,،\n]/), avoid: part('avoid', /[,،\n]/), dos: part('dos', /\n/), donts: part('donts', /\n/), samples: part('samples', /\n-{3,}\n/), emojis: d.emojis },
    personas: d.personas.filter((p) => p.name.trim()),
  };
}

/** How AI writes for this brand, and for whom. Used in the Brand Kit and for a new client. */
export function VoiceForm({ draft, onChange }: { draft: VoiceDraft; onChange: (draft: VoiceDraft) => void }) {
  const label = 'block text-sm font-semibold';
  const field = `${inputCls} mt-1.5 font-normal`;
  const area = (key: Key, rows: number, title: string) => (
    <label className={label}>
      {title}
      <textarea rows={rows} dir="auto" value={draft[key]} onChange={(e) => onChange({ ...draft, [key]: e.target.value })} className={field} />
    </label>
  );
  const person = (i: number, patch: Partial<Persona>) => onChange({ ...draft, personas: draft.personas.map((p, n) => (n === i ? { ...p, ...patch } : p)) });
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {area('words', 2, 'Words to use, with commas')}
        {area('avoid', 2, 'Words to avoid, with commas')}
        {area('dos', 3, 'Always (one rule on each line)')}
        {area('donts', 3, 'Never (one rule on each line)')}
      </div>
      {area('samples', 4, 'Texts that sound right, up to three. Put --- on a line between them.')}
      <label className={label}>
        Emojis
        <select value={draft.emojis} onChange={(e) => onChange({ ...draft, emojis: e.target.value as VoiceDraft['emojis'] })} className={`${field} block sm:!w-56`}>
          <option value="none">None</option>
          <option value="few">A few</option>
          <option value="many">Many</option>
        </select>
      </label>
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">Typical customers</legend>
        <p className={mutedCls}>AI writes for these people.</p>
        {draft.personas.map((p, i) => (
          <div key={i} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-300 p-3 sm:grid-cols-2 dark:border-slate-700">
            <input aria-label="Who" dir="auto" maxLength={60} value={p.name} onChange={(e) => person(i, { name: e.target.value })} placeholder="Who, for example: Busy parents" className={inputCls} />
            <input aria-label="About them" dir="auto" maxLength={240} value={p.about} onChange={(e) => person(i, { about: e.target.value })} placeholder="About them" className={inputCls} />
            <input aria-label="What they want" dir="auto" maxLength={200} value={p.wants} onChange={(e) => person(i, { wants: e.target.value })} placeholder="What they want" className={inputCls} />
            <div className="flex gap-2">
              <input aria-label="What worries them" dir="auto" maxLength={200} value={p.worries} onChange={(e) => person(i, { worries: e.target.value })} placeholder="What worries them" className={inputCls} />
              <button type="button" aria-label="Remove this customer" onClick={() => onChange({ ...draft, personas: draft.personas.filter((_, n) => n !== i) })} className={secondaryBtnCls}><X className="h-4 w-4" /></button>
            </div>
          </div>
        ))}
        {draft.personas.length < 4 && <button type="button" onClick={() => onChange({ ...draft, personas: [...draft.personas, { name: '', about: '', wants: '', worries: '' }] })} className={secondaryBtnCls}><Plus className="h-4 w-4" /> Add a typical customer</button>}
      </fieldset>
    </div>
  );
}
