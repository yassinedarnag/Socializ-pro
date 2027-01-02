/** When a post goes out: nothing, a day, or a day and time with the distance to UTC where the customer chose it. */
const SCHEDULE_RE = /^(\d{4}-\d{2}-\d{2})(?:T([01]\d|2[0-3]):([0-5]\d)(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;

export function isSchedule(value: string): boolean {
  if (value === '') return true;
  const day = SCHEDULE_RE.exec(value)?.[1];
  // Refuses the 31st of February, which JavaScript would silently move to March.
  return day !== undefined && new Date(`${day}T00:00:00Z`).toJSON()?.slice(0, 10) === day && !Number.isNaN(new Date(value).getTime());
}

/** The day comes first as the customer sees it, so lists and calendars can cut it off the front. */
export function joinSchedule(day: string, time: string): string {
  if (!day || !time) return day;
  const offset = -new Date(`${day}T${time}:00`).getTimezoneOffset();
  const two = (n: number) => String(n).padStart(2, '0');
  return `${day}T${time}:00${offset < 0 ? '-' : '+'}${two(Math.floor(Math.abs(offset) / 60))}:${two(Math.abs(offset) % 60)}`;
}

export const splitSchedule = (value: string) => ({ day: value.slice(0, 10), time: SCHEDULE_RE.exec(value)?.[2] ? value.slice(11, 16) : '' });
export function scheduleText(value: string): string {
  const { day, time } = splitSchedule(value);
  return time ? `${day}, ${time}` : day;
}
