import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  asRecord,
  assertBoolean,
  assertEnumValue,
  assertFiniteNumber,
  assertNonEmptyString,
  assertSafeEnvVarName,
  assertStringArray,
  assertWorkspaceId,
  optionalString,
  parsePaginationParams,
} from './validate.ts';

describe('middleware/validate', () => {
  it('validates objects, strings, optional strings, booleans, and enums', () => {
    assert.deepEqual(asRecord({ a: 1 }), { a: 1 });
    assert.throws(() => asRecord(['not-object']));
    assert.throws(() => asRecord(null));

    assert.equal(assertNonEmptyString('  hello  ', 'name'), 'hello');
    assert.throws(() => assertNonEmptyString('   ', 'name'));
    assert.throws(() => assertNonEmptyString('abcdef', 'name', { maxLen: 4 }));

    assert.equal(optionalString(undefined, 'note'), undefined);
    assert.equal(optionalString('', 'note'), undefined);
    assert.equal(optionalString('ok', 'note'), 'ok');

    assert.equal(assertBoolean(true, 'flag'), true);
    assert.equal(assertBoolean(undefined, 'flag', false), false);
    assert.throws(() => assertBoolean('true', 'flag'));

    assert.equal(assertEnumValue('fast', 'tier', ['fast', 'balanced', 'deep']), 'fast');
    assert.equal(assertEnumValue(undefined, 'tier', ['fast', 'balanced'], 'balanced'), 'balanced');
    assert.throws(() => assertEnumValue('invalid', 'tier', ['fast', 'balanced']));
  });

  it('validates numbers, ids, env names, pagination, and string arrays', () => {
    assert.equal(assertFiniteNumber('42', 'count', { min: 1, max: 100, integer: true }), 42);
    assert.throws(() => assertFiniteNumber(3.14, 'count', { integer: true }));
    assert.throws(() => assertFiniteNumber(-1, 'count', { min: 0 }));

    assert.equal(assertWorkspaceId('ws-prod_01:main'), 'ws-prod_01:main');
    assert.throws(() => assertWorkspaceId('ws/../../evil'));

    assert.equal(assertSafeEnvVarName('ollama_base_url'), 'OLLAMA_BASE_URL');
    assert.equal(assertSafeEnvVarName(undefined, 'FALLBACK_KEY'), 'FALLBACK_KEY');
    assert.throws(() => assertSafeEnvVarName('99_INVALID'));

    assert.deepEqual(parsePaginationParams({ page: '3', limit: '10' }), { limit: 10, page: 3, offset: 20 });
    assert.deepEqual(parsePaginationParams({ offset: '15', limit: '5' }), { limit: 5, offset: 15, page: 4 });

    assert.deepEqual(assertStringArray(['a', ' b '], 'tags'), ['a', 'b']);
    assert.throws(() => assertStringArray('nope', 'tags'));
  });
});
