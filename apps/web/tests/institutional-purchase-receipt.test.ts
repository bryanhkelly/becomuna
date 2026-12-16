import assert from 'node:assert/strict';
import test from 'node:test';
import { institutionalPurchaseFacts } from '../src/lib/institutional-purchase-receipt.js';

void test('institutional receipt preserves agreed terms and distinguishes order state from payment', () => {
  const order = {
    orderId: 'order',
    lineId: 'line',
    offeringVersionId: 'version',
    priceId: 'price',
    currency: 'CAD',
    unitAmount: '9007199254740993.123456',
    quantity: 12,
    state: 'submitted',
  };
  const facts = institutionalPurchaseFacts(order);
  assert.deepEqual(
    facts.map(({ label, value }) => [label, value]),
    [
      ['Order status', 'submitted'],
      ['Quantity', '12'],
      ['Unit price', 'CAD 9007199254740993.123456'],
      ['Order reference', 'order'],
      ['Order line', 'line'],
      ['Offering version', 'version'],
      ['Price reference', 'price'],
    ],
  );
  assert.equal(
    institutionalPurchaseFacts({ ...order, unitAmount: '0.00' }).find(
      (item) => item.label === 'Unit price',
    )?.value,
    'CAD 0.00',
  );
});
