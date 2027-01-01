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
  const topic = input.topic.trim() || 'what we do';
  const offer = input.primaryOffer?.trim() || 'what we offer';
  const brand = input.businessName.trim() || 'our team';

  const s1 = Math.max(3, Math.round(target * 0.15));
  const s2 = Math.max(5, Math.round(target * 0.25));
  const s3 = Math.max(6, Math.round(target * 0.35));
  const s4 = Math.max(4, target - s1 - s2 - s3);

  return {
    totalDurationSec: s1 + s2 + s3 + s4,
    hook: `Let us show you: ${topic}.`,
    caption: `${topic}, from ${brand}. Ask us about ${offer}.`,
    scenes: [
      {
        scene: 1,
        durationSec: s1,
        visual: 'Tight framing, direct eye contact or bold movement in first second.',
        voiceover: `Let us show you: ${topic}.`,
        onScreenText: topic.slice(0, 36),
      },
      {
        scene: 2,
        durationSec: s2,
        visual: 'Show the situation in which your customers need this.',
        voiceover: 'Say in your own words when people need this.',
        onScreenText: 'When you need it',
      },
      {
        scene: 3,
        durationSec: s3,
        visual: 'Show the product or the work close up, step by step.',
        voiceover: `This is how it works at ${brand}. Explain the steps of ${offer} in your own words.`,
        onScreenText: 'How it works',
      },
      {
        scene: 4,
        durationSec: s4,
        visual: 'Clean end card with brand color and single CTA overlay.',
        voiceover: `Do you have a question about ${offer}? Send us a message.`,
        onScreenText: offer.slice(0, 36),
      },
    ],
  };
}
