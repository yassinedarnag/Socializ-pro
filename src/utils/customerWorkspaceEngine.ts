export interface CalendarPostLike {
  id: string;
  platform: string;
  caption: string;
  hashtags?: string;
  status: string;
  scheduledFor?: string;
}

export interface CalendarCell {
  dateKey: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  posts: CalendarPostLike[];
}

export interface MonthCalendarGrid {
  year: number;
  monthIndex: number; // 0-11
  label: string;
  cells: CalendarCell[];
  unscheduledPosts: CalendarPostLike[];
}

export interface LeadLike {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  leadSource?: string;
  monthlyValueUsd: number;
  status: string;
  pipelineStage: string;
  nextAction?: string;
  notes?: string;
}

export interface LeadStageBucket {
  stage: 'new_lead' | 'qualified' | 'proposal' | 'won' | 'lost';
  label: string;
  count: number;
  totalValueUsd: number;
}

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatLocalDateKey(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

export function normalizeDateKey(raw: string | undefined | null): string {
  if (!raw) return '';
  const trimmed = raw.trim().slice(0, 10);
  return DATE_KEY_RE.test(trimmed) ? trimmed : '';
}

export function buildMonthCalendarGrid(
  year: number,
  monthIndex: number,
  posts: CalendarPostLike[],
  todayDateKey?: string,
): MonthCalendarGrid {
  const safeYear = Number.isInteger(year) && year >= 2020 && year <= 2100 ? year : new Date().getUTCFullYear();
  const safeMonth = Number.isInteger(monthIndex) && monthIndex >= 0 && monthIndex <= 11 ? monthIndex : 0;
  const now = new Date();
  const todayKey =
    todayDateKey && DATE_KEY_RE.test(todayDateKey)
      ? todayDateKey
      : formatLocalDateKey(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  const byDate = new Map<string, CalendarPostLike[]>();
  const unscheduledPosts: CalendarPostLike[] = [];

  for (const post of posts) {
    const key = normalizeDateKey(post.scheduledFor);
    if (!key) {
      unscheduledPosts.push(post);
      continue;
    }
    const existing = byDate.get(key) ?? [];
    existing.push(post);
    byDate.set(key, existing);
  }

  const firstOfMonth = new Date(Date.UTC(safeYear, safeMonth, 1));
  const startDayOfWeek = firstOfMonth.getUTCDay(); // 0=Sun..6=Sat
  const daysInMonth = new Date(Date.UTC(safeYear, safeMonth + 1, 0)).getUTCDate();
  const totalSlots = Math.ceil((startDayOfWeek + daysInMonth) / 7) * 7;

  const cells: CalendarCell[] = [];
  for (let i = 0; i < totalSlots; i += 1) {
    const dayOffset = i - startDayOfWeek + 1;
    const cellDate = new Date(Date.UTC(safeYear, safeMonth, dayOffset));
    const cy = cellDate.getUTCFullYear();
    const cm = cellDate.getUTCMonth();
    const cd = cellDate.getUTCDate();
    const dateKey = formatLocalDateKey(cy, cm, cd);
    cells.push({
      dateKey,
      dayNumber: cd,
      inCurrentMonth: cy === safeYear && cm === safeMonth,
      isToday: dateKey === todayKey,
      posts: byDate.get(dateKey) ?? [],
    });
  }

  const label = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(firstOfMonth);

  return {
    year: safeYear,
    monthIndex: safeMonth,
    label,
    cells,
    unscheduledPosts,
  };
}

export function computePostStatusSummary(posts: CalendarPostLike[]) {
  let draft = 0;
  let scheduled = 0;
  let published = 0;
  let other = 0;
  for (const p of posts) {
    const st = (p.status || '').toLowerCase();
    if (st === 'draft' || st === 'pending_review') draft += 1;
    else if (st === 'scheduled') scheduled += 1;
    else if (st === 'published') published += 1;
    else other += 1;
  }
  return { total: posts.length, draft, scheduled, published, other };
}

export function computeLeadPipelineSummary(leads: LeadLike[]) {
  const order: Array<{ stage: LeadStageBucket['stage']; label: string }> = [
    { stage: 'new_lead', label: 'New' },
    { stage: 'qualified', label: 'Qualified' },
    { stage: 'proposal', label: 'Proposal' },
    { stage: 'won', label: 'Won' },
    { stage: 'lost', label: 'Lost' },
  ];

  const buckets = new Map<LeadStageBucket['stage'], LeadStageBucket>(
    order.map((o) => [o.stage, { stage: o.stage, label: o.label, count: 0, totalValueUsd: 0 }]),
  );

  let openPipelineValueUsd = 0;
  let wonValueUsd = 0;
  let followUpsSet = 0;

  for (const lead of leads) {
    const rawStage = (lead.pipelineStage || 'new_lead').toLowerCase();
    const key: LeadStageBucket['stage'] =
      rawStage === 'qualified' || rawStage === 'contacted'
        ? 'qualified'
        : rawStage === 'proposal' || rawStage === 'negotiation'
          ? 'proposal'
          : rawStage === 'won'
            ? 'won'
            : rawStage === 'lost'
              ? 'lost'
              : 'new_lead';
    const val = Number.isFinite(Number(lead.monthlyValueUsd)) ? Math.max(0, Number(lead.monthlyValueUsd)) : 0;
    const bucket = buckets.get(key)!;
    bucket.count += 1;
    bucket.totalValueUsd += val;

    if (key === 'won') wonValueUsd += val;
    else if (key !== 'lost') openPipelineValueUsd += val;
    if (lead.nextAction && lead.nextAction.trim().length > 0) followUpsSet += 1;
  }

  return {
    totalLeads: leads.length,
    openPipelineValueUsd,
    wonValueUsd,
    followUpsSet,
    stages: order.map((o) => buckets.get(o.stage)!),
  };
}

export interface SanitizedLeadCapture {
  ok: true;
  isBotTrap: boolean;
  data: {
    name: string;
    email: string;
    phone: string;
    message: string;
    source: string;
    utmCampaign: string;
  };
}

export type LeadCaptureValidationResult =
  | SanitizedLeadCapture
  | { ok: false; error: string };

export function sanitizeLeadCaptureInput(raw: Record<string, unknown>): LeadCaptureValidationResult {
  const honeypot = typeof raw.website === 'string' ? raw.website.trim() : '';
  if (honeypot.length > 0) {
    return {
      ok: true,
      isBotTrap: true,
      data: { name: '', email: '', phone: '', message: '', source: 'Web Form', utmCampaign: '' },
    };
  }

  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 120) : '';
  const email = typeof raw.email === 'string' ? raw.email.trim().slice(0, 160) : '';
  const phone = typeof raw.phone === 'string' ? raw.phone.trim().slice(0, 40) : '';
  const message = typeof raw.message === 'string' ? raw.message.trim().slice(0, 800) : '';
  const source = typeof raw.source === 'string' && raw.source.trim()
    ? raw.source.trim().slice(0, 60)
    : 'Web Form';
  const utmCampaign = typeof raw.utmCampaign === 'string' ? raw.utmCampaign.trim().slice(0, 100) : '';

  if (name.length < 2) {
    return { ok: false, error: 'Please enter your name.' };
  }
  if (!email && !phone) {
    return { ok: false, error: 'Please provide an email address or phone number.' };
  }
  if (email && !EMAIL_RE.test(email)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }

  return {
    ok: true,
    isBotTrap: false,
    data: { name, email, phone, message, source, utmCampaign },
  };
}

export function buildFallbackLeadFollowUp(params: {
  leadName: string;
  businessName: string;
  primaryOffer?: string;
  channel: 'email' | 'dm' | 'whatsapp';
  stage?: string;
}): { subject: string; message: string } {
  const firstName = params.leadName.trim().split(/\s+/)[0] || 'there';
  const brand = params.businessName.trim() || 'our team';
  const offer = params.primaryOffer?.trim() || 'getting started';
  const stage = (params.stage || 'new_lead').toLowerCase();

  if (stage === 'proposal') {
    const body = `Hi ${firstName}, checking in on the proposal we shared for ${offer} with ${brand}. Happy to clarify scope, pricing, or timeline — what question should we answer first?`;
    return {
      subject: `Quick follow-up on your ${brand} proposal`,
      message: body,
    };
  }
  if (stage === 'qualified') {
    const body = `Hi ${firstName}, great speaking with you! Based on what you shared, the fastest next step with ${brand} is walking through ${offer}. Do you prefer a quick 10-minute call tomorrow or a written summary here?`;
    return {
      subject: `Next step for ${firstName} × ${brand}`,
      message: body,
    };
  }

  if (stage === 'won') {
    return {
      subject: `Checking in from ${brand}`,
      message: `Hi ${firstName}, thank you again for choosing ${brand}. How is everything going? If it would help, I can tell you more about ${offer}.`,
    };
  }
  if (stage === 'lost') {
    return {
      subject: `Checking in from ${brand}`,
      message: `Hi ${firstName}, we spoke a while ago about ${offer}. Has anything changed on your side? If now is a better time, I am happy to pick it up again.`,
    };
  }

  if (params.channel === 'dm') {
    return {
      subject: '',
      message: `Hey ${firstName}! Thanks for reaching out to ${brand}. Quick question so I can point you to the right option for ${offer} — what outcome matters most to you right now?`,
    };
  }
  if (params.channel === 'whatsapp') {
    return {
      subject: '',
      message: `Hi ${firstName}, this is ${brand} following up on your inquiry about ${offer}. Let me know a good time to share details or answer your questions.`,
    };
  }
  return {
    subject: `Thanks for reaching out to ${brand}`,
    message: `Hi ${firstName},\n\nThank you for your interest in ${brand}. We'd love to help with ${offer}.\n\nReply with your top goal or preferred time for a short call, and we'll send the best next steps.\n\nBest,\n${brand}`,
  };
}
