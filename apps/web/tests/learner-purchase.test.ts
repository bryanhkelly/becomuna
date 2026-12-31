import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkoutDestination,
  formatAmount,
  formatPrice,
  isZeroAmount,
  paymentStatus,
  readPurchaseReturn,
  type LearnerInvoice,
} from '../src/lib/learner-purchase.js';

const order = '11111111-1111-4111-8111-111111111111';
const invoiceId = '22222222-2222-4222-8222-222222222222';

void test('prices are formatted from exact decimals', () => {
  assert.equal(formatPrice('120.000000', 'USD'), 'USD 120.00');
  assert.equal(formatPrice('1234567.5', 'CAD'), 'CAD 1,234,567.50');
  assert.equal(
    formatPrice('9007199254740993.123456', 'USD'),
    'USD 9,007,199,254,740,993.123456',
  );
  assert.equal(formatPrice('0.000000', 'USD'), 'Free');
  assert.equal(formatAmount('0.000000', 'USD'), 'USD 0.00');
  assert.equal(isZeroAmount('0.000001'), false);
  assert.equal(isZeroAmount(''), false);
});

void test('only well-formed HTTPS checkout links and return parameters are accepted', () => {
  assert.equal(
    checkoutDestination('https://checkout.stripe.com/c/pay/x'),
    'https://checkout.stripe.com/c/pay/x',
  );
  assert.equal(checkoutDestination('javascript:alert(1)'), undefined);
  assert.equal(checkoutDestination('http://checkout.example/x'), undefined);
  assert.equal(
    checkoutDestination('https://user:pw@checkout.example/x'),
    undefined,
  );
  assert.deepEqual(
    readPurchaseReturn('complete', `?order=${order}&invoice=${invoiceId}`),
    {
      outcome: 'complete',
      orderId: order,
      invoiceId,
    },
  );
  assert.equal(
    readPurchaseReturn('other', `?order=${order}&invoice=${invoiceId}`),
    undefined,
  );
  assert.equal(readPurchaseReturn('complete', `?order=${order}`), undefined);
});

void test('paid status comes from the ledger balance, not the redirect', () => {
  const invoice: LearnerInvoice = {
    id: invoiceId,
    issuerId: order,
    issuerName: 'Harbor',
    payerPersonId: order,
    payerOrganizationId: null,
    currency: 'USD',
    state: 'issued',
    issuedAt: null,
    total: '120.000000',
    allocated: '0.000000',
    outstanding: '120.000000',
    lines: [],
  };
  assert.equal(paymentStatus(invoice), 'awaiting');
  assert.equal(
    paymentStatus({
      ...invoice,
      allocated: '120.000000',
      outstanding: '0.000000',
    }),
    'paid',
  );
  assert.equal(paymentStatus({ ...invoice, state: 'void' }), 'closed');
});
