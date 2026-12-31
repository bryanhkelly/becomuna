import assert from 'node:assert/strict';
import test from 'node:test';
import {
  type CurriculumPayment,
  type CurriculumPurchase,
  curriculumPurchaseStage,
} from '../src/lib/curriculum-purchases.js';

const buyer = 'buyer-org';
const seller = 'seller-org';

function purchase(
  overrides: Partial<CurriculumPurchase> = {},
): CurriculumPurchase {
  return {
    orderId: 'order',
    createdAt: '2026-12-18T00:00:00Z',
    buyerOrganizationId: buyer,
    sellerOrganizationId: seller,
    orderState: 'submitted',
    lineId: 'line',
    lineState: 'open',
    courseVersionId: 'course',
    listingId: 'listing',
    title: 'Algebra I',
    supplierId: 'supplier',
    offeringVersionId: 'offering',
    priceId: 'price',
    currency: 'USD',
    unitAmount: '100.000000',
    listingWithdrawnAt: null,
    obligationId: null,
    obligationState: null,
    invoiceId: null,
    invoiceLineId: null,
    invoiceState: null,
    invoiceLineState: null,
    grossAllocated: null,
    refunded: null,
    netAllocated: null,
    invoiceOutstanding: null,
    fulfillmentId: null,
    fulfillmentState: null,
    licenseId: null,
    licenseStatus: null,
    validFrom: null,
    validTo: null,
    licenseEffective: false,
    paymentReady: false,
    ...overrides,
  };
}

const invoiced = {
  orderState: 'accepted',
  invoiceId: 'invoice',
  invoiceLineId: 'invoice-line',
  invoiceState: 'issued',
  grossAllocated: '0',
  invoiceOutstanding: '100.000000',
};

void test('a submitted paid request asks the seller to invoice and the buyer to wait', () => {
  const order = purchase();
  assert.equal(curriculumPurchaseStage(order, seller).action, 'invoice');
  assert.equal(curriculumPurchaseStage(order, seller).role, 'seller');
  const view = curriculumPurchaseStage(order, buyer);
  assert.equal(view.role, 'buyer');
  assert.equal(view.action, null);
});

void test('an issued invoice offers payment to the buyer only', () => {
  const order = purchase(invoiced);
  assert.equal(curriculumPurchaseStage(order, buyer).action, 'pay');
  assert.equal(curriculumPurchaseStage(order, seller).action, null);
});

void test('a partly allocated invoice is not paid twice', () => {
  const order = purchase({ ...invoiced, grossAllocated: '40.000000' });
  const view = curriculumPurchaseStage(order, buyer);
  assert.equal(view.action, null);
  assert.equal(view.label, 'Payment in review');
});

void test('a paid order offers fulfillment to the seller', () => {
  const order = purchase({
    ...invoiced,
    grossAllocated: '100.000000',
    invoiceOutstanding: '0',
    paymentReady: true,
  });
  assert.equal(curriculumPurchaseStage(order, seller).action, 'fulfill');
  assert.equal(curriculumPurchaseStage(order, buyer).action, null);
});

void test('a free request is never invoiced', () => {
  const order = purchase({ unitAmount: '0.000000' });
  assert.equal(curriculumPurchaseStage(order, seller).action, null);
});

void test('fulfilled, refunded and cancelled orders offer nothing', () => {
  const active = curriculumPurchaseStage(
    purchase({ lineState: 'fulfilled', licenseEffective: true }),
    buyer,
  );
  assert.deepEqual(
    [active.label, active.tone, active.action],
    ['License active', 'success', null],
  );
  assert.equal(
    curriculumPurchaseStage(purchase({ lineState: 'refunded' }), seller).label,
    'Refunded',
  );
  assert.equal(
    curriculumPurchaseStage(purchase({ orderState: 'cancelled' }), seller)
      .action,
    null,
  );
});

void test('money on its way back stops the next step until it is applied', () => {
  const order = purchase({
    ...invoiced,
    grossAllocated: '100.000000',
    refunded: '0',
    netAllocated: '100.000000',
    invoiceOutstanding: '0',
  });
  const refund = (state: 'pending' | 'settled' | 'cancelled') =>
    ({
      refunds: [
        {
          refundId: 'refund',
          amount: '100.000000',
          state,
          occurredAt: null,
          reconciled: '0',
        },
      ],
    }) as unknown as CurriculumPayment;
  for (const state of ['pending', 'settled'] as const) {
    const stage = curriculumPurchaseStage(order, seller, refund(state));
    assert.equal(stage.label, 'Refund in progress');
    assert.equal(stage.action, null);
  }
  // A refund the provider declined changes nothing.
  assert.equal(
    curriculumPurchaseStage(
      { ...order, paymentReady: true },
      seller,
      refund('cancelled'),
    ).action,
    'fulfill',
  );
});

void test('an order refunded before its license reads as refunded to both sides', () => {
  const order = purchase({
    ...invoiced,
    grossAllocated: '100.000000',
    refunded: '100.000000',
    netAllocated: '0.000000',
  });
  for (const organization of [buyer, seller]) {
    const stage = curriculumPurchaseStage(order, organization);
    assert.equal(stage.label, 'Refunded');
    assert.equal(stage.action, null);
  }
});
