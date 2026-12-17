import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PaymentProviderError,
  type PaymentProvider,
} from '../src/modules/commerce/payment-provider.js';
import {
  applyPaymentEvent,
  minorUnits,
  providerAccountLabel,
  reconcileProviderPayments,
  recoverPaidFulfillment,
  type ProviderDisputeRecord,
  type ProviderPaymentRecord,
  type ProviderPaymentRepository,
} from '../src/modules/commerce/payment-worker.js';
import type { PaymentEvent } from '../src/modules/commerce/stripe-webhook.js';

const orderId = '11111111-1111-4111-8111-111111111111';

const event: PaymentEvent = {
  provider: 'stripe',
  eventId: 'evt_unit',
  reference: 'pi_unit',
  kind: 'payment_intent.succeeded',
  liveMode: false,
  occurredAt: new Date(0).toISOString(),
  replayKey: 'r'.repeat(64),
  signalHash: 'a'.repeat(64),
  orderId,
};

function repository(overrides: Partial<ProviderPaymentRepository> = {}) {
  const recorded: ProviderPaymentRecord[] = [];
  const fulfilled: string[] = [];
  const value: ProviderPaymentRepository = {
    terms: () =>
      Promise.resolve({
        orderId,
        invoiceId: '22222222-2222-4222-8222-222222222222',
        amount: '120.000000',
        currency: 'USD',
        minorUnits: 2,
        orderState: 'accepted',
        fulfilled: false,
      }),
    record: (input) => {
      recorded.push(input);
      return Promise.resolve({
        paymentId: '33333333-3333-4333-8333-333333333333',
        allocationId: '44444444-4444-4444-8444-444444444444',
        outstanding: '0.000000',
        replayed: false,
      });
    },
    fulfill: (id) => {
      fulfilled.push(id);
      return Promise.resolve({ fulfillmentId: id, state: 'active' });
    },
    listUnfulfilled: () => Promise.resolve([]),
    refundTerms: () => Promise.resolve(undefined),
    recordRefund: () => Promise.reject(new Error('unused')),
    recordDispute: () => Promise.reject(new Error('unused')),
    recordedPayments: () => Promise.resolve(new Set<string>()),
    health: () => Promise.resolve([]),
    ...overrides,
  };
  return { value, recorded, fulfilled };
}

function provider(state: 'succeeded' | 'pending' = 'succeeded') {
  const reads: unknown[] = [];
  const value: PaymentProvider = {
    name: 'stripe',
    createCheckout: () => Promise.reject(new Error('unused')),
    readPayment: (reference, expected) => {
      reads.push({ reference, ...expected });
      return Promise.resolve({
        provider: 'stripe',
        reference,
        orderId: expected.orderId,
        amountMinor: expected.amountMinor,
        currency: expected.currency,
        state,
      });
    },
    readRefund: () => Promise.reject(new Error('unused')),
    createRefund: () => Promise.reject(new Error('unused')),
    readDispute: () => Promise.reject(new Error('unused')),
    listSucceededPayments: () => Promise.resolve([]),
  };
  return { value, reads };
}

void test('minor units are exact and refuse precision loss', () => {
  assert.equal(minorUnits('120.000000', 2), 12000);
  assert.equal(minorUnits('0.01', 2), 1);
  assert.equal(minorUnits('7', 0), 7);
  for (const bad of ['120.005', '0', '0.00', '-1', '1e3', '', '12.3.4']) {
    assert.throws(() => minorUnits(bad, 2), PaymentProviderError, bad);
  }
  assert.equal(providerAccountLabel(false), 'platform:test');
  assert.equal(providerAccountLabel(true, 'acct_1'), 'acct_1:live');
});

void test('verified payment is read back, recorded with order terms and fulfilled', async () => {
  const repo = repository();
  const stripe = provider();
  const outcome = await applyPaymentEvent(
    {
      repository: repo.value,
      provider: stripe.value,
      account: 'platform:test',
    },
    event,
  );
  assert.equal(outcome, 'recorded');
  assert.deepEqual(stripe.reads, [
    { reference: 'pi_unit', orderId, amountMinor: 12000, currency: 'usd' },
  ]);
  assert.equal(repo.recorded[0]?.amount, '120.000000');
  assert.equal(repo.recorded[0]?.payloadDigest, event.signalHash);
  assert.deepEqual(repo.fulfilled, [orderId]);
});

