/** The JSON object in an AI answer. Throws a readable error when there is none. */
export function readJsonAnswer<T>(text: string): Partial<T> {
  const found = text.match(/\{[\s\S]*\}/);
  try {
    const value = JSON.parse(found?.[0] ?? '') as unknown;
    if (value && typeof value === 'object') return value as Partial<T>;
  } catch {
    // Told below
  }
  throw new Error('The AI answer was not in the expected form. Please try again.');
}

/** A number the AI gave, kept within its limits. Null when it gave none: a score is never filled in. */
export function scoreOrNull(value: unknown, max = 100): number | null {
  const n = typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : null;
}

/** The texts in a list the AI gave. Anything else in it is left out. */
export function textList(value: unknown, max = 20): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.trim() !== '').map((v) => v.trim()).slice(0, max) : [];
}
