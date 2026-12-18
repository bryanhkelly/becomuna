import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  SellerPayoutProvider,
  SellerTransferRequest,
  TransferReversalRequest,
} from '../src/modules/commerce/payment-provider.js';
import {
  type PendingCurriculumPayout,
  type PendingTransferReversal,
  runSellerPayouts,
  type SellerPayoutRepository,
} from '../src/modules/commerce/seller-payouts.js';

const paymentId = '11111111-1111-4111-8111-111111111111';
const refundId = '22222222-2222-4222-8222-222222222222';

const sale: PendingCurriculumPayout = {
  paymentId,
  paymentReference: 'pi_sale',
  payoutAccountId: '33333333-3333-4333-8333-333333333333',
  destination: 'acct_seller',
  supplierPayoutAccountId: '44444444-4444-4444-8444-444444444444',
  supplierDestination: 'acct_supplier',
  gross: '100.000000',
  fee: '10.000000',
  supplierShare: '70.000000',
  net: '20.000000',
  currency: 'USD',
  minorUnits: 2,
};

function fixture(options: { failSupplier?: boolean } = {}) {
  const transfers: SellerTransferRequest[] = [];
  const reversals: TransferReversalRequest[] = [];
  const recorded: { item: PendingCurriculumPayout; refs: string[] }[] = [];
  const reversed: { item: PendingTransferReversal; ref: string | null }[] = [];
  let pendingSales = [sale];
  let pendingReversals: PendingTransferReversal[] = [
    {
      source: 'refund',
      sourceId: refundId,
      transferId: 'x',
      transferReference: 'tr_supplier',
      amount: '28.000000',
      currency: 'USD',
      minorUnits: 2,
      recipient: 'supplier',
    },
  ];
  const repository: SellerPayoutRepository = {
    accountsToRefresh: () => Promise.resolve([]),
    recordAccountStatus: () => Promise.resolve('active'),
    pendingTransfers: () => Promise.resolve([]),
    recordTransfer: () => Promise.resolve(),
    pendingCurriculumPayouts: () => Promise.resolve(pendingSales),
    recordCurriculumPayout(item, reference, supplierReference) {
      recorded.push({ item, refs: [reference, supplierReference] });
      pendingSales = [];
      return Promise.resolve();
    },
    pendingReversals: () => Promise.resolve(pendingReversals),
    recordReversal(item, ref) {
      reversed.push({ item, ref });
      pendingReversals = [];
      return Promise.resolve();
    },
  };
  const payouts: SellerPayoutProvider = {
    account: 'platform:test',
    feeBasisPoints: 1000,
    createAccount: () => Promise.reject(new Error('unused')),
    createOnboardingLink: () => Promise.reject(new Error('unused')),
    readAccount: () => Promise.reject(new Error('unused')),
    createTransfer(input) {
      transfers.push(input);
      if (input.recipient === 'supplier' && options.failSupplier) {
        return Promise.reject(new Error('provider unavailable'));
      }
      return Promise.resolve({
        reference: input.recipient === 'supplier' ? 'tr_supplier' : 'tr_seller',
      });
    },
    createTransferReversal(input) {
      reversals.push(input);
      return Promise.resolve({ reference: 'trr_supplier' });
    },
  };
  return { repository, payouts, transfers, reversals, recorded, reversed };
}

void test('a curriculum sale pays the seller net and the supplier share together', async () => {
  const f = fixture();
  const report = await runSellerPayouts(f.repository, f.payouts, {
    holdHours: 0,
  });
  assert.deepEqual(
    f.transfers.map((t) => [
      t.recipient ?? 'seller',
      t.destination,
      t.amountMinor,
    ]),
    [
      ['seller', 'acct_seller', 2000],
      ['supplier', 'acct_supplier', 7000],
    ],
  );
  assert.deepEqual(f.recorded[0]?.refs, ['tr_seller', 'tr_supplier']);
  assert.deepEqual(report.transfers.sent, [paymentId]);
  // The supplier's share of a later refund is reversed on its own transfer.
  assert.equal(f.reversals[0]?.recipient, 'supplier');
  assert.equal(f.reversals[0]?.refundId, refundId);
  assert.equal(f.reversals[0]?.amountMinor, 2800);
  assert.equal(f.reversed[0]?.ref, 'trr_supplier');
  assert.equal(report.alert, false);
});

void test('a failed supplier transfer records nothing and alerts', async () => {
  const f = fixture({ failSupplier: true });
  const report = await runSellerPayouts(f.repository, f.payouts, {
    holdHours: 0,
  });
  assert.equal(f.recorded.length, 0);
  assert.deepEqual(report.transfers.failed, [paymentId]);
  assert.equal(report.alert, true);
});
