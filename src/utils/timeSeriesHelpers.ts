export interface TimestampPoint {
  date: string;
  value: number;
}

/**
 * Extracts a YYYY-MM-DD key from an ISO string, Date, or date-like string.
 * Returns null if invalid so callers never synthesize bogus dates.
 */
export function toDateKey(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
    const ts = Date.parse(trimmed);
    return Number.isFinite(ts) ? new Date(ts).toISOString().slice(0, 10) : null;
  }
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return null;
}

/**
 * Builds a real cumulative daily series strictly from actual timestamped records.
 * Never injects synthetic [0, n-1, n] placeholder points.
 */
export function buildCumulativeDailySeries(
  dates: Array<unknown>,
): TimestampPoint[] {
  const counts = new Map<string, number>();
  for (const raw of dates) {
    const key = toDateKey(raw);
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const sortedDates = Array.from(counts.keys()).sort();
  let running = 0;
  return sortedDates.map((date) => {
    running += counts.get(date) ?? 0;
    return { date, value: running };
  });
}

/**
 * Builds a real per-day event count series (e.g. AI executions per day)
 * strictly from actual persisted records.
 */
export function buildDailyCountSeries(dates: Array<unknown>): TimestampPoint[] {
  const counts = new Map<string, number>();
  for (const raw of dates) {
    const key = toDateKey(raw);
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Array.from(counts.keys())
    .sort()
    .map((date) => ({ date, value: counts.get(date) ?? 0 }));
}
