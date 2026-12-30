import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFallbackStoryboard,
} from './creativeStudioEngine.ts';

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
