import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import type { Attribution, AttributionModel, AttributionRow } from '../../utils/attribution.ts';
import { shiftPeriod, type Finding, type Section } from '../../utils/businessIntelligence.ts';
import type { JourneyMap, TimelineEntry } from '../../utils/customerJourney.ts';
import { cardCls, format, inputCls, mutedCls, secondaryBtnCls } from './growthUi.ts';
import { SuggestionList } from './SuggestionList.tsx';

interface Journeys {
  period: { ym: string; isClosed: boolean };
  kind: 'actual' | 'historical';
  attribution: Omit<Attribution, 'posts'> & { posts: Array<AttributionRow & { label: string }> };
  pageVisits: { visits: number; requests: number };
  journey: JourneyMap;
  suggestions: Finding[];
}

interface JourneyWorkspaceProps {
  workspaceId: string;
  role: CustomerRole;
  leads: Array<{ id: string; name: string }>;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onOpenSection: (section: Section) => void;
}

const MODEL_LABELS: Record<AttributionModel, string> = {
  first: 'First contact gets the credit',
  last: 'Last contact before the sale',
  even: 'Shared equally between all contacts',
};

function Table({ title, note, empty, head, rows }: { title: string; note?: string; empty: string; head: string[]; rows: Array<{ key: string; cells: React.ReactNode[] }> }) {
  return (
    <section aria-label={title} className={`${cardCls} space-y-3`}>
      <h2 className="font-display text-base font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className={mutedCls}>{empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className={mutedCls}>
              <tr>
                {head.map((h, i) => (
                  <th key={h} className={`py-1.5 pr-3 font-medium ${i > 0 ? 'text-right whitespace-nowrap' : ''}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {rows.map((r) => (
                <tr key={r.key}>
                  {r.cells.map((c, i) => (
                    <td key={head[i]} className={`py-2 pr-3 ${i > 0 ? 'text-right font-mono tabular-nums' : ''}`}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {note && <p className={mutedCls}>{note}</p>}
    </section>
  );
}

export function JourneyWorkspace({ workspaceId, role, leads, liveRefreshTick, apiCall, notify, onOpenSection }: JourneyWorkspaceProps) {
  const thisMonth = new Date().toISOString().slice(0, 7);
  const [ym, setYm] = useState(thisMonth);
  const [model, setModel] = useState<AttributionModel>('first');
  const [data, setData] = useState<Journeys | null>(null);
  const [error, setError] = useState('');
  const [leadId, setLeadId] = useState('');
  const [timeline, setTimeline] = useState<TimelineEntry[] | null>(null);
  const [timelineError, setTimelineError] = useState('');
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setError('');
    try {
      const res = await apiCall(`/api/customer/journeys?workspaceId=${encodeURIComponent(workspaceId)}&period=${ym}&model=${model}`);
      if (request === latest.current) setData(res);
    } catch (err) {
      if (request !== latest.current) return;
      setData(null);
      setError(err instanceof Error ? err.message : 'Could not load this page.');
    }
  }, [apiCall, model, workspaceId, ym]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);

  useEffect(() => {
    if (!leadId) return;
    let active = true;
    setTimelineError('');
    apiCall(`/api/customer/leads/${leadId}/journey?workspaceId=${encodeURIComponent(workspaceId)}`)
      .then((res) => active && setTimeline(res.timeline))
      .catch((err) => active && setTimelineError(err instanceof Error ? err.message : 'Could not load this customer.'));
    return () => {
      active = false;
    };
  }, [apiCall, leadId, liveRefreshTick, workspaceId]);

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">Sources &amp; Journeys</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Where your customers come from, and what happens until they buy.</p>
      </div>
      <select aria-label="Month" value={ym} onChange={(e) => setYm(e.target.value)} className={`${inputCls} !w-auto`}>
        {Array.from({ length: 12 }, (_, i) => shiftPeriod(thisMonth, -i)).map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
    </div>
  );
  if (!data) {
    return (
      <div className="space-y-5">
        {header}
        {error ? (
          <div role="alert" className={`${cardCls} text-center space-y-3`}>
            <p className="text-sm">{error}</p>
            <button type="button" onClick={() => void load()} className={secondaryBtnCls}>
              <RefreshCw className="h-3.5 w-3.5" /> Try again
            </button>
          </div>
        ) : (
          <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>
            Loading your sources…
          </div>
        )}
      </div>
    );
  }

  const { attribution: a, journey, pageVisits } = data;
  const total = journey.steps[0].count;
  const results = (r: AttributionRow) => [String(r.visits), String(r.leads), format(r.revenueUsd, 'usd')];
  return (
    <div className="space-y-5">
      {header}
      <SuggestionList workspaceId={workspaceId} suggestions={data.suggestions} canDecide={roleCan(role, 'results')} apiCall={apiCall} notify={notify} onChanged={load} onOpenSection={onOpenSection} />

      <section aria-label="Sales of the month" className={`${cardCls} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-semibold">{a.totals.records > 0 ? `${format(a.totals.revenueUsd, 'usd')} in recorded sales` : 'No sales recorded for this month'}</h2>
          <select aria-label="How sales are credited" value={model} onChange={(e) => setModel(e.target.value as AttributionModel)} className={`${inputCls} !w-auto`}>
            {(Object.keys(MODEL_LABELS) as AttributionModel[]).map((m) => (
              <option key={m} value={m}>
                {MODEL_LABELS[m]}
              </option>
            ))}
          </select>
        </div>
        {a.totals.records > 0 && <ul className="space-y-1 text-sm">
          <li>{format(a.totals.trackedUsd, 'usd')} from customers whose visit we recorded</li>
          <li>{format(a.totals.reportedUsd, 'usd')} from customers with only a source written on the lead</li>
          <li>{format(a.totals.unlinkedUsd, 'usd')} not connected to a lead. Choose the customer when you record a sale to see its source</li>
        </ul>}
        <p className={mutedCls}>
          {data.kind === 'actual' ? 'Actual results so far' : 'Results of a finished month'}, minus refunds. This shows what people did before they bought. It does not prove what made them buy.
        </p>
      </section>

      <Table
        title="Channels"
        empty="No visits, leads or sales in this month."
        head={['Channel', 'Visits', 'New leads', 'Sales']}
        rows={a.channels.map((r) => ({ key: r.key, cells: [r.key, ...results(r)] }))}
        note="Visits are counted on your landing pages only. Leads you typed in have no visit."
      />
      <Table
        title="Campaigns"
        empty="No campaign links were used, and no ad spend is logged for this month."
        head={['Campaign', 'Visits', 'New leads', 'Sales', 'Spend', 'Cost per lead', 'Sales per $1 spent']}
        rows={a.campaigns.map((r) => ({ key: r.key, cells: [r.key, ...results(r), format(r.spendUsd, 'usd'), format(r.costPerLeadUsd, 'usd'), r.returnOnSpend === null ? '—' : `$${r.returnOnSpend}`] }))}
        note="Spend is what you logged in Campaigns & ROI under the same campaign name. Sales can come later than the spend."
      />
      <Table
        title="Your posts"
        empty="No visits from your posts yet. When you edit a post in the calendar, add a landing page link to it."
        head={['Post', 'Visits', 'New leads', 'Sales']}
        rows={a.posts.map((r) => ({ key: r.key, cells: [r.label, ...results(r)] }))}
      />

      <section aria-label="Journey" className={`${cardCls} space-y-4`}>
        <h2 className="font-display text-base font-semibold">How far the leads of {data.period.ym} got</h2>
        <p className="text-sm">
          Landing pages: {pageVisits.visits} visits, {pageVisits.requests} requests.
        </p>
        {total === 0 ? (
          <p className={mutedCls}>No new leads in this month.</p>
        ) : (
          <>
            <ol className="space-y-3">
              {journey.steps.map((s) => (
                <li key={s.label} className="space-y-1">
                  <div className="flex justify-between gap-3 text-sm">
                    <span>{s.label}</span>
                    <span className="font-mono tabular-nums">
                      {s.count} ({s.pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div className="h-full bg-orange-500" style={{ width: `${s.pct}%` }} />
                  </div>
                  {s.medianDays !== null && <p className={mutedCls}>Half of them got here within {s.medianDays} days</p>}
                </li>
              ))}
            </ol>
            <p className={mutedCls}>
              {journey.open} still open, {journey.lost} lost. Open leads can still move on, also after the month ends. A lead that skipped a step counts as having passed it.
            </p>
          </>
        )}
      </section>

      <section aria-label="One customer" className={`${cardCls} space-y-3`}>
        <h2 className="font-display text-base font-semibold">The story of one customer</h2>
        {leads.length === 0 ? (
          <p className={mutedCls}>Your leads and customers appear here.</p>
        ) : (
          <select
            aria-label="Customer"
            value={leadId}
            onChange={(e) => {
              setTimeline(null);
              setLeadId(e.target.value);
            }}
            className={inputCls}
          >
            <option value="">Choose a customer</option>
            {leads.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        )}
        {leads.length >= 60 && <p className={mutedCls}>The list holds your 60 newest leads.</p>}
        {leadId && timelineError && (
          <p role="alert" className="text-sm">
            {timelineError}
          </p>
        )}
        {leadId && !timelineError && !timeline && (
          <p role="status" className={mutedCls}>
            Loading…
          </p>
        )}
        {timeline && (
          <ol className="space-y-3 border-l-2 border-slate-200 dark:border-slate-800 pl-4">
            {timeline.map((t, i) => (
              <li key={i} className="text-sm">
                <div className={mutedCls}>{t.dateOnly ? t.at : new Date(t.at).toLocaleString()}</div>
                <div className="font-medium">{t.title}</div>
                {t.detail && <div className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap break-words">{t.detail}</div>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