void test('unrelated, unmatched, pending and conflicting events have no effect', async () => {
  const base = { provider: provider().value, account: 'platform:test' };
  const ignored = repository();
  assert.equal(
    await applyPaymentEvent(
      { ...base, repository: ignored.value },
      { ...event, kind: 'payment_intent.payment_failed' },
    ),
    'ignored',
  );
  const withoutOrder: PaymentEvent = { ...event };
  delete withoutOrder.orderId;
  assert.equal(
    await applyPaymentEvent(
      { ...base, repository: ignored.value },
      withoutOrder,
    ),
    'ignored',
  );
  const unmatched = repository({ terms: () => Promise.resolve(undefined) });
  assert.equal(
    await applyPaymentEvent({ ...base, repository: unmatched.value }, event),
    'unmatched',
  );
  const pending = repository();
  assert.equal(
    await applyPaymentEvent(
      {
        ...base,
        provider: provider('pending').value,
        repository: pending.value,
      },
      event,
    ),
    'ignored',
  );
  const conflict = repository({
    record: () =>
      Promise.reject(Object.assign(new Error('x'), { code: '23505' })),
  });
  assert.equal(
    await applyPaymentEvent({ ...base, repository: conflict.value }, event),
    'conflict',
  );
  assert.deepEqual(
    [ignored, unmatched, pending].map((repo) => repo.recorded.length),
    [0, 0, 0],
  );
});

void test('fulfillment failure keeps the recorded payment and recovery retries', async () => {
  const failures: string[] = [];
  const repo = repository({
    fulfill: () => Promise.reject(new Error('outage')),
    listUnfulfilled: () => Promise.resolve([orderId]),
  });
  const outcome = await applyPaymentEvent(
    {
      repository: repo.value,
      provider: provider().value,
      account: 'platform:test',
      onFulfillmentError: (id) => failures.push(id),
    },
    event,
  );
  assert.equal(outcome, 'recorded');
  assert.equal(repo.recorded.length, 1);
  assert.deepEqual(failures, [orderId]);
  assert.deepEqual(await recoverPaidFulfillment(repo.value), {
    fulfilled: [],
    failed: [orderId],
  });
});

void test('refund event is read back against the requested refund and recorded', async () => {
  const refundId = '55555555-5555-4555-8555-555555555555';
  const records: unknown[] = [];
  const reads: unknown[] = [];
  const repo = repository({
    refundTerms: () =>
      Promise.resolve({
        refundId,
        paymentReference: 'pi_unit',
        provider: 'stripe',
        account: 'platform:test',
        amount: '40.000000',
        currency: 'USD',
        minorUnits: 2,
        state: 'pending',
      }),
    recordRefund: (input) => {
      records.push(input);
      return Promise.resolve({ state: input.state, replayed: false });
    },
  });
  const stripe = provider();
  stripe.value.readRefund = (reference, expected) => {
    reads.push({ reference, ...expected });
    return Promise.resolve({
      provider: 'stripe',
      reference,
      refundId: expected.refundId,
      paymentReference: expected.paymentReference,
      amountMinor: expected.amountMinor,
      currency: expected.currency,
      state: 'succeeded',
    });
  };
  const outcome = await applyPaymentEvent(
    {
      repository: repo.value,
      provider: stripe.value,
      account: 'platform:test',
    },
    {
      ...event,
      kind: 'refund.updated',
      reference: 're_unit',
      refundId,
    },
  );
  assert.equal(outcome, 'recorded');
  assert.deepEqual(reads, [
    {
      reference: 're_unit',
      refundId,
      paymentReference: 'pi_unit',
      amountMinor: 4000,
      currency: 'usd',
    },
  ]);
  assert.equal((records[0] as { state: string }).state, 'settled');
  const foreign = await applyPaymentEvent(
    { repository: repo.value, provider: stripe.value, account: 'acct_x:test' },
    { ...event, kind: 'refund.updated', reference: 're_unit', refundId },
  );
  assert.equal(foreign, 'unmatched');
});

