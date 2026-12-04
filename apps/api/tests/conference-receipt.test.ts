import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ApiError,
  requireMutationReceipt,
} from '../src/foundation/errors.js';
import { bookingCommandId } from '../src/modules/conferences/service.js';

void test('conference mutations require their authoritative database receipt', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  assert.doesNotThrow(() => requireMutationReceipt(id, id));
  const mixed = 'abcdef01-2345-4000-8000-abcdef012345';
  assert.doesNotThrow(() => requireMutationReceipt(mixed, mixed.toUpperCase()));
  assert.doesNotThrow(() => requireMutationReceipt(mixed.toUpperCase(), mixed));
  for (const actual of [undefined, '00000000-0000-4000-8000-000000000002']) {
    assert.throws(
      () => requireMutationReceipt(actual, id),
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
