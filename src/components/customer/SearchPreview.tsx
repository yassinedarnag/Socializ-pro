import React from 'react';
import { DESCRIPTION_RANGE, shorten, TITLE_RANGE } from '../../utils/seo.ts';
import { mutedCls } from './growthUi.ts';

const cut = (text: string, max: number) => (text.length > max ? `${shorten(text, max)} …` : text);

/** Roughly how a page looks in search results. */
export function SearchPreview({ title, description, slug }: { title: string; description: string; slug: string }) {
  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-0.5">
      <p className={`${mutedCls} break-all`}>{window.location.host}/p/{slug}</p>
      <p className="text-base leading-snug text-blue-700 dark:text-blue-400 break-words">{cut(title, TITLE_RANGE[1]) || 'No title'}</p>
      <p className="text-sm text-slate-600 dark:text-slate-400 break-words">{cut(description, DESCRIPTION_RANGE[1]) || 'No description'}</p>
    </div>
  );
}
