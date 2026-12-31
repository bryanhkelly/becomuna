import assert from 'node:assert/strict';
import test from 'node:test';
import { becomunaError } from '../../../../packages/sdk/src/index.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const DATABASE = 'becomuna_test_ws08';

const IDS = {
  harbor: 'f1000000-0000-4000-8000-000000000001',
  harborOperation: 'f1000000-0000-4000-8000-000000000006',
  harborDeployment: 'f1000000-0000-4000-8000-000000000010',
  offeringVersion: 'f1000000-0000-4000-8000-00000000000e',
  ada: 'f1000000-0000-4000-8000-000000000020',
  fern: 'f1000000-0000-4000-8000-000000000025',
  paidPrice: 'f8000000-0000-4000-8000-000000000001',
  freePrice: 'f8000000-0000-4000-8000-000000000002',
  paidPaymentA: 'f8000000-0000-4000-8000-000000000010',
  paidPaymentB: 'f8000000-0000-4000-8000-000000000011',
  eventA: 'f8000000-0000-4000-8000-000000000012',
  eventB: 'f8000000-0000-4000-8000-000000000013',
  refundA: 'f8000000-0000-4000-8000-000000000020',
  refundB: 'f8000000-0000-4000-8000-000000000021',
  refundC: 'f8000000-0000-4000-8000-000000000022',
  refundEventA: 'f8000000-0000-4000-8000-000000000023',
  refundEventB: 'f8000000-0000-4000-8000-000000000024',
  refundEventC: 'f8000000-0000-4000-8000-000000000025',
} as const;

function value(data: unknown, key: string): string {
  if (!data || typeof data !== 'object') {
    throw new Error(`Expected response data for ${key}.`);
  }
  const result = (data as Record<string, unknown>)[key];
  if (typeof result === 'string' || typeof result === 'number') {
    return String(result);
  }
  throw new Error(`Expected ${key} on ${JSON.stringify(data)}`);
}

