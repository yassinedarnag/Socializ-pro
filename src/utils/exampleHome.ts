/** Made-up numbers of a shop that does not exist. They only show a new customer what the home page looks like. */
import type { HomeData } from '../services/homeService.ts';
import { shiftPeriod } from './businessIntelligence.ts';

export interface HomeNumbers extends Pick<HomeData, 'trend' | 'pipeline' | 'leadSources' | 'health'> {
  metrics: Array<Pick<HomeData['metrics'][number], 'key' | 'label' | 'unit' | 'value' | 'sameDaysBefore'> & { goal: Pick<NonNullable<HomeData['metrics'][number]['goal']>, 'target' | 'status'> | null }>;
}

/** The columns end with the current month. Everything else is always the same and adds up. */
export function exampleHome(ym: string): HomeNumbers {
  const months = (values: number[]) => values.map((value, i) => ({ ym: shiftPeriod(ym, i - values.length + 1), value, open: i === values.length - 1 }));
  return {
    trend: {
      revenue: months([3120, 3480, 3390, 4250, 5140, 4860]),
      new_customers: months([5, 6, 6, 8, 10, 9]),
      new_leads: months([22, 27, 25, 33, 41, 38]),
    },
    metrics: [
      { key: 'revenue', label: 'Revenue', unit: 'usd', value: 4860, sameDaysBefore: 4110, goal: { target: 6000, status: 'on_track' } },
      { key: 'new_customers', label: 'New customers', unit: 'count', value: 9, sameDaysBefore: 7, goal: { target: 12, status: 'on_track' } },
      { key: 'new_leads', label: 'New leads', unit: 'count', value: 38, sameDaysBefore: 31, goal: { target: 40, status: 'on_track' } },
    ],
    pipeline: [
      { stage: 'new_lead', leads: 6, valueUsd: 1800 },
      { stage: 'contacted', leads: 5, valueUsd: 1650 },
      { stage: 'qualified', leads: 4, valueUsd: 1500 },
      { stage: 'proposal', leads: 3, valueUsd: 1350 },
      { stage: 'negotiation', leads: 2, valueUsd: 900 },
    ],
    leadSources: [
      { label: 'Web page', value: 14 },
      { label: 'Instagram', value: 11 },
      { label: 'Friends', value: 8 },
      { label: 'Google', value: 5 },
    ],
    health: [
      { key: 'sales_trend', label: 'Sales', status: 'good' },
      { key: 'lead_flow', label: 'New leads', status: 'good' },
      { key: 'lead_response', label: 'Answering new leads', status: 'watch' },
      { key: 'deals_moving', label: 'Deals moving forward', status: 'good' },
      { key: 'posting_rhythm', label: 'Posting regularly', status: 'problem' },
    ],
  };
}
