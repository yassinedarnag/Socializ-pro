import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readJsonAnswer, scoreOrNull, textList } from './aiAnswer.ts';

test('reads the JSON in an AI answer, also inside other text', () => {
  assert.deepEqual(readJsonAnswer('```json\n{"a": 1}\n```'), { a: 1 });
  assert.deepEqual(readJsonAnswer('Here it is: {"a": {"b": 2}} Good luck'), { a: { b: 2 } });
});

test('an answer without JSON is an error, not an empty result', () => {
  assert.throws(() => readJsonAnswer('I cannot help with that.'), /expected form/);
  assert.throws(() => readJsonAnswer('{broken'), /expected form/);
});

test('a missing score stays unknown', () => {
  for (const missing of [undefined, null, '', 'high', NaN, true]) assert.equal(scoreOrNull(missing), null);
  assert.equal(scoreOrNull('85'), 85);
  assert.equal(scoreOrNull(0), 0);
  assert.equal(scoreOrNull(140), 100);
  assert.equal(scoreOrNull(3, 1), 1);
});

test('keeps only texts from a list', () => {
  assert.deepEqual(textList([' a ', 3, '', null, 'b']), ['a', 'b']);
  assert.deepEqual(textList('a'), []);
});
