import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiRequestError, isDefiniteRefusal } from '../src/lib/api-error.js';

const failure = (code: string) =>
  new ApiRequestError({ code, message: code, correlationId: 'c' });

void test('only a clear refusal says that nothing was stored', () => {
  assert.equal(isDefiniteRefusal(failure('invalid_precondition')), true);
  assert.equal(isDefiniteRefusal(failure('forbidden')), true);
  // The request may have been stored before these.
  assert.equal(isDefiniteRefusal(failure('unavailable')), false);
  assert.equal(isDefiniteRefusal(failure('internal_error')), false);
  assert.equal(isDefiniteRefusal(new TypeError('Failed to fetch')), false);
});
