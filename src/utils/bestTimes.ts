/**
 * When to post: the hours at which people really came from the customer's own links, in their own time zone.
 * With too little data it says so, and gives a general starting point instead.
 */
export interface Sample {
  at: Date;
  /** Sent a form. */
  asked: boolean;
}
export interface TimeWindow {
  weekday: number; // 0 = Sunday
  hour: number; // a window of two hours starts here
  visits: number;
  requests: number;
}
export interface BestTimes {
  source: 'own' | 'general';
  windows: TimeWindow[];
  visits: number;
  days: number;
}
export const MIN_VISITS = 30;
export const MIN_DAYS = 7;
export const isTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz.length > 0;
  } catch {
    return false;
  }
};

const formats = new Map<string, Intl.DateTimeFormat>();
export function localParts(at: Date, tz: string): { day: string; weekday: number; hour: number; minute: number } {
  let f = formats.get(tz);
  if (!f) formats.set(tz, (f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })));
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  const day = `${p.year}-${p.month}-${p.day}`;
  return { day, weekday: new Date(`${day}T00:00:00Z`).getUTCDay(), hour: Number(p.hour), minute: Number(p.minute) };
}

/** "2027-03-02" at 18 o'clock in Casablanca, as the calendar keeps it: with the distance to UTC of that day. */
export function zonedTime(day: string, hour: number, tz: string): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const wanted = Date.parse(`${day}T${two(hour)}:00:00Z`);
  const offsetAt = (ms: number) => {
    const l = localParts(new Date(ms), tz);
    return Date.parse(`${l.day}T${two(l.hour)}:${two(l.minute)}:00Z`) - ms;
  };
  // Twice, because the clock may change between UTC and local time of that day.
  const offset = offsetAt(wanted - offsetAt(wanted)) / 60_000;
  return `${day}T${two(hour)}:00:00${offset < 0 ? '-' : '+'}${two(Math.floor(Math.abs(offset) / 60))}:${two(Math.abs(offset) % 60)}`;
}

const GENERAL: Array<[number, number]> = [[2, 12], [3, 18], [4, 12], [6, 11]];

export function findBestTimes(samples: Sample[], tz: string, max = 5): BestTimes {
  const cells = new Map<string, { visits: number; requests: number }>();
  const days = new Set<string>();
  for (const s of samples) {
    const { weekday, hour, day } = localParts(s.at, tz);
    days.add(day);
    const key = `${weekday}:${hour}`;
    const c = cells.get(key) ?? { visits: 0, requests: 0 };
    cells.set(key, { visits: c.visits + 1, requests: c.requests + Number(s.asked) });
  }
  const general: BestTimes = { source: 'general', windows: GENERAL.map(([weekday, hour]) => ({ weekday, hour, visits: 0, requests: 0 })), visits: samples.length, days: days.size };
  if (samples.length < MIN_VISITS || days.size < MIN_DAYS) return general;
  const at = (weekday: number, hour: number) => cells.get(`${weekday}:${hour}`) ?? { visits: 0, requests: 0 };
  const all: TimeWindow[] = [];
  for (let weekday = 0; weekday < 7; weekday += 1) {
    for (let hour = 7; hour <= 21; hour += 1) {
      const [a, b] = [at(weekday, hour), at(weekday, hour + 1)];
      all.push({ weekday, hour, visits: a.visits + b.visits, requests: a.requests + b.requests });
    }
  }
  // A request is worth more than a look. One of them alone proves nothing, so at least three visits are needed.
  const value = (w: TimeWindow) => w.visits + w.requests * 3;
  const windows: TimeWindow[] = [];
  for (const w of all.filter((x) => x.visits >= 3).sort((a, b) => value(b) - value(a) || a.weekday - b.weekday || a.hour - b.hour)) {
    if (windows.length < max && !windows.some((x) => x.weekday === w.weekday && Math.abs(x.hour - w.hour) < 4)) windows.push(w);
  }
  return windows.length > 0 ? { source: 'own', windows, visits: samples.length, days: days.size } : general;
}

interface Waiting {
  id: string;
  platform: string;
}
/** Gives each post the next good time. One post per network and day, and none in the next three hours. */
export function planTimes(items: Waiting[], windows: readonly TimeWindow[], tz: string, taken: Array<{ platform: string; day: string }>, now: Date): Map<string, string> {
  const used = new Set(taken.map((t) => `${t.platform}:${t.day}`));
  const from = localParts(new Date(now.getTime() + 3 * 3_600_000), tz);
  const slots: Array<{ day: string; hour: number }> = [];
  for (let i = 0; i < 90; i += 1) {
    const day = new Date(Date.parse(from.day) + i * 86_400_000).toISOString().slice(0, 10);
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    // The best window of each day.
    const w = windows.find((x) => x.weekday === weekday && (i > 0 || x.hour > from.hour));
    if (w) slots.push({ day, hour: w.hour });
  }
  const out = new Map<string, string>();
  for (const item of items) {
    const slot = slots.find((s) => !used.has(`${item.platform}:${s.day}`));
    if (!slot) continue;
    used.add(`${item.platform}:${slot.day}`);
    out.set(item.id, zonedTime(slot.day, slot.hour, tz));
  }
  return out;
}

/** The next time the clock there shows this hour. */
export function nextAt(hour: number, tz: string, now: Date): Date {
  const here = localParts(now, tz);
  const today = new Date(zonedTime(here.day, hour, tz));
  return today > now ? today : new Date(zonedTime(new Date(Date.parse(here.day) + 86_400_000).toISOString().slice(0, 10), hour, tz));
}

const DATED = /\b(today|tomorrow|tonight|this (?:week|weekend|month)|only until|last chance|sale ends|black friday|christmas|new year|aujourd'hui|demain|ce soir|ce week-end|cette semaine|ce mois|jusqu'au|dernière chance|noël|soldes|(?:january|february|march|april|june|july|august|september|october|november|december|janvier|février|avril|juin|juillet|août|septembre|octobre|novembre|décembre) ?\d{0,4})\b|\d\s?%|\b20[2-9]\d\b|\b\d{1,2}[/.]\d{1,2}\b|اليوم|غدا|هذا الأسبوع|نهاية الأسبوع|رمضان|عيد|آخر فرصة/iu;
/** A date, a season or a discount: such a post cannot simply be used again. */
export const isDated = (text: string) => DATED.test(text);