void test('dispute event records the provider readback and never fulfills', async () => {
  const disputes: ProviderDisputeRecord[] = [];
  const repo = repository({
    recordDispute: (input) => {
      disputes.push(input);
      return Promise.resolve({
        disputeId: '55555555-5555-4555-8555-555555555555',
        state: input.state,
        replayed: false,
      });
    },
  });
  const pay = provider();
  pay.value.readDispute = (reference) =>
    Promise.resolve({
      provider: 'stripe',
      reference,
      paymentReference: 'pi_unit',
      amountMinor: 12000,
      currency: 'usd',
      reason: 'fraudulent',
      state: 'needs_response',
      evidenceDueBy: '2027-01-20T00:00:00.000Z',
    });
  const dispute: PaymentEvent = {
    ...event,
    eventId: 'evt_dispute',
    kind: 'charge.dispute.created',
    reference: 'du_unit',
  };
  const context = {
    repository: repo.value,
    provider: pay.value,
    account: 'platform:test',
  };
  assert.equal(await applyPaymentEvent(context, dispute), 'recorded');
  assert.deepEqual(disputes, [
    {
      provider: 'stripe',
      account: 'platform:test',
      eventId: 'evt_dispute',
      payloadDigest: 'a'.repeat(64),
      paymentReference: 'pi_unit',
      disputeReference: 'du_unit',
      amountMinor: 12000,
      currency: 'USD',
      reason: 'fraudulent',
      state: 'needs_response',
      evidenceDueBy: '2027-01-20T00:00:00.000Z',
    },
  ]);
  assert.deepEqual(repo.fulfilled, []);
  assert.deepEqual(repo.recorded, []);

  const unmatched = repository({
    recordDispute: () =>
      Promise.reject(Object.assign(new Error('missing'), { code: 'P0002' })),
  });
  assert.equal(
    await applyPaymentEvent(
      { ...context, repository: unmatched.value },
      dispute,
    ),
    'unmatched',
  );
  const conflict = repository({
    recordDispute: () =>
      Promise.reject(Object.assign(new Error('terms'), { code: '23514' })),
  });
  assert.equal(
    await applyPaymentEvent(
      { ...context, repository: conflict.value },
      dispute,
    ),
    'conflict',
  );
});

void test('reconciliation records missed payments once and reports conditions', async () => {
  const repo = repository({
    recordedPayments: (references) =>
      Promise.resolve(new Set(references.filter((r) => r === 'pi_known'))),
    health: () =>
      Promise.resolve([
        { signal: 'unallocated_payment', count: 1, oldestAt: null },
      ]),
  });
  const pay = provider();
  pay.value.listSucceededPayments = () =>
    Promise.resolve([
      { reference: 'pi_known', orderId },
      { reference: 'pi_missed', orderId },
    ]);
  const report = await reconcileProviderPayments(
    { repository: repo.value, provider: pay.value, account: 'platform:test' },
    { sinceSeconds: 0 },
  );
  assert.equal(report.checked, 2);
  assert.deepEqual(report.recovered, ['pi_missed']);
  assert.deepEqual(report.unresolved, []);
  assert.equal(repo.recorded.length, 1);
  assert.equal(repo.recorded[0]?.eventId, 'reconcile_pi_missed');
  assert.equal(repo.recorded[0]?.paymentReference, 'pi_missed');
  assert.deepEqual(repo.fulfilled, [orderId]);
  assert.equal(report.alert, true);

  const quiet = await reconcileProviderPayments(
    {
      repository: repository({
        recordedPayments: () => Promise.resolve(new Set(['pi_known'])),
      }).value,
      provider: {
        ...pay.value,
        listSucceededPayments: () =>
          Promise.resolve([{ reference: 'pi_known', orderId }]),
      },
      account: 'platform:test',
    },
    { sinceSeconds: 0 },
  );
  assert.equal(quiet.alert, false);

  const refused = await reconcileProviderPayments(
    {
      repository: repository({ terms: () => Promise.resolve(undefined) }).value,
      provider: pay.value,
      account: 'platform:test',
    },
    { sinceSeconds: 0 },
  );
  assert.deepEqual(refused.unresolved, [
    { reference: 'pi_known', outcome: 'unmatched' },
    { reference: 'pi_missed', outcome: 'unmatched' },
  ]);
  assert.equal(refused.alert, true);
});
