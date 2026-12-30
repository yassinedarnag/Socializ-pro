import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDefaultCarouselSlides,
  buildFallbackCompetitorAngles,
  buildFallbackStoryboard,
} from './creativeStudioEngine.ts';

test('buildDefaultCarouselSlides returns 5 branded slides with clean handle', () => {
  const slides = buildDefaultCarouselSlides({
    topic: '3 hooks that triple DM replies',
    businessName: 'Socializ Studio',
    primaryOffer: 'Book a free audit',
    audience: 'clinic owners',
  });
  assert.equal(slides.length, 5);
  assert.equal(slides[0].headline, '3 hooks that triple DM replies');
  assert.match(slides[0].footer, /@socializstudio/);
  assert.equal(slides[4].headline, 'Book a free audit');
});

test('buildFallbackStoryboard sums durations cleanly across 4 scenes', () => {
  const sb = buildFallbackStoryboard({
    topic: 'repeat bookings',
    businessName: 'Glow Clinic',
    primaryOffer: 'DM BOOK',
    durationSec: 30,
  });
  assert.equal(sb.scenes.length, 4);
  const summed = sb.scenes.reduce((acc, s) => acc + s.durationSec, 0);
  assert.equal(summed, sb.totalDurationSec);
  assert.ok(sb.totalDurationSec >= 18 && sb.totalDurationSec <= 40);
});

test('buildFallbackCompetitorAngles returns 3 distinct counter-angles', () => {
  const angles = buildFallbackCompetitorAngles({
    url: 'https://example.com',
    pageTitle: 'Example Agency',
    businessName: 'Socializ Studio',
    primaryOffer: 'Starter Pack',
  });
  assert.equal(angles.length, 3);
  assert.ok(angles.every((a) => a.hook.length > 10 && a.differentiator.length > 10));
});
