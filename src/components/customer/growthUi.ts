/** Styles and formatting shared by the growth modules. */
export const format = (value: number | null, unit: 'usd' | 'count') =>
  value === null
    ? '—'
    : unit === 'usd'
      ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: Number.isInteger(value) ? 0 : 2 }).format(value)
      : value.toLocaleString('en-US');

export const cardCls = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-5';
export const inputCls =
  'w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-orange-500';
export const primaryBtnCls =
  'inline-flex items-center justify-center gap-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer';
export const secondaryBtnCls =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer';
export const mutedCls = 'text-xs text-slate-500 dark:text-slate-400';
