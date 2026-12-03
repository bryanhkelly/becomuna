import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '../src/foundation/errors.js';
import { requireReceipt } from '../src/modules/conferences/service.js';

void test('conference mutations require their authoritative database receipt', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  assert.doesNotThrow(() => requireReceipt(id, id));
  const mixed = 'abcdef01-2345-4000-8000-abcdef012345';
  assert.doesNotThrow(() => requireReceipt(mixed, mixed.toUpperCase()));
  for (const actual of [undefined, '00000000-0000-4000-8000-000000000002']) {
    assert.throws(
      () => requireReceipt(actual, id),
      (error: unknown) =>
        error instanceof ApiError &&
        error.statusCode === 500 &&
        error.code === 'internal_error',
    );
  }
});
