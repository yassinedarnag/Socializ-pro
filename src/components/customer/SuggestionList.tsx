import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { GOAL_LABELS, type Finding, type Section } from '../../utils/businessIntelligence.ts';
import { cardCls, mutedCls, secondaryBtnCls } from './growthUi.ts';

interface SuggestionListProps {
  workspaceId: string;
  suggestions: Finding[];
  canDecide: boolean;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onChanged: () => Promise<void>;
  onOpenSection: (section: Section) => void;
}

/** Suggestions of one module. Accepted ones become actions in the Business Review, under their goal. */
export function SuggestionList({ workspaceId, suggestions, canDecide, apiCall, notify, onChanged, onOpenSection }: SuggestionListProps) {
  const [busy, setBusy] = useState(false);
  if (suggestions.length === 0) return null;
  const decide = async (f: Finding, status: 'open' | 'dismissed') => {
    setBusy(true);
    try {
      await apiCall('/api/customer/actions', { method: 'POST', body: JSON.stringify({ workspaceId, period: new Date().toISOString().slice(0, 7), findingKey: f.key, status }) });
      notify(status === 'open' ? 'Added to your actions in Business Review.' : 'Hidden for this month.', 'success');
      await onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label="Suggestions" className={`${cardCls} space-y-3`}>
      <h2 className="font-display text-base font-semibold">What to do next</h2>
      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {suggestions.map((f) => (
          <li key={f.key} className="py-3 first:pt-0 last:pb-0 space-y-2">
            <p className="text-sm font-medium">{f.title}</p>
            <p className={mutedCls}>
              {f.detail} Goal: {GOAL_LABELS[f.goalMetric]}.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => onOpenSection(f.section)} className={secondaryBtnCls}>
                Open
              </button>
              {canDecide && (
                <>
                  <button type="button" disabled={busy} onClick={() => void decide(f, 'open')} className={secondaryBtnCls}>
                    <Plus className="h-3.5 w-3.5" /> Add to actions
                  </button>
                  <button type="button" disabled={busy} onClick={() => void decide(f, 'dismissed')} className={secondaryBtnCls}>
                    <X className="h-3.5 w-3.5" /> Hide
                  </button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
