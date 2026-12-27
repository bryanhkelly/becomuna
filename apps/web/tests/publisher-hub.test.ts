import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ManagedListing } from '../src/lib/curriculum-distribution.js';
import type { CurriculumPurchase } from '../src/lib/curriculum-purchases.js';
import {
  marketplaceAccess,
  publisherHubPath,
  publisherTasks,
  publisherTotals,
  sellsAnything,
  totalsByCurrency,
  waitingListings,
  type PublisherRecords,
} from '../src/lib/publisher-hub.js';

const own = 'own';

function records(overrides: Partial<PublisherRecords> = {}): PublisherRecords {
  return {
    organizationId: own,
    listings: [],
    shares: [],
    purchases: [],
    payables: [],
    disputes: [],
    onlineSales: [],
    supplierPayouts: 0,
    payoutAccount: false,
    materials: 0,
    tutoring: 0,
    ...overrides,
  };
}

function listing(overrides: Partial<ManagedListing> = {}): ManagedListing {
  return {
    listingId: 'listing',
    courseVersionId: 'course',
    title: 'Algebra I',
    revision: 1,
    supplierId: 'supplier',
    distributorId: own,
    priceId: 'price',
    currency: 'USD',
    unitAmount: '100',
    agreementState: 'draft',
    listingState: 'draft',
    withdrawnAt: null,
    ...overrides,
  };
}

function purchase(
  overrides: Partial<CurriculumPurchase> = {},
): CurriculumPurchase {
  return {
    orderId: 'order',
    createdAt: '2026-12-01T00:00:00Z',
    buyerOrganizationId: 'buyer',
    sellerOrganizationId: own,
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
    unitAmount: '100',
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

void test('the hub invites organizations that only buy', () => {
  assert.equal(sellsAnything(records()), false);
  assert.equal(
    sellsAnything(
      records({
        purchases: [
          purchase({ buyerOrganizationId: own, sellerOrganizationId: 'other' }),
        ],
      }),
    ),
    false,
  );
  assert.equal(sellsAnything(records({ purchases: [purchase()] })), true);
  assert.equal(sellsAnything(records({ payoutAccount: true })), true);
});

void test('attention names only what this organization can act on', () => {
  const waitingOnPartner = listing({
    listingId: 'offered',
    supplierId: own,
    distributorId: 'partner',
  });
  const mixed = records({
    listings: [listing(), waitingOnPartner],
    purchases: [
      purchase(),
      purchase({ orderId: 'bought', buyerOrganizationId: own }),
    ],
    disputes: [{ state: 'needs_response' }, { state: 'won' }],
  });
  assert.deepEqual(
    publisherTasks(mixed).map(({ text, view }) => [text, view]),
    [
      ['1 proposed listing to accept', 'listings'],
      ['1 order to invoice', 'sales'],
      ['1 dispute to answer', 'sales'],
    ],
  );
  assert.equal(waitingListings(mixed.listings).length, 2);
});

void test('sales are net of refunds and never mix currencies', () => {
  const totals = publisherTotals(
    records({
      listings: [
        listing({ agreementState: 'active', listingState: 'listed' }),
        listing({ listingState: 'withdrawn', withdrawnAt: '2026-12-02' }),
      ],
      purchases: [
        purchase({ netAllocated: '70.10', licenseId: 'license' }),
        purchase({ orderId: 'b', netAllocated: '0.20', currency: 'USD' }),
      ],
      onlineSales: [
        {
          paid: '50.00',
          currency: 'USD',
          refunds: [
            { amount: '20.00', state: 'settled' },
            { amount: '5.00', state: 'pending' },
          ],
        },
        { paid: '9', currency: 'CAD', refunds: [] },
      ],
    }),
  );
  assert.equal(totals.activeListings, 1);
  assert.equal(totals.licensesSold, 1);
  assert.deepEqual(totals.curriculumSales, [
    { currency: 'USD', amount: '70.300000' },
  ]);
  assert.deepEqual(totals.programSales, [
    { currency: 'USD', amount: '30.000000' },
    { currency: 'CAD', amount: '9.000000' },
  ]);
  assert.deepEqual(
    totalsByCurrency([
      { amount: '0.05', currency: 'USD' },
      { amount: '-0.10', currency: 'USD' },
    ]),
    [{ currency: 'USD', amount: '-0.050000' }],
  );
});

void test('the Marketplace needs curriculum or finance authority', () => {
  assert.equal(marketplaceAccess(['write_enrollment']).open, false);
  assert.equal(marketplaceAccess(['read_finance']).open, true);
  assert.equal(marketplaceAccess(['read_finance']).writeFinance, false);
  assert.equal(marketplaceAccess(['write_catalog']).readFinance, false);
  assert.equal(marketplaceAccess(['manage_organization']).propose, false);
  assert.equal(
    marketplaceAccess(['manage_organization', 'write_finance']).propose,
    true,
  );
  assert.equal(
    publisherHubPath('sales'),
    '/marketplace?section=publisher&view=sales',
  );
});
