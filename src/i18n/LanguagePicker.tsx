import React from 'react';
import { Languages } from 'lucide-react';
import { chooseLanguage, language, LANGUAGES, t, type Language } from './index.ts';

/** The page loads again in the chosen language, so a text that is not saved is asked about first. */
export function LanguagePicker({ unsaved = false, className = '' }: { unsaved?: boolean; className?: string }) {
  return (
    <label className={`inline-flex items-center gap-1.5 text-xs ${className}`}>
      <Languages className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="sr-only">Language / Langue / اللغة</span>
      <select
        value={language()}
        onChange={(e) => {
          if (!unsaved || window.confirm(t('Leave without saving?'))) chooseLanguage(e.target.value as Language);
        }}
        className="min-h-9 cursor-pointer rounded-lg bg-transparent px-1 font-medium"
      >
        {LANGUAGES.map((l) => <option key={l.id} value={l.id} lang={l.id} className="bg-white text-slate-900">{l.label}</option>)}
      </select>
    </label>
  );
}
