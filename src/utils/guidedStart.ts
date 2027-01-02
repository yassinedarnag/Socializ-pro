/** The guided start: three steps from an empty account to a page and a post. Pure rules, from the real records. */
import { goesOutAlone, type Links } from './socialAccounts.ts';

export interface GuidePage {
  live: boolean;
}
export interface GuidePost {
  status: string;
  platform: string;
}

export interface GuideSteps {
  brand: boolean;
  page: boolean;
  post: boolean;
}

export function guideSteps(input: { brandSaved: boolean; pages: GuidePage[]; posts: GuidePost[]; links: Links }): GuideSteps {
  return {
    brand: input.brandSaved,
    page: input.pages.some((p) => p.live),
    // Approved is not out yet, except where the app publishes by itself.
    post: input.posts.some((p) => p.status === 'published' || (goesOutAlone(input.links, p.platform) && ['scheduled', 'publishing'].includes(p.status))),
  };
}

export type GuideStep = keyof GuideSteps;
export const GUIDE_ORDER: readonly GuideStep[] = ['brand', 'page', 'post'];

/** The first step that is neither done nor skipped for now. Null when nothing is left. */
export const nextGuideStep = (steps: GuideSteps, skipped: readonly GuideStep[]): GuideStep | null => GUIDE_ORDER.find((s) => !steps[s] && !skipped.includes(s)) ?? null;

/** A first post in the customer's own words. Says nothing they did not tell us. */
export function firstPostText(kit: { businessName: string; primaryOffer: string; targetAudience: string }): string {
  const lines = [kit.primaryOffer && `What we offer: ${kit.primaryOffer}`, kit.targetAudience && `Who it is for: ${kit.targetAudience}`].filter(Boolean);
  return [`Hello from ${kit.businessName}!`, lines.join('\n'), 'Do you have a question? Write to us.'].filter(Boolean).join('\n\n');
}

export const withPageLink = (caption: string, url: string | null) => (url ? `${caption}\n\nFind out more: ${url}` : caption);
