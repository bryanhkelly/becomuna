import assert from 'node:assert/strict';
import test from 'node:test';
import {
  listingStage,
  payableStage,
  revenueShareStage,
  type ManagedListing,
  type RevenueShare,
  type SupplierPayable,
} from '../src/lib/curriculum-distribution.js';
import {
  attachableShares,
  distributionPartners,
  formatShare,
  optionalFutureInstant,
  organizationLabel,
  shareBasisPoints,
} from '../src/lib/curriculum-distribution-input.js';

const supplier = 'supplier-org';
const distributor = 'distributor-org';

function listing(overrides: Partial<ManagedListing> = {}): ManagedListing {
  return {
    listingId: 'listing',
    courseVersionId: 'course',
    title: 'Algebra I',
    revision: 2,
    supplierId: supplier,
    distributorId: distributor,
    priceId: 'price',
    currency: 'USD',
    unitAmount: '100.00',
    agreementState: 'draft',
    listingState: 'draft',
    withdrawnAt: null,
    ...overrides,
  };
}

function share(overrides: Partial<RevenueShare> = {}): RevenueShare {
  return {
    agreementId: 'share',
    relationshipId: 'relationship',
    revision: 1,
    supplierShareBps: 3000,
    decision: 'proposed',
    validFrom: '2026-12-01T00:00:00Z',
    validTo: null,
    decidedAt: null,
    supplierId: supplier,
    distributorId: distributor,
    effective: false,
    ...overrides,
  };
}

function payable(overrides: Partial<SupplierPayable> = {}): SupplierPayable {
  return {
    payableId: 'payable',
    amount: '30.00',
    state: 'pending',
    orderId: 'order',
    paymentId: 'payment',
    agreementId: 'share',
    supplierId: supplier,
    distributorId: distributor,
    courseVersionId: 'course',
    title: 'Algebra I',
    currency: 'USD',
    netCollected: '100.00',
    expectedAmount: '30.00',
    reconciliationRequired: false,
    ...overrides,
  };
}

void test('only the distributor accepts a proposed listing', () => {
  assert.equal(listingStage(listing(), distributor).canAccept, true);
  const own = listingStage(listing(), supplier);
  assert.equal(own.canAccept, false);
  assert.equal(own.label, 'Awaiting the distributor');
});

void test('either side withdraws an accepted listing once', () => {
  const active = listing({ agreementState: 'active', listingState: 'listed' });
  assert.equal(listingStage(active, supplier).canWithdraw, true);
  assert.equal(listingStage(active, distributor).label, 'Listed');
  const gone = listing({
    agreementState: 'active',
    listingState: 'withdrawn',
    withdrawnAt: '2026-12-19T00:00:00Z',
  });
  assert.equal(listingStage(gone, supplier).canWithdraw, false);
  assert.equal(listingStage(gone, supplier).label, 'Withdrawn');
});

void test('revenue share decisions follow the side', () => {
  assert.deepEqual(revenueShareStage(share(), distributor).decisions, [
    'accepted',
    'rejected',
  ]);
  assert.deepEqual(revenueShareStage(share(), supplier).decisions, [
    'withdrawn',
  ]);
  const decided = share({ decision: 'accepted', effective: true });
  assert.deepEqual(revenueShareStage(decided, distributor).decisions, []);
  assert.equal(revenueShareStage(decided, supplier).label, 'In effect');
});

void test('the distributor reviews payables; the supplier reads them', () => {
  assert.equal(payableStage(payable(), distributor).review, 'approve');
  assert.equal(payableStage(payable(), supplier).review, null);
  const refunded = payable({ state: 'approved', expectedAmount: '15.00' });
  assert.equal(payableStage(refunded, distributor).review, 'reconcile');
  const changed = payable({ expectedAmount: '15.00' });
  assert.equal(payableStage(changed, distributor).review, 'recalculate');
  const held = payable({ reconciliationRequired: true });
  assert.equal(payableStage(held, distributor).review, null);
  assert.equal(
    payableStage(payable({ state: 'paid' }), supplier).label,
    'Paid',
  );
});

void test('supplier share input is validated in basis points', () => {
  assert.equal(shareBasisPoints('30'), 3000);
  assert.equal(shareBasisPoints('12.5'), 1250);
  assert.equal(shareBasisPoints('100'), 10000);
  assert.throws(() => shareBasisPoints('100.01'));
  assert.throws(() => shareBasisPoints('-1'));
  assert.throws(() => shareBasisPoints('abc'));
  assert.equal(formatShare(1250), '12.5%');
  assert.equal(formatShare(3000), '30%');
});

void test('optional end times must be future instants', () => {
  const now = new Date('2026-12-20T00:00:00Z');
  assert.equal(optionalFutureInstant('', 'end', now), null);
  assert.throws(() => optionalFutureInstant('2026-01-01T00:00', 'end', now));
  assert.equal(
    optionalFutureInstant('2027-01-01T00:00', 'end', now),
    new Date(2027, 0, 1).toISOString(),
  );
});

void test('partners are accepted outgoing organization relationships', () => {
  const base = {
    sourceKind: 'organization',
    sourceId: supplier,
    targetKind: 'organization',
  };
  assert.deepEqual(
    distributionPartners(
      [
        { ...base, id: 'a', state: 'accepted', targetId: distributor },
        { ...base, id: 'b', state: 'proposed', targetId: distributor },
        {
          ...base,
          id: 'c',
          state: 'accepted',
          targetKind: 'network',
          targetId: 'n',
        },
        {
          ...base,
          id: 'd',
          state: 'accepted',
          sourceId: 'other',
          targetId: supplier,
        },
      ],
      supplier,
    ),
    [{ relationshipId: 'a', organizationId: distributor }],
  );
});

void test('only effective accepted shares with the distributor attach', () => {
  const ok = share({ decision: 'accepted', effective: true });
  const other = share({
    agreementId: 'x',
    distributorId: 'elsewhere',
    decision: 'accepted',
    effective: true,
  });
  assert.deepEqual(
    attachableShares([ok, share(), other], supplier, distributor),
    [ok],
  );
  assert.equal(
    organizationLabel('1234567890', new Map()),
    'Organization 12345678',
  );
  assert.equal(organizationLabel('x', new Map([['x', 'North']])), 'North');
});