void test(
  'API-E2E-10 purchase, settlement, refund, replay and free fulfillment',
  disposableRun,
  async () => {
    const api = await startDisposableApi({
      database: DATABASE,
      poolMax: 3,
    });
    const { client } = api;
    const psql = api.database.admin;
    const signIn = async (subject: string) => {
      await api.signIn(subject);
    };
    // Labelled prerequisites with no API operation yet (test-inventory.json).
    psql(`INSERT INTO prices(id, offering_version_id, currency, amount, valid_from)
       VALUES ('${IDS.paidPrice}', '${IDS.offeringVersion}', 'USD', 120, now() - interval '1 day'),
              ('${IDS.freePrice}', '${IDS.offeringVersion}', 'USD', 0, now() - interval '1 day')`);
    psql(`INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
       SELECT gen_random_uuid(),guardian_id,dependent_id,'{"purchase":true}'::jsonb,verified_by,now()
       FROM guardian_authorities
       WHERE id='f1000000-0000-4000-8000-000000000054'`);

    try {
      await signIn('guardian-a');
      const guardianPurchase = await client.POST('/api/v1/guardian-purchases', {
        body: {
          deploymentId: IDS.harborDeployment,
          priceId: IDS.paidPrice,
          beneficiaryId: IDS.ada,
          idempotencyKey: 'f8000000-0000-4000-8000-00000000002e',
        },
      });
      assert.equal(guardianPurchase.response.status, 200);
      assert.equal(
        psql(`SELECT buyer_person_id::text || '|' || beneficiary_person_id::text
           FROM purchase_orders o
           JOIN purchase_order_lines l ON l.order_id=o.id
           WHERE o.id='${value(guardianPurchase.data, 'orderId')}'`).trim(),
        'f1000000-0000-4000-8000-000000000022|f1000000-0000-4000-8000-000000000020',
      );

      await signIn('finance-a');
      const institutionalPurchase = await client.POST(
        '/api/v1/institutional-purchases',
        {
          body: {
            organizationId: IDS.harbor,
            deploymentId: IDS.harborDeployment,
            priceId: IDS.paidPrice,
            quantity: 5,
            idempotencyKey: 'f8000000-0000-4000-8000-00000000002f',
          },
        },
      );
      assert.equal(institutionalPurchase.response.status, 200);
      assert.equal(value(institutionalPurchase.data, 'quantity'), '5');
      assert.equal(
        psql(`SELECT buyer_organization_id::text || '|' ||
                  beneficiary_organization_id::text
           FROM purchase_orders o
           JOIN purchase_order_lines l ON l.order_id=o.id
           WHERE o.id='${value(institutionalPurchase.data, 'orderId')}'`).trim(),
        `${IDS.harbor}|${IDS.harbor}`,
      );

      await signIn('learner-a');
      const requestBody = {
        deploymentId: IDS.harborDeployment,
        priceId: IDS.paidPrice,
        idempotencyKey: 'purchase:learner-a-paid-030',
      };
      const [purchase, concurrentPurchase] = await Promise.all([
        client.POST('/api/v1/purchases', { body: requestBody }),
        client.POST('/api/v1/purchases', { body: requestBody }),
      ]);
      assert.equal(concurrentPurchase.response.status, 200);
      assert.equal(purchase.response.status, 200);
      assert.equal(value(purchase.data, 'currency'), 'USD');
      assert.equal(value(purchase.data, 'unitAmount'), '120.000000');
      const orderId = value(purchase.data, 'orderId');
      const lineId = value(purchase.data, 'lineId');
      assert.equal(value(concurrentPurchase.data, 'orderId'), orderId);
      assert.equal(value(concurrentPurchase.data, 'lineId'), lineId);
      assert.equal(
        psql(
          `SELECT count(*) FROM purchase_order_lines WHERE order_id='${orderId}'`,
        ).trim(),
        '1',
      );
      const replay = await client.POST('/api/v1/purchases', {
        body: requestBody,
      });
      assert.equal(replay.response.status, 200);
      assert.equal(value(replay.data, 'orderId'), orderId);
      assert.equal(value(replay.data, 'lineId'), lineId);
      const conflict = await client.POST('/api/v1/purchases', {
        body: { ...requestBody, priceId: IDS.freePrice },
      });
      assert.equal(conflict.response.status, 409);
      const invalidKey = await client.POST('/api/v1/purchases', {
        body: { ...requestBody, idempotencyKey: 'short' },
      });
      assert.equal(invalidKey.response.status, 400);

      const invoice = await client.POST('/api/v1/purchases/{orderId}/invoice', {
        params: { path: { orderId } },
      });
      assert.equal(invoice.response.status, 200);
      const invoiceId = value(invoice.data, 'invoiceId');
      assert.equal(value(invoice.data, 'total'), '120.000000');

      psql(`INSERT INTO payments(
           id, invoice_id, provider, external_id, amount, currency, state,
           settled_at, provider_account, request_key
         ) VALUES
           ('${IDS.paidPaymentA}', '${invoiceId}', 'synthetic', 'paid-a', 75, 'USD', 'settled', now(), 'ws08', 'f8000000-0000-4000-8000-000000000040'),
           ('${IDS.paidPaymentB}', '${invoiceId}', 'synthetic', 'paid-b', 45, 'USD', 'settled', now(), 'ws08', 'f8000000-0000-4000-8000-000000000041')`);
      // Settled money counts only once the provider has confirmed it.
      await signIn('finance-a');
      const unverified = await client.POST(
        '/api/v1/purchases/{orderId}/payment-allocations',
        {
          params: { path: { orderId } },
          body: {
            paymentId: IDS.paidPaymentA,
            idempotencyKey: 'f8000000-0000-4000-8000-000000000050',
          },
        },
      );
      assert.equal(unverified.response.status, 422);
      await signIn('learner-a');
      psql(`INSERT INTO payment_provider_events(
           id, provider, provider_account, external_event_id, payment_id,
           verified_at, event_kind, payload_digest, state
         ) VALUES
           ('${IDS.eventA}', 'synthetic', 'ws08', 'event-a', '${IDS.paidPaymentA}', now(), 'payment.settled', 'digest-a', 'applied'),
           ('${IDS.eventB}', 'synthetic', 'ws08', 'event-b', '${IDS.paidPaymentB}', now(), 'payment.settled', 'digest-b', 'applied')`);

      // Deliberate negative fixtures: the existing ledger must reject duplicate
      // external events and mutation of already applied financial evidence.
      psql(`DO $commerce$
         BEGIN
           BEGIN
             INSERT INTO payment_provider_events(
               id, provider, provider_account, external_event_id, payment_id,
               verified_at, event_kind, payload_digest, state
             ) VALUES (
               gen_random_uuid(), 'synthetic', 'ws08', 'event-a',
               '${IDS.paidPaymentA}', now(), 'payment.settled', 'digest-a', 'applied'
             );
             RAISE EXCEPTION 'duplicate provider event accepted';
           EXCEPTION WHEN unique_violation THEN NULL;
           END;
           BEGIN
             UPDATE payment_provider_events SET payload_digest='changed'
             WHERE id='${IDS.eventA}';
             RAISE EXCEPTION 'applied provider evidence changed';
           EXCEPTION WHEN check_violation THEN NULL;
           END;
         END $commerce$;`);
      assert.equal(
        psql(`SELECT count(*) FROM payment_provider_events
           WHERE provider='synthetic' AND provider_account='ws08'
             AND external_event_id='event-a' AND payload_digest='digest-a'`).trim(),
        '1',
      );

      const unauthorized = await client.POST(
        '/api/v1/purchases/{orderId}/payment-allocations',
        {
          params: { path: { orderId } },
          body: {
            paymentId: IDS.paidPaymentA,
            idempotencyKey: 'f8000000-0000-4000-8000-000000000050',
          },
        },
      );
      assert.equal(unauthorized.response.status, 404);
      assert.equal(becomunaError(unauthorized.error)?.code, 'not_found');

      await signIn('finance-a');
      const allocationA = await client.POST(
        '/api/v1/purchases/{orderId}/payment-allocations',
        {
          params: { path: { orderId } },
          body: {
            paymentId: IDS.paidPaymentA,
            idempotencyKey: 'f8000000-0000-4000-8000-000000000050',
          },
        },
      );
      assert.equal(allocationA.response.status, 200);
      assert.equal(value(allocationA.data, 'allocated'), '75.000000');
      assert.equal(value(allocationA.data, 'outstanding'), '45.000000');
      const allocationReplay = await client.POST(
        '/api/v1/purchases/{orderId}/payment-allocations',
        {
          params: { path: { orderId } },
          body: {
            paymentId: IDS.paidPaymentA,
            idempotencyKey: 'f8000000-0000-4000-8000-000000000050',
          },
        },
      );
      assert.equal(allocationReplay.response.status, 200);
      assert.equal(
        value(allocationReplay.data, 'allocationId'),
        value(allocationA.data, 'allocationId'),
      );

      // A failed fulfillment must not leave any entitlement or consume its key.
      await signIn('learner-a');
      const fulfillmentKey = 'f8000000-0000-4000-8000-000000000052';
      const premature = await client.POST(
        '/api/v1/purchases/{orderId}/paid-fulfillment',
        {
          params: { path: { orderId } },
          body: { idempotencyKey: fulfillmentKey },
        },
      );
      assert.equal(premature.response.status, 422);
      assert.equal(
        becomunaError(premature.error)?.code,
        'invalid_precondition',
      );
      assert.equal(
        psql(
          `SELECT count(*) FROM purchase_fulfillments WHERE line_id='${lineId}'`,
        ).trim(),
        '0',
      );
      await signIn('finance-a');

      const allocationB = await client.POST(
        '/api/v1/purchases/{orderId}/payment-allocations',
        {
          params: { path: { orderId } },
          body: {
            paymentId: IDS.paidPaymentB,
            idempotencyKey: 'f8000000-0000-4000-8000-000000000051',
          },
        },
      );
      assert.equal(allocationB.response.status, 200);
      assert.equal(value(allocationB.data, 'allocated'), '120.000000');
      assert.equal(value(allocationB.data, 'outstanding'), '0.000000');

      await signIn('learner-a');
      const fulfill = () =>
        client.POST('/api/v1/purchases/{orderId}/paid-fulfillment', {
          params: { path: { orderId } },
          body: { idempotencyKey: fulfillmentKey },
        });
      const [fulfilled, fulfillmentReplay] = await Promise.all([
        fulfill(),
        fulfill(),
      ]);
      assert.equal(fulfilled.response.status, 200);
      const entitlementId = value(fulfilled.data, 'entitlementId');
      assert.equal(fulfillmentReplay.response.status, 200);
      assert.equal(
        value(fulfillmentReplay.data, 'entitlementId'),
        entitlementId,
      );
      assert.equal(
        value(fulfillmentReplay.data, 'fulfillmentId'),
        value(fulfilled.data, 'fulfillmentId'),
      );
      assert.equal(
        psql(
          `SELECT count(*) FROM purchase_fulfillments WHERE line_id='${lineId}'`,
        ).trim(),
        '1',
      );
      assert.equal(
        psql(
          `SELECT state FROM purchase_order_lines WHERE id='${lineId}'`,
        ).trim(),
        'fulfilled',
      );

      psql(`INSERT INTO refunds(id,payment_id,external_id,amount,state,occurred_at)
         VALUES
          ('${IDS.refundA}','${IDS.paidPaymentA}','refund-a',20,'settled',now()),
          ('${IDS.refundB}','${IDS.paidPaymentA}','refund-b',55,'settled',now()),
          ('${IDS.refundC}','${IDS.paidPaymentB}','refund-c',45,'settled',now());
         INSERT INTO payment_provider_events(
           id,provider,provider_account,external_event_id,refund_id,
           verified_at,event_kind,payload_digest,state
         ) VALUES
          ('${IDS.refundEventA}','synthetic','ws08','refund-event-a','${IDS.refundA}',now(),'refund.settled','refund-digest-a','applied'),
          ('${IDS.refundEventB}','synthetic','ws08','refund-event-b','${IDS.refundB}',now(),'refund.settled','refund-digest-b','applied'),
          ('${IDS.refundEventC}','synthetic','ws08','refund-event-c','${IDS.refundC}',now(),'refund.settled','refund-digest-c','applied')`);
      // A settled refund on a personal purchase notifies its buyer once.
      assert.equal(
        psql(`SELECT count(*) || '|' || count(DISTINCT n.person_id) FROM notifications n
           JOIN purchase_orders po ON po.id::text=n.payload->>'orderId'
           WHERE n.payload->>'event'='purchase.refunded' AND n.person_id=po.buyer_person_id
             AND n.payload->>'refundId' IN ('${IDS.refundA}','${IDS.refundB}')`).trim(),
        '2|1',
      );
      await signIn('finance-a');
      const partialRefund = await client.POST(
        '/api/v1/purchases/{orderId}/refund-allocations',
        {
          params: { path: { orderId } },
          body: {
            refundId: IDS.refundA,
            idempotencyKey: 'f8000000-0000-4000-8000-000000000060',
          },
        },
      );
      assert.equal(partialRefund.response.status, 200);
      assert.equal(value(partialRefund.data, 'allocated'), '100.000000');
      assert.equal(value(partialRefund.data, 'outstanding'), '20.000000');
      assert.equal(
        psql(
          `SELECT state FROM entitlements WHERE id='${entitlementId}'`,
        ).trim(),
        'active',
      );

      for (const [refundId, idempotencyKey] of [
        [IDS.refundB, 'f8000000-0000-4000-8000-000000000061'],
        [IDS.refundC, 'f8000000-0000-4000-8000-000000000062'],
      ] as const) {
        const result = await client.POST(
          '/api/v1/purchases/{orderId}/refund-allocations',
          {
            params: { path: { orderId } },
            body: { refundId, idempotencyKey },
          },
        );
        assert.equal(result.response.status, 200);
      }
      assert.equal(
        psql(
          `SELECT state FROM entitlements WHERE id='${entitlementId}'`,
        ).trim(),
        'revoked',
      );
      assert.equal(
        psql(`SELECT outstanding::text FROM invoice_line_balance(
             (SELECT id FROM invoice_lines WHERE invoice_id='${invoiceId}')
           )`).trim(),
        '120.000000',
      );

      await signIn('learner-a');
      const freePurchase = await client.POST('/api/v1/purchases', {
        body: {
          deploymentId: IDS.harborDeployment,
          priceId: IDS.freePrice,
          idempotencyKey: 'f8000000-0000-4000-8000-000000000070',
        },
      });
      assert.equal(freePurchase.response.status, 200);
      const freeOrderId = value(freePurchase.data, 'orderId');
      const freeLineId = value(freePurchase.data, 'lineId');
      const freeFulfillment = await client.POST(
        '/api/v1/purchases/{orderId}/free-fulfillment',
        {
          params: { path: { orderId: freeOrderId } },
          body: {
            idempotencyKey: 'fulfill:learner-a-free-071',
          },
        },
      );
      assert.equal(freeFulfillment.response.status, 200);
      assert.equal(
        psql(`SELECT count(*) FROM invoices i
           JOIN invoice_lines l ON l.invoice_id=i.id
           JOIN financial_obligations o ON o.id=l.obligation_id
           WHERE o.reference='purchase-line:' ||
             '${freeLineId}'::text`).trim(),
        '0',
      );
      assert.equal(
        psql(`SELECT count(*) FROM entitlements e
           JOIN purchase_fulfillments f ON f.entitlement_id=e.id
           JOIN purchase_order_lines l ON l.id=f.line_id
           WHERE l.order_id='${freeOrderId}' AND e.person_id='${IDS.ada}'`).trim(),
        '1',
      );
      assert.equal(
        psql("SELECT current_setting('becomuna.actor_person_id', true)").trim(),
        '',
      );
    } finally {
      await api.close();
    }
  },
);
