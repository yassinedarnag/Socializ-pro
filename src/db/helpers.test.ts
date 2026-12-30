import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classifyDbError, extractPgErrorCode, withDbRetry } from './helpers.ts';

describe('db/helpers', () => {
  it('extracts PostgreSQL error codes directly or from cause', () => {
    assert.equal(extractPgErrorCode({ code: '23505' }), '23505');
    assert.equal(extractPgErrorCode({ cause: { code: '40P01' } }), '40P01');
    assert.equal(extractPgErrorCode(new Error('plain')), undefined);
  });

  it('classifies known constraint and transient PostgreSQL errors', () => {
    const dup = classifyDbError({ code: '23505' });
    assert.equal(dup.isDatabaseError, true);
    assert.equal(dup.httpStatus, 409);
    assert.equal(dup.transient, false);

    const fk = classifyDbError({ code: '23503' });
    assert.equal(fk.httpStatus, 400);

    const deadlock = classifyDbError({ code: '40P01' });
    assert.equal(deadlock.httpStatus, 503);
    assert.equal(deadlock.transient, true);

    const unknown = classifyDbError(new Error('unexpected'));
    assert.equal(unknown.isDatabaseError, false);
    assert.equal(unknown.httpStatus, 500);
  });

  it('retries transient failures and succeeds, without retrying permanent ones', async () => {
    let transientAttempts = 0;
    const result = await withDbRetry(
      async () => {
        transientAttempts += 1;
        if (transientAttempts < 2) throw { code: '40001' };
        return 'ok';
      },
      { maxAttempts: 3, baseDelayMs: 20 },
    );
    assert.equal(result, 'ok');
    assert.equal(transientAttempts, 2);

    let permanentAttempts = 0;
    await assert.rejects(() =>
      withDbRetry(
        async () => {
          permanentAttempts += 1;
          throw { code: '23505' };
        },
        { maxAttempts: 3, baseDelayMs: 20 },
      ),
    );
    assert.equal(permanentAttempts, 1);
  });
});
