export interface VideoStoryboardScene {
  scene: number;
  durationSec: number;
  visual: string;
  voiceover: string;
  onScreenText: string;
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
