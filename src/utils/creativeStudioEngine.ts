export interface CarouselSlide {
  index: number;
  badge: string;
  headline: string;
  body: string;
  footer: string;
}

export interface VideoStoryboardScene {
  scene: number;
  durationSec: number;
  visual: string;
  voiceover: string;
  onScreenText: string;
}

export interface CompetitorAnalysisResult {
  url: string;
  fetched: boolean;
  pageTitle: string;
  detectedPositioning: string;
  weaknesses: string[];
  counterAngles: Array<{
    angle: string;
    hook: string;
    differentiator: string;
  }>;
  source: 'ai' | 'blueprint';
  note: string;
}

export function buildDefaultCarouselSlides(input: {
  topic: string;
  businessName: string;
  primaryOffer?: string;
  audience?: string;
}): CarouselSlide[] {
  const brand = input.businessName.trim() || 'Your Brand';
  const topic = input.topic.trim() || 'How to win more leads from social media';
  const offer = input.primaryOffer?.trim() || 'Send us a message to get started';
  const audience = input.audience?.trim() || 'growing teams';

  return [
    {
      index: 1,
      badge: 'SWIPE TO LEARN',
      headline: topic,
      body: `A practical breakdown built for ${audience}.`,
      footer: `@${brand.toLowerCase().replace(/[^a-z0-9]/g, '') || 'brand'}`,
    },
    {
      index: 2,
      badge: '01 / THE MISTAKE',
      headline: 'Posting without a clear next step loses warm buyers',
      body: 'Likes feel good, but every post needs one focused problem and one easy action.',
      footer: 'Slide 2 of 5',
    },
    {
      index: 3,
      badge: '02 / THE SHIFT',
      headline: 'Lead with outcomes, not feature lists',
      body: `Show ${audience} the exact friction you remove and why acting this week matters.`,
      footer: 'Slide 3 of 5',
    },
    {
      index: 4,
      badge: '03 / QUICK ACTION',
      headline: 'Keep the proof visible and specific',
      body: 'Share one real takeaway, process step, or behind-the-scenes fix your audience can apply today.',
      footer: 'Slide 4 of 5',
    },
    {
      index: 5,
      badge: 'READY TO START?',
      headline: offer,
      body: `Follow ${brand} and save this checklist for your next campaign.`,
      footer: `@${brand.toLowerCase().replace(/[^a-z0-9]/g, '') || 'brand'}`,
    },
  ];
}

export function buildFallbackStoryboard(input: {
  topic: string;
  businessName: string;
  primaryOffer?: string;
  durationSec?: number;
}): { totalDurationSec: number; hook: string; caption: string; scenes: VideoStoryboardScene[] } {
  const target = Math.max(15, Math.min(90, Math.round(input.durationSec || 30)));
  const topic = input.topic.trim() || 'how to turn views into bookings';
  const offer = input.primaryOffer?.trim() || 'Link in bio to learn more';
  const brand = input.businessName.trim() || 'our team';

  const s1 = Math.max(3, Math.round(target * 0.15));
  const s2 = Math.max(5, Math.round(target * 0.25));
  const s3 = Math.max(6, Math.round(target * 0.35));
  const s4 = Math.max(4, target - s1 - s2 - s3);

  return {
    totalDurationSec: s1 + s2 + s3 + s4,
    hook: `Stop scrolling if you want better results with ${topic}.`,
    caption: `Here is the exact 4-step structure ${brand} uses for ${topic}. ${offer}`,
    scenes: [
      {
        scene: 1,
        durationSec: s1,
        visual: 'Tight framing, direct eye contact or bold movement in first second.',
        voiceover: `Stop scrolling if you want better results with ${topic}.`,
        onScreenText: `FIX THIS FIRST`,
      },
      {
        scene: 2,
        durationSec: s2,
        visual: 'Quick cut showing the common mistake or friction point.',
        voiceover: 'Most teams spend hours creating content that gets views but skips the clear next step.',
        onScreenText: 'The hidden leak',
      },
      {
        scene: 3,
        durationSec: s3,
        visual: 'Screen recording, product close-up, or 3-bullet whiteboard walkthrough.',
        voiceover: `Instead, open with the real problem, walk through one simple fix, and invite viewers to try ${offer}.`,
        onScreenText: '1. Hook · 2. Fix · 3. CTA',
      },
      {
        scene: 4,
        durationSec: s4,
        visual: 'Clean end card with brand color and single CTA overlay.',
        voiceover: `Save this video and check out ${offer} when you are ready.`,
        onScreenText: offer.slice(0, 36),
      },
    ],
  };
}

export function buildFallbackCompetitorAngles(input: {
  url: string;
  pageTitle: string;
  businessName: string;
  primaryOffer?: string;
}): CompetitorAnalysisResult['counterAngles'] {
  const brand = input.businessName.trim() || 'Our brand';
  const offer = input.primaryOffer?.trim() || 'our guided offer';
  const subject = input.pageTitle.trim() || input.url;

  return [
    {
      angle: 'Simplicity & Speed',
      hook: `Tired of complicated setups like "${subject.slice(0, 42)}"?`,
      differentiator: `Position ${brand} around faster onboarding and zero guesswork with ${offer}.`,
    },
    {
      angle: 'Transparent Value',
      hook: 'Know exactly what you get before you spend a dollar.',
      differentiator: 'Publish clear scope, pricing expectations, and real deliverable checklists.',
    },
    {
      angle: 'Outcome-First Story',
      hook: 'Features do not close buyers — solved problems do.',
      differentiator: `Open ads with the customer bottleneck instead of product jargon, then invite leads to ${offer}.`,
    },
  ];
}
