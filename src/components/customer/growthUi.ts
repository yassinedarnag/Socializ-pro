/** Styles and formatting shared by the growth modules. */
export const format = (value: number | null, unit: 'usd' | 'count') =>
  value === null
    ? '—'
    : unit === 'usd'
      ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: Number.isInteger(value) ? 0 : 2 }).format(value)
      : value.toLocaleString('en-US');

export const cardCls = 'panel p-5';
export const inputCls =
  'w-full field px-3 py-2 text-sm text-slate-900 dark:text-slate-100';
export const primaryBtnCls =
  'inline-flex items-center justify-center gap-1.5 btn-main disabled:opacity-50 px-3.5 py-2 text-[13px] font-semibold whitespace-nowrap cursor-pointer';
export const secondaryBtnCls =
  'inline-flex items-center justify-center gap-1.5 btn-quiet disabled:opacity-50 px-3 py-1.5 text-[13px] font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer';
export const mutedCls = 'text-xs text-slate-500 dark:text-slate-400';

/** The color of a number card: the area where the number comes from. */
export const METRIC_AREA: Record<string, string> = { revenue: 'sales', new_customers: 'results', new_leads: 'customers', posts_published: 'content', ad_spend: 'home', pipeline: 'settings', open_pipeline: 'settings' };
