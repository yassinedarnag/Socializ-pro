import assert from 'node:assert/strict';
import { it } from 'node:test';
import { needsDarkPlate } from './logoPlate.ts';

const pixels = (...groups: Array<[number, number[]]>) => groups.flatMap(([n, p]) => Array.from({ length: n }, () => p).flat());

it('puts a dark plate only behind light logos with a see-through background', () => {
  const clear: [number, number[]] = [50, [0, 0, 0, 0]];
  assert.equal(needsDarkPlate(pixels(clear, [50, [255, 255, 255, 255]])), true);
  assert.equal(needsDarkPlate(pixels(clear, [50, [20, 80, 60, 255]])), false);
  assert.equal(needsDarkPlate(pixels([80, [255, 255, 255, 255]], [20, [200, 0, 0, 255]])), false, 'has its own white background');
  assert.equal(needsDarkPlate(pixels([100, [0, 0, 0, 0]])), false);
});
