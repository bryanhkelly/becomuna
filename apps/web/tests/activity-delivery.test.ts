import assert from 'node:assert/strict';
import test from 'node:test';
import { activityDelivery } from '../src/lib/activity-delivery.js';

void test('maps ingestion responses to queue decisions', () => {
  const items = [{ eventId: 'e', id: 'i' }];
  assert.deepEqual(activityDelivery(200, items), { status: 'accepted', items });
  assert.deepEqual(activityDelivery(429, undefined), {
    status: 'retry',
    retryAfterMs: 60_000,
  });
  assert.deepEqual(activityDelivery(503, undefined), { status: 'retry' });
  for (const status of [400, 401, 403, 422]) {
    assert.deepEqual(activityDelivery(status, undefined), {
      status: 'discard',
    });
  }
});
