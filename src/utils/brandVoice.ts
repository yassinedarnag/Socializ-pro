/**
 * How AI writes for one brand, who it writes to, and what we learned from a website. Every client of an
 * agency has its own. Pure functions, used by the server and the screens.
 */
import { isContentLanguage } from './languages.ts';

export interface VoiceProfile {
  /** Words and names to use. */
  words: string[];
  /** Words that must not appear. */
  avoid: string[];
  dos: string[];
  donts: string[];
  /** Texts the brand wrote itself. AI follows their style. */
  samples: string[];
  emojis: 'none' | 'few' | 'many';
}
export interface Persona {
  name: string;
  about: string;
  wants: string;
  worries: string;
}
export interface BrandProposal {
  businessName: string;
  industry: string;
  targetAudience: string;
  brandVoice: string;
  primaryOffer: string;
  contentPillars: string[];
  preferredPlatforms: string[];
  contentLanguage: string;
  voiceProfile: VoiceProfile;
  personas: Persona[];
}
/** What a client wrote in the intake form. */
export interface IntakeAnswers {
  contactName: string;
  offer: string;
  audience: string;
  avoid: string;
}

export const EMPTY_VOICE: VoiceProfile = { words: [], avoid: [], dos: [], donts: [], samples: [], emojis: 'few' };
export const VOICE_LIMITS = { words: [20, 60], avoid: [30, 60], dos: [8, 160], donts: [8, 160], samples: [3, 600] } as const;
const MAX_PERSONAS = 4;
const PLATFORMS = ['Instagram', 'TikTok', 'LinkedIn', 'Facebook', 'YouTube', 'X'];

const text = (raw: unknown, max: number) => (typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim().slice(0, max).trim() : '');
const list = (raw: unknown, items: number, max: number) => (Array.isArray(raw) ? [...new Set(raw.map((x) => text(x, max)).filter(Boolean))].slice(0, items) : []);
const fields = (raw: unknown) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {});

/** Everything outside the limits is cut off or left out, whoever sent it. */
export function parseVoice(raw: unknown): VoiceProfile {
  const v = fields(raw);
  const part = (key: keyof typeof VOICE_LIMITS) => list(v[key], VOICE_LIMITS[key][0], VOICE_LIMITS[key][1]);
  return { words: part('words'), avoid: part('avoid'), dos: part('dos'), donts: part('donts'), samples: part('samples'), emojis: v.emojis === 'none' || v.emojis === 'many' ? v.emojis : 'few' };
}

export function parsePersonas(raw: unknown): Persona[] {
  return (Array.isArray(raw) ? raw : [])
    .map(fields)
    .map((p) => ({ name: text(p.name, 60), about: text(p.about, 240), wants: text(p.wants, 200), worries: text(p.worries, 200) }))
    .filter((p) => p.name)
    .slice(0, MAX_PERSONAS);
}

export function parseProposal(raw: unknown): BrandProposal {
  const p = fields(raw);
  return {
    businessName: text(p.businessName, 100),
    industry: text(p.industry, 80),
    targetAudience: text(p.targetAudience, 400),
    brandVoice: text(p.brandVoice, 300),
    primaryOffer: text(p.primaryOffer, 400),
    contentPillars: list(p.contentPillars, 8, 80),
    preferredPlatforms: list(p.preferredPlatforms, 6, 40).filter((x) => PLATFORMS.includes(x)),
    contentLanguage: isContentLanguage(p.contentLanguage) ? p.contentLanguage : 'en',
    voiceProfile: parseVoice(p.voiceProfile),
    personas: parsePersonas(p.personas),
  };
}

interface VoiceSource {
  brandVoice: string;
  voiceProfile?: Partial<VoiceProfile> | null;
  personas?: Persona[] | null;
}

/**
 * The voice in words, for every request to AI that writes something for this brand. Numbers of the sample
 * texts are taken out: they belong to an old offer, and would count as facts when the answer is checked.
 */
export function describeVoice(kit: VoiceSource): string {
  const v = parseVoice(kit.voiceProfile);
  const line = (label: string, items: string[], separator = '; ') => items.length > 0 && `${label}: ${items.join(separator)}`;
  return [
    kit.brandVoice,
    line('Always', v.dos),
    line('Never', v.donts),
    line('Use these words where they fit', v.words, ', '),
    line('Words that must not appear', v.avoid, ', '),
    v.emojis === 'none' && 'No emojis',
    v.emojis === 'many' && 'Use emojis freely',
    line('The readers', (kit.personas ?? []).map((p) => `${p.name}${p.wants ? `, wants ${p.wants}` : ''}${p.worries ? `, worries about ${p.worries}` : ''}`)),
    line('Write in the style of these texts of the brand, but do not copy their facts', v.samples.map((s) => JSON.stringify(s.replace(/\d[\d.,%]*/g, '…'))), ' '),
  ]
    .filter(Boolean)
    .join('. ');
}

/** The words this brand avoids that are in a text. Whole words only, so "art" is not found in "start". */
export function findAvoided(written: string, avoid: readonly string[]): string[] {
  const clean = (s: string) => s.toLocaleLowerCase().normalize('NFKC');
  const all = clean(written);
  return avoid.filter((word) => {
    const w = clean(word).trim();
    return w !== '' && new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(all);
  });
}

export interface ClientLine {
  name: string;
  websiteUrl: string;
}
/** Several clients at once: one per line, a name and a website in any order, separated by a comma, tab or semicolon. */
export function parseClientLines(raw: string, max = 20): { clients: ClientLine[]; problems: string[] } {
  const clients: ClientLine[] = [];
  const problems: string[] = [];
  for (const row of raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const parts = row.split(/[,;\t]/).map((x) => x.trim()).filter(Boolean);
    const site = parts.find((x) => /^(https?:\/\/)?[^\s/]+\.[^\s/]{2,}(\/\S*)?$/i.test(x)) ?? '';
    const name = parts.find((x) => x !== site) ?? site.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split(/[./]/)[0] ?? '';
    if (!name || parts.length > 2 || (parts.length === 2 && !site)) problems.push(row.slice(0, 80));
    else if (!clients.some((c) => c.name.toLowerCase() === name.toLowerCase())) clients.push({ name: name.slice(0, 80), websiteUrl: site && (/^https?:/i.test(site) ? site : `https://${site}`) });
  }
  if (clients.length > max) problems.push(...clients.splice(max).map((c) => c.name));
  return { clients, problems };
}
