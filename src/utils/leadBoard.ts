/** The stages of a deal, in order. Every page uses these names. */
export const LEAD_STAGES = ['new_lead', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost'] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];
export const STAGE_LABELS: Record<LeadStage, string> = {
  new_lead: 'New',
  contacted: 'Contacted',
  qualified: 'Qualified',
  proposal: 'Offer sent',
  negotiation: 'Negotiating',
  won: 'Won',
  lost: 'Lost',
};
export const isOpenStage = (stage: LeadStage) => stage !== 'won' && stage !== 'lost';

const DAY = 86_400_000;

export interface LeadRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  leadSource: string;
  monthlyValueUsd: number;
  pipelineStage: string;
  nextAction: string;
  notes: string;
  fromShop: boolean;
  createdAt: Date;
}
export interface BoardLead extends Omit<LeadRow, 'pipelineStage' | 'createdAt'> {
  pipelineStage: LeadStage;
  createdAt: string;
  /** Whole days since the last move, or since the lead came in if nobody answered yet. */
  daysInStage: number;
  /** The first sale is already recorded, so winning the lead again must not add another. */
  hasSale: boolean;
}

/** Counts are always for everyone in a stage, even when only some of them are listed or a search hides some. */
export function buildLeadBoard(rows: LeadRow[], movedAt: Map<string, Date>, sold: Set<string>, now: Date, { search = '', limit = 100 } = {}) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const leads = rows.map((r): BoardLead & { since: number } => {
    const pipelineStage = LEAD_STAGES.find((s) => s === r.pipelineStage) ?? 'new_lead';
    // Someone nobody answered waits since they wrote, even if the card was moved and put back.
    const since = Math.max(r.createdAt.getTime(), pipelineStage === 'new_lead' ? 0 : (movedAt.get(r.id)?.getTime() ?? 0));
    return { ...r, pipelineStage, createdAt: r.createdAt.toISOString(), daysInStage: Math.max(0, Math.floor((now.getTime() - since) / DAY)), hasSale: sold.has(r.id), since };
  });
  const found = leads.filter((l) => {
    const text = `${l.name} ${l.email} ${l.phone} ${l.leadSource} ${l.nextAction} ${l.notes}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const open = leads.filter((l) => isOpenStage(l.pipelineStage));
  const fresh = leads.filter((l) => l.pipelineStage === 'new_lead');
  return {
    stages: LEAD_STAGES.map((stage) => {
      const all = leads.filter((l) => l.pipelineStage === stage);
      const matches = found.filter((l) => l.pipelineStage === stage);
      // Open: who waits longest comes first. Finished: the latest first.
      matches.sort((a, b) => (isOpenStage(stage) ? a.since - b.since : b.since - a.since) || a.id.localeCompare(b.id));
      return {
        stage,
        count: all.length,
        valueUsd: Math.round(all.reduce((sum, l) => sum + l.monthlyValueUsd, 0) * 100) / 100,
        matches: matches.length,
        leads: matches.slice(0, limit).map(({ since: _since, ...l }) => l),
      };
    }),
    summary: {
      total: leads.length,
      open: open.length,
      openValueUsd: Math.round(open.reduce((sum, l) => sum + l.monthlyValueUsd, 0) * 100) / 100,
      openWithValue: open.filter((l) => l.monthlyValueUsd > 0).length,
      waiting: fresh.length,
      longestWaitDays: fresh.length > 0 ? Math.max(...fresh.map((l) => l.daysInStage)) : null,
      noNextStep: open.filter((l) => !l.nextAction.trim()).length,
    },
  };
}
export type LeadBoard = ReturnType<typeof buildLeadBoard>;
