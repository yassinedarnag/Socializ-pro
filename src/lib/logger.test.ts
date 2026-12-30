import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatLogEntry, getLogLevel, redactSensitiveString, sanitizeLogValue, setLogLevel } from './logger.ts';

describe('lib/logger', () => {
  it('redacts known secret token patterns in strings', () => {
    const raw = 'keys: AIzaSyD1234567890abcdefghijklmno sk-1234567890abcdefghij Bearer abcdefghijkl.mnop mv_1234567890abcdefghij';
    const clean = redactSensitiveString(raw);
    assert.equal(clean.includes('AIzaSyD'), false);
    assert.equal(clean.includes('sk-1234567890'), false);
    assert.equal(clean.includes('abcdefghijkl.mnop'), false);
    assert.equal(clean.includes('mv_1234567890'), false);
    assert.match(clean, /\[REDACTED\]/);
  });

  it('redacts sensitive object keys recursively and formats log entries', () => {
    const sanitized = sanitizeLogValue({
      user: 'owner@example.com',
      password: 'plain-password',
      nested: { apiKey: 'my-secret', ok: true },
    }) as Record<string, unknown>;

    assert.equal(sanitized.user, 'owner@example.com');
    assert.equal(sanitized.password, '[REDACTED]');
    assert.equal((sanitized.nested as Record<string, unknown>).apiKey, '[REDACTED]');
    assert.equal((sanitized.nested as Record<string, unknown>).ok, true);

    const entry = formatLogEntry('info', 'Auth check with Bearer supersecrettoken1234', {
      token: 'hidden',
    });
    assert.equal(entry.level, 'info');
    assert.equal(entry.message.includes('supersecrettoken1234'), false);
    assert.equal(entry.context?.token, '[REDACTED]');
  });

  it('updates log level cleanly', () => {
    const original = getLogLevel();
    setLogLevel('error');
    assert.equal(getLogLevel(), 'error');
    setLogLevel(original);
  });
});
