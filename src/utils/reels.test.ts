import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyScene, MAX_SCENE_TEXT, readReelPlan, reelSeconds, sceneSeconds, type ReelPlan } from './reels.ts';

const scene = (more = {}) => ({ ...emptyScene(), text: 'Hello', ...more });
const plan = (more = {}) => ({ scenes: [scene()], look: 'calm', voice: null, ending: '', ...more });

test('a plan from the browser is cleaned and checked', () => {
  const ok = readReelPlan(plan({ scenes: [scene({ text: '  two\nlines\u0000 ', speech: 'not spoken', extra: 1 })], ending: 'x'.repeat(200) })) as ReelPlan;
  assert.deepEqual(ok.scenes[0], { pictureId: null, clipId: null, clipFrom: 0, clipSound: false, text: 'two lines', speech: '', seconds: 3 });
  assert.equal(ok.ending.length, MAX_SCENE_TEXT);
  for (const bad of [null, 'x', {}, plan({ scenes: 'x' }), plan({ scenes: [null] }), plan({ look: 'wild' }), plan({ voice: 'x' }), plan({ voice: 'af_heart' }), plan({ scenes: [scene({ seconds: 'NaN' })] }), plan({ scenes: [scene({ pictureId: 'img-1' })] })]) assert.equal(typeof readReelPlan(bad), 'string', JSON.stringify(bad));
});

test('the length counts the changes between scenes and waits for the voice', () => {
  assert.equal(reelSeconds(plan({ scenes: [scene(), scene()], ending: 'Bye' }) as ReelPlan), 8);
  assert.equal(sceneSeconds(scene(), 9), 3, 'no speech, no change');
  assert.equal(sceneSeconds(scene({ speech: 'a' }), 4), 4.9);
  assert.match(String(readReelPlan(plan({ voice: 'af_heart', scenes: Array(8).fill(scene({ speech: 'a'.repeat(220) })) }))), /longer than 90 seconds/);
});

test('a scene of a video keeps its start and its sound, a picture has neither', () => {
  const clip = { clipId: `mj-${'a'.repeat(20)}`, clipFrom: 7.26, clipSound: true };
  const ok = readReelPlan(plan({ scenes: [scene(clip), scene({ clipFrom: 9, clipSound: true })] })) as ReelPlan;
  assert.deepEqual(ok.scenes.map((s) => [s.clipFrom, s.clipSound]), [[7.3, true], [0, false]]);
  for (const clipFrom of [-1, 'x', Infinity]) assert.equal(typeof readReelPlan(plan({ scenes: [scene({ ...clip, clipFrom })] })), 'string');
});
