import assert from 'node:assert/strict';
import test from 'node:test';
import {
  curriculumPurchaseFacts,
  marketplacePurchaseBody,
} from '../src/lib/curriculum-marketplace-purchase.js';

void test('marketplace purchase uses the listed agreement and price with a stable retry key', () => {
  const listing = { listingId: 'agreement', priceId: 'price' };
  const body = marketplacePurchaseBody(listing, 'retry-key');
  assert.deepEqual(body, {
    agreementId: 'agreement',
    priceId: 'price',
    idempotencyKey: 'retry-key',
  });
  assert.deepEqual(marketplacePurchaseBody(listing, 'retry-key'), body);
  assert.notDeepEqual(
    marketplacePurchaseBody({ ...listing, priceId: 'new-price' }, 'retry-key'),
    body,
  );
});

void test('curriculum receipt preserves exact terms without implying payment or access', () => {
  const order = {
    orderId: 'order',
    lineId: 'line',
    courseVersionId: 'version',
    priceId: 'price',
    currency: 'USD',
    unitAmount: '0.000000',
    state: 'submitted',
  };
  assert.deepEqual(curriculumPurchaseFacts(order), [
    { label: 'Price', value: 'Free' },
    { label: 'Order reference', value: 'order' },
  ]);
});
