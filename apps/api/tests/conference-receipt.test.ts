import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '../src/foundation/errors.js';
import {
  bookingCommandId,
  requireReceipt,
} from '../src/modules/conferences/service.js';

void test('conference mutations require their authoritative database receipt', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  assert.doesNotThrow(() => requireReceipt(id, id));
  const mixed = 'abcdef01-2345-4000-8000-abcdef012345';
  assert.doesNotThrow(() => requireReceipt(mixed, mixed.toUpperCase()));
  assert.doesNotThrow(() => requireReceipt(mixed.toUpperCase(), mixed));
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

void test('conference booking command identity is independent of payload', () => {
  const actor = '00000000-0000-4000-8000-000000000010';
  const key = 'same-idempotency-key';
  assert.equal(bookingCommandId(actor, key), bookingCommandId(actor, key));
  assert.notEqual(
    bookingCommandId(actor, key),
    bookingCommandId(actor, 'different-idempotency-key'),
  );
});
