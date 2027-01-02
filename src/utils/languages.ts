/** The languages AI can write in for a customer. */
export const CONTENT_LANGUAGES = [
  { id: 'en', label: 'English', ask: 'English' },
  { id: 'fr', label: 'Français', ask: 'French' },
  { id: 'ar', label: 'العربية', ask: 'Modern Standard Arabic' },
  { id: 'darija', label: 'الدارجة المغربية (Moroccan Darija)', ask: 'Moroccan Arabic (Darija) in Arabic letters, as people in Morocco really speak it. Not Modern Standard Arabic, not Egyptian. French words that Moroccans use every day are welcome' },
  { id: 'darija_latin', label: 'Darija b7rouf latiniya (Darija, Latin letters)', ask: 'Moroccan Arabic (Darija) in Latin letters, as people in Morocco write in chats (3 for ع, 7 for ح, 9 for ق). French words that Moroccans use every day are welcome' },
  { id: 'es', label: 'Español', ask: 'Spanish' },
  { id: 'pt', label: 'Português', ask: 'Portuguese' },
  { id: 'de', label: 'Deutsch', ask: 'German' },
  { id: 'it', label: 'Italiano', ask: 'Italian' },
  { id: 'nl', label: 'Nederlands', ask: 'Dutch' },
  { id: 'tr', label: 'Türkçe', ask: 'Turkish' },
] as const;
export type ContentLanguage = (typeof CONTENT_LANGUAGES)[number]['id'];
export const isContentLanguage = (v: unknown): v is ContentLanguage => CONTENT_LANGUAGES.some((l) => l.id === v);

/**
 * A sentence for the instructions of the AI. `checked` is for texts whose numbers are compared with the facts:
 * the digits of Darija in Latin letters would look like invented numbers there, so it gets Arabic letters.
 */
export function languageRule(language: string, { checked = false } = {}): string {
  const id = checked && language === 'darija_latin' ? 'darija' : language;
  const ask = (CONTENT_LANGUAGES.find((l) => l.id === id) ?? CONTENT_LANGUAGES[0]).ask;
  return ` Write every text for readers in ${ask}, whatever the language of the facts. Keep JSON keys, names and placeholders such as {name} as they are, and write numbers with the digits 0-9.`;
}
