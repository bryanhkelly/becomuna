import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import {
  RUNTIME_PASSWORD,
  adminPsql,
  disposableRun,
  startDisposableApi,
} from './support/disposable-api.js';
import { createDatabase } from '../../src/foundation/database.js';
import type { PaymentWebhookTarget } from '../../src/modules/commerce/payment-webhook-route.js';
import {
  createProviderPaymentRepository,
  reconcileProviderPayments,
  recoverPaidFulfillment,
  type ProviderPaymentRepository,
} from '../../src/modules/commerce/payment-worker.js';
import {
  createSellerPayoutRepository,
  runSellerPayouts,
} from '../../src/modules/commerce/seller-payouts.js';
import { createStripeProvider } from '../../src/modules/commerce/stripe.js';

const DATABASE = 'becomuna_test_ws08_checkout';
const WEBHOOK_PATH = '/api/v1/providers/stripe/webhook';
const SECRET = 'whsec_syntheticcheckoutsecret01';
const MERCHANT = 'f9000000-0000-4000-8000-000000000001';

const IDS = {
  harborDeployment: 'f1000000-0000-4000-8000-000000000010',
  offeringVersion: 'f1000000-0000-4000-8000-00000000000e',
  learner: 'f1000000-0000-4000-8000-000000000020',
  paidPrice: 'f9000000-0000-4000-8000-000000000010',
} as const;

/** Runs as a restricted login; returns the error text or '' on success. */
function restricted(url: string, sql: string): string {
  try {
    execFileSync(
      'psql',
      ['-v', 'ON_ERROR_STOP=1', '-X', '-At', '-d', url, '-c', sql],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    return '';
  } catch (error) {
    return String((error as { stderr?: unknown }).stderr ?? error);
  }
}

function count(sql: string): number {
  return Number(adminPsql(DATABASE, sql).trim());
}

/** Controlled Stripe test double: checkout sessions and payment intents. */
function stripeDouble() {
  const intents = new Map<
    string,
    { orderId: string; amount: number; status: string }
  >();
  const checkouts: URLSearchParams[] = [];
  const disputes = new Map<string, Record<string, unknown>>();
  // Stripe Connect: one connected seller account, transfers and reversals.
  const connect = {
    accounts: [] as URLSearchParams[],
    account: { payouts_enabled: false, details_submitted: false },
    transfers: [] as URLSearchParams[],
    reversals: [] as { transfer: string; body: URLSearchParams }[],
    /** Refunded on a charge at Stripe, keyed by charge id. */
    refunded: new Map<string, number>(),
  };
  const request: typeof fetch = (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    const body = init?.body as URLSearchParams | undefined;
    if (url === 'https://api.stripe.com/v1/accounts' && body) {
      connect.accounts.push(body);
      return Promise.resolve(
        Response.json({
          id: 'acct_testseller',
          metadata: {
            becomuna_organization_id: body.get(
              'metadata[becomuna_organization_id]',
            ),
          },
        }),
      );
    }
    if (url === 'https://api.stripe.com/v1/accounts/acct_testseller') {
      return Promise.resolve(
        Response.json({
          id: 'acct_testseller',
          ...connect.account,
          capabilities: {
            transfers: connect.account.payouts_enabled ? 'active' : 'inactive',
          },
        }),
      );
    }
    if (url === 'https://api.stripe.com/v1/account_links' && body) {
      return Promise.resolve(
        Response.json({
          url: 'https://connect.stripe.com/setup/e/' + body.get('account'),
        }),
      );
    }
    // Transfers already sent for a sale, looked up before sending one.
    const group = /\/v1\/transfers\?transfer_group=([A-Za-z0-9_]+)&/.exec(url);
    if (group?.[1] && !body) {
      return Promise.resolve(
        Response.json({
          data: connect.transfers.flatMap((sent, index) =>
            sent.get('transfer_group') === group[1]
              ? [
                  {
                    id: 'tr_test_' + String(index + 1),
                    amount: Number(sent.get('amount')),
                    currency: sent.get('currency'),
                    destination: sent.get('destination'),
                    livemode: false,
                    metadata: {
                      becomuna_payment_id: sent.get(
                        'metadata[becomuna_payment_id]',
                      ),
                      ...(sent.get('metadata[becomuna_recipient]')
                        ? { becomuna_recipient: 'supplier' }
                        : {}),
                    },
                  },
                ]
              : [],
          ),
        }),
      );
    }
    const charge = /\/v1\/charges\/(ch_[A-Za-z0-9_]+)$/.exec(url);
    if (charge?.[1]) {
      const intent = intents.get('pi_' + charge[1].slice(3));
      return Promise.resolve(
        intent
          ? Response.json({
              id: charge[1],
              amount: intent.amount,
              amount_refunded: connect.refunded.get(charge[1]) ?? 0,
            })
          : new Response('{}', { status: 404 }),
      );
    }
    if (url === 'https://api.stripe.com/v1/transfers' && body) {
      connect.transfers.push(body);
      return Promise.resolve(
        Response.json({
          id: 'tr_test_' + connect.transfers.length,
          amount: Number(body.get('amount')),
          currency: body.get('currency'),
          destination: body.get('destination'),
          livemode: false,
        }),
      );
    }
    const reversalOf = /\/transfers\/(tr_[A-Za-z0-9_]+)\/reversals$/.exec(url);
    if (reversalOf?.[1] && body) {
      connect.reversals.push({ transfer: reversalOf[1], body });
      return Promise.resolve(
        Response.json({
          id: 'trr_test_' + connect.reversals.length,
          amount: Number(body.get('amount')),
          transfer: reversalOf[1],
        }),
      );
    }
    const disputeReference = url.split('/disputes/')[1];
    if (disputeReference) {
      const dispute = disputes.get(disputeReference);
      return Promise.resolve(
        dispute
          ? Response.json({ id: disputeReference, livemode: false, ...dispute })
          : new Response('{}', { status: 404 }),
      );
    }
    if (url === 'https://api.stripe.com/v1/checkout/sessions') {
      const body = init?.body as URLSearchParams;
      checkouts.push(body);
      const orderId = body.get('client_reference_id') ?? '';
      return Promise.resolve(
        Response.json({
          id: 'cs_test_' + orderId.replaceAll('-', ''),
          livemode: false,
          url:
            'https://checkout.stripe.com/c/pay/cs_test_' + orderId.slice(0, 8),
          client_reference_id: orderId,
          amount_total: Number(
            body.get('line_items[0][price_data][unit_amount]'),
          ),
          currency: body.get('line_items[0][price_data][currency]'),
        }),
      );
    }
    if (url.includes('/payment_intents?')) {
      return Promise.resolve(
        Response.json({
          has_more: false,
          data: [...intents].map(([id, intent]) => ({
            id,
            status: intent.status,
            metadata: { becomuna_order_id: intent.orderId },
          })),
        }),
      );
    }
    const reference = url.split('/payment_intents/')[1];
    const intent = reference ? intents.get(reference) : undefined;
    if (!intent || !reference) {
      return Promise.resolve(new Response('{}', { status: 404 }));
    }
    return Promise.resolve(
      Response.json({
        id: reference,
        amount: intent.amount,
        amount_received: intent.status === 'succeeded' ? intent.amount : 0,
        livemode: false,
        currency: 'usd',
        status: intent.status,
        latest_charge: 'ch_' + reference.slice(3),
        metadata: { becomuna_order_id: intent.orderId },
      }),
    );
  };
  return { intents, checkouts, disputes, connect, request };
}

function signedEvent(
  eventId: string,
  reference: string,
  orderId: string,
  type = 'payment_intent.succeeded',
) {
  const payload = JSON.stringify({
    id: eventId,
    type,
    livemode: false,
    created: Math.floor(Date.now() / 1000) - 5,
    data: {
      object: {
        id: reference,
        object: 'payment_intent',
        metadata: { becomuna_order_id: orderId },
      },
    },
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', SECRET)
    .update(timestamp + '.')
    .update(payload)
    .digest('hex');
  return {
    payload,
    headers: {
      'content-type': 'application/json',
      'stripe-signature': `t=${timestamp},v1=${signature}`,
    },
  };
}

void test(
  'WS-COMMERCE hosted checkout records one verified payment and recovers fulfillment',
  disposableRun,
  async () => {
    const stripe = stripeDouble();
    let failFulfillment = false;
    const built: {
      worker?: {
        url: string;
        database: ReturnType<typeof createDatabase>;
        repository: ProviderPaymentRepository;
        provider: ReturnType<typeof createStripeProvider>;
      };
    } = {};
    const api = await startDisposableApi({
      database: DATABASE,
      poolMax: 3,
      app: (disposable) => {
        // The payment worker has its own restricted login.
        disposable.admin(
          `DO $$ BEGIN
             CREATE ROLE becomuna_payment_worker_runtime LOGIN PASSWORD '${RUNTIME_PASSWORD}'
               NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
           EXCEPTION WHEN duplicate_object THEN
             ALTER ROLE becomuna_payment_worker_runtime PASSWORD '${RUNTIME_PASSWORD}';
           END $$;
           GRANT becomuna_payment_worker TO becomuna_payment_worker_runtime;
           GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_payment_worker_runtime;`,
        );
        // Labelled prerequisite: offering prices have no API operation yet.
        disposable.admin(
          `INSERT INTO prices(id, offering_version_id, currency, amount, valid_from)
           VALUES ('${IDS.paidPrice}', '${IDS.offeringVersion}', 'USD', 120, now() - interval '1 day')`,
        );
        const workerUrl = new URL(disposable.runtimeUrl);
        workerUrl.username = 'becomuna_payment_worker_runtime';
        workerUrl.password = RUNTIME_PASSWORD;
        const workerDatabase = createDatabase({
          connectionString: workerUrl.toString(),
          runtimeRole: 'becomuna_payment_worker_runtime',
          appRole: 'becomuna_payment_worker',
          databaseName: DATABASE,
          poolMax: 3,
        });
        const provider = createStripeProvider(
          {
            apiKey: 'sk_test_synthetic',
            successUrl: 'https://learn.example.test/purchases/complete',
            cancelUrl: 'https://learn.example.test/purchases/cancelled',
            connect: {
              returnUrl: 'https://learn.example.test/finance/payouts',
              feeBasisPoints: 1000,
            },
          },
          stripe.request,
        );
        const repository = createProviderPaymentRepository(workerDatabase, {
          provider: 'stripe',
          account: 'platform:test',
        });
        built.worker = {
          url: workerUrl.toString(),
          database: workerDatabase,
          repository,
          provider,
        };
        const observed: ProviderPaymentRepository = {
          ...repository,
          fulfill(orderId) {
            if (failFulfillment) {
              return Promise.reject(new Error('synthetic fulfillment outage'));
            }
            return repository.fulfill(orderId);
          },
        };
        const webhookTarget: PaymentWebhookTarget = {
          secret: SECRET,
          scope: { organizationId: MERCHANT, liveMode: false },
          context: { repository: observed, provider, account: 'platform:test' },
        };
        return {
          paymentProvider: provider,
          paymentWebhookTarget: webhookTarget,
        };
      },
    });
    const worker = built.worker;
    assert.ok(worker);
    const {
      url: workerUrl,
      database: workerDatabase,
      repository,
      provider,
    } = worker;
    const { app, client } = api;
    const runtimeUrl = api.database.runtimeUrl;
    const signIn = async (subject: string) => {
      await api.signIn(subject);
    };
    const purchase = async (key: string) => {
      const submitted = await client.POST('/api/v1/purchases', {
        body: {
          deploymentId: IDS.harborDeployment,
          priceId: IDS.paidPrice,
          idempotencyKey: key,
        },
      });
      assert.equal(submitted.response.status, 200);
      return submitted.data?.orderId ?? '';
    };
    const deliver = (event: ReturnType<typeof signedEvent>) =>
      app.inject({
        method: 'POST',
        url: WEBHOOK_PATH,
        headers: event.headers,
        payload: event.payload,
      });

    try {
      await signIn('learner-a');
      const orderId = await purchase('checkout:learner-a-001');

      // Checkout opens a hosted page for the exact invoice total.
      const checkout = await client.POST(
        '/api/v1/purchases/{orderId}/checkout',
        {
          params: { path: { orderId } },
        },
      );
      assert.equal(checkout.response.status, 200);
      assert.equal(checkout.data?.total, '120.000000');
      assert.equal(checkout.data?.currency, 'USD');
      assert.match(
        checkout.data?.checkoutUrl ?? '',
        /^https:\/\/checkout\.stripe\.com\//,
      );
      const sent = stripe.checkouts[0];
      assert.equal(
        sent?.get('line_items[0][price_data][unit_amount]'),
        '12000',
      );
      assert.equal(
        new URL(sent?.get('success_url') ?? '').searchParams.get('order'),
        orderId,
      );
      const reopened = await client.POST(
        '/api/v1/purchases/{orderId}/checkout',
        {
          params: { path: { orderId } },
        },
      );
      assert.equal(reopened.response.status, 200);
      assert.equal(reopened.data?.invoiceId, checkout.data?.invoiceId);
      assert.equal(
        count(
          `SELECT count(*) FROM invoice_lines l
           JOIN financial_obligations o ON o.id=l.obligation_id
           JOIN purchase_order_lines pl ON o.reference='purchase-line:'||pl.id::text
           WHERE pl.order_id='${orderId}'`,
        ),
        1,
      );

      // Another person cannot open checkout for the learner's order.
      await signIn('guardian-a');
      const foreign = await client.POST(
        '/api/v1/purchases/{orderId}/checkout',
        {
          params: { path: { orderId } },
        },
      );
      assert.equal(foreign.response.status, 404);
      await signIn('learner-a');

      // A forged signature has no financial effect.
      stripe.intents.set('pi_test_checkout_a', {
        orderId,
        amount: 12000,
        status: 'succeeded',
      });
      const event = signedEvent(
        'evt_test_checkout_a',
        'pi_test_checkout_a',
        orderId,
      );
      const tampered = await app.inject({
        method: 'POST',
        url: WEBHOOK_PATH,
        headers: event.headers,
        payload: event.payload.replace(
          'payment_intent.succeeded',
          'payment_intent.canceled',
        ),
      });
      assert.equal(tampered.statusCode, 401);
      assert.equal(
        count(`SELECT count(*) FROM payments WHERE provider='stripe'`),
        0,
      );

      // One verified event settles, allocates and fulfills.
      const accepted = await deliver(event);
      assert.equal(accepted.statusCode, 204);
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT p.state || '|' || p.amount || '|' || p.provider_account || '|' || e.state || '|' || e.event_kind
           FROM payments p JOIN payment_provider_events e ON e.payment_id=p.id
           WHERE p.external_id='pi_test_checkout_a'`,
        ).trim(),
        'settled|120.000000|platform:test|applied|payment.settled',
      );
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT o.state || '|' || l.state || '|' || e.state || '|' || e.person_id
           FROM purchase_orders o JOIN purchase_order_lines l ON l.order_id=o.id
           JOIN purchase_fulfillments f ON f.line_id=l.id
           JOIN entitlements e ON e.id=f.entitlement_id WHERE o.id='${orderId}'`,
        ).trim(),
        `completed|fulfilled|active|${IDS.learner}`,
      );
      // The buyer is told in the product; the payload carries ids only.
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT n.kind || '|' || (n.payload->>'event') || '|' || (n.payload->>'orderId') || '|' || (n.payload ? 'amount')
           FROM notifications n WHERE n.person_id='${IDS.learner}' AND n.payload->>'event'='purchase.fulfilled'`,
        ).trim(),
        `workflow|purchase.fulfilled|${orderId}|false`,
      );

      // Duplicate and parallel deliveries change nothing.
      const replays = await Promise.all([
        deliver(event),
        deliver(event),
        deliver(event),
      ]);
      assert.deepEqual(
        replays.map((reply) => reply.statusCode),
        [204, 204, 204],
      );
      // A different event about the same payment adds evidence, not money.
      const second = await deliver(
        signedEvent('evt_test_checkout_a2', 'pi_test_checkout_a', orderId),
      );
      assert.equal(second.statusCode, 204);
      assert.equal(
        count(`SELECT count(*) FROM payments WHERE provider='stripe'`),
        1,
      );
      assert.equal(
        count(
          `SELECT count(*) FROM payment_provider_events WHERE provider='stripe'`,
        ),
        2,
      );
      assert.equal(
        count(
          `SELECT count(*) FROM payment_line_allocations x
           JOIN payments p ON p.id=x.payment_id WHERE p.provider='stripe'`,
        ),
        1,
      );
      assert.equal(
        count(
          `SELECT count(*) FROM purchase_fulfillments f
           JOIN purchase_order_lines l ON l.id=f.line_id WHERE l.order_id='${orderId}'`,
        ),
        1,
      );

      // A chargeback is recorded from the provider readback against the
      // settled payment; it never changes the order, allocation or access.
      stripe.disputes.set('du_test_checkout_a', {
        amount: 12000,
        currency: 'usd',
        payment_intent: 'pi_test_checkout_a',
        reason: 'fraudulent',
        status: 'needs_response',
        evidence_details: { due_by: Math.floor(Date.now() / 1000) + 86400 },
      });
      const opened = signedEvent(
        'evt_test_dispute_a1',
        'du_test_checkout_a',
        orderId,
        'charge.dispute.created',
      );
      assert.equal((await deliver(opened)).statusCode, 204);
      assert.equal((await deliver(opened)).statusCode, 204);
      stripe.disputes.set('du_test_checkout_a', {
        amount: 12000,
        currency: 'usd',
        payment_intent: 'pi_test_checkout_a',
        reason: 'fraudulent',
        status: 'lost',
        evidence_details: null,
      });
      assert.equal(
        (
          await deliver(
            signedEvent(
              'evt_test_dispute_a2',
              'du_test_checkout_a',
              orderId,
              'charge.dispute.closed',
            ),
          )
        ).statusCode,
        204,
      );
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT d.state || '|' || d.amount || '|' || d.currency || '|' || (d.closed_at IS NOT NULL)
             || '|' || (SELECT count(*) FROM payment_provider_events e WHERE e.event_kind LIKE 'dispute.%')
           FROM payment_disputes d JOIN payments p ON p.id=d.payment_id
           WHERE p.external_id='pi_test_checkout_a'`,
        ).trim(),
        'lost|120.000000|USD|true|2',
      );
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT o.state || '|' || e.state FROM purchase_orders o
           JOIN purchase_order_lines l ON l.order_id=o.id
           JOIN purchase_fulfillments f ON f.line_id=l.id
           JOIN entitlements e ON e.id=f.entitlement_id WHERE o.id='${orderId}'`,
        ).trim(),
        'completed|active',
      );
      // A dispute larger than the payment, or for an unknown payment, is refused.
      stripe.disputes.set('du_test_checkout_x', {
        amount: 12001,
        currency: 'usd',
        payment_intent: 'pi_test_checkout_a',
        reason: 'general',
        status: 'needs_response',
      });
      stripe.disputes.set('du_test_checkout_y', {
        amount: 100,
        currency: 'usd',
        payment_intent: 'pi_test_unknown',
        reason: 'general',
        status: 'needs_response',
      });
      for (const reference of ['du_test_checkout_x', 'du_test_checkout_y']) {
        const refused = await deliver(
          signedEvent(
            'evt_' + reference,
            reference,
            orderId,
            'charge.dispute.created',
          ),
        );
        assert.equal(refused.statusCode, 409);
      }
      assert.equal(count(`SELECT count(*) FROM payment_disputes`), 1);
      // The buyer has no finance authority over the seller and sees nothing.
      const seller = adminPsql(
        DATABASE,
        `SELECT seller_organization_id FROM purchase_orders WHERE id='${orderId}'`,
      ).trim();
      const hidden = await client.GET(
        '/api/v1/organizations/{organizationId}/purchase-disputes',
        { params: { path: { organizationId: seller } } },
      );
      assert.equal(hidden.response.status, 200);
      assert.deepEqual(hidden.data?.items, []);

      // A provider readback that disagrees with the order is never recorded.
      const mismatchOrder = await purchase('checkout:learner-a-002');
      const mismatchCheckout = await client.POST(
        '/api/v1/purchases/{orderId}/checkout',
        { params: { path: { orderId: mismatchOrder } } },
      );
      assert.equal(mismatchCheckout.response.status, 200);
      stripe.intents.set('pi_test_checkout_b', {
        orderId: mismatchOrder,
        amount: 100,
        status: 'succeeded',
      });
      const mismatch = await deliver(
        signedEvent('evt_test_checkout_b', 'pi_test_checkout_b', mismatchOrder),
      );
      assert.equal(mismatch.statusCode, 503);
      assert.equal(
        count(
          `SELECT count(*) FROM payments WHERE external_id='pi_test_checkout_b'`,
        ),
        0,
      );

      // Payment succeeds while fulfillment is down; recovery completes it once.
      const recoveryOrder = await purchase('checkout:learner-a-003');
      const recoveryCheckout = await client.POST(
        '/api/v1/purchases/{orderId}/checkout',
        { params: { path: { orderId: recoveryOrder } } },
      );
      assert.equal(recoveryCheckout.response.status, 200);
      stripe.intents.set('pi_test_checkout_c', {
        orderId: recoveryOrder,
        amount: 12000,
        status: 'succeeded',
      });
      failFulfillment = true;
      const deferred = await deliver(
        signedEvent('evt_test_checkout_c', 'pi_test_checkout_c', recoveryOrder),
      );
      assert.equal(deferred.statusCode, 204);
      failFulfillment = false;
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT state FROM purchase_orders WHERE id='${recoveryOrder}'`,
        ).trim(),
        'accepted',
      );
      assert.deepEqual(await repository.listUnfulfilled(20), [recoveryOrder]);
      const recovered = await recoverPaidFulfillment(repository, 20);
      assert.deepEqual(recovered, { fulfilled: [recoveryOrder], failed: [] });
      assert.deepEqual(await recoverPaidFulfillment(repository, 20), {
        fulfilled: [],
        failed: [],
      });
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT state FROM purchase_orders WHERE id='${recoveryOrder}'`,
        ).trim(),
        'completed',
      );
      assert.equal(
        count(
          `SELECT count(*) FROM purchase_fulfillments f
           JOIN purchase_order_lines l ON l.id=f.line_id
           WHERE l.order_id IN ('${orderId}','${recoveryOrder}')`,
        ),
        2,
      );

      // Reconciliation: every provider payment is recorded; a refused one
      // (pi_test_checkout_b, amount mismatch) is reported, and an unresolved
      // dispute is a finance signal.
      stripe.intents.set('pi_test_checkout_a', {
        orderId,
        amount: 12000,
        status: 'succeeded',
      });
      // A paid order whose webhook never arrived.
      const missedOrder = await purchase('checkout:learner-a-004');
      assert.equal(
        (
          await client.POST('/api/v1/purchases/{orderId}/checkout', {
            params: { path: { orderId: missedOrder } },
          })
        ).response.status,
        200,
      );
      stripe.intents.set('pi_test_checkout_d', {
        orderId: missedOrder,
        amount: 12000,
        status: 'succeeded',
      });
      const reconciled = await reconcileProviderPayments(
        { repository, provider, account: 'platform:test' },
        { sinceSeconds: 0 },
      );
      assert.deepEqual(reconciled.recovered, ['pi_test_checkout_d']);
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT state FROM purchase_orders WHERE id='${missedOrder}'`,
        ).trim(),
        'completed',
      );
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT external_event_id FROM payment_provider_events e
           JOIN payments p ON p.id=e.payment_id WHERE p.external_id='pi_test_checkout_d'`,
        ).trim(),
        'reconcile_pi_test_checkout_d',
      );
      assert.deepEqual(reconciled.unresolved, [
        { reference: 'pi_test_checkout_b', outcome: 'error' },
      ]);
      assert.deepEqual(
        reconciled.signals.map((signal) => signal.signal),
        [],
      );
      assert.equal(reconciled.alert, true);
      const again = await reconcileProviderPayments(
        { repository, provider, account: 'platform:test' },
        { sinceSeconds: 0 },
      );
      assert.deepEqual(again.recovered, []);
      assert.equal(
        count(
          `SELECT count(*) FROM payments WHERE external_id='pi_test_checkout_d'`,
        ),
        1,
      );
      // Signals come from the ledger: an open dispute needs a response.
      stripe.disputes.set('du_test_checkout_d', {
        amount: 5000,
        currency: 'usd',
        payment_intent: 'pi_test_checkout_d',
        reason: 'product_unacceptable',
        status: 'needs_response',
        evidence_details: { due_by: Math.floor(Date.now() / 1000) + 86400 },
      });
      assert.equal(
        (
          await deliver(
            signedEvent(
              'evt_test_dispute_d1',
              'du_test_checkout_d',
              missedOrder,
              'charge.dispute.created',
            ),
          )
        ).statusCode,
        204,
      );
      assert.deepEqual(
        (await repository.health()).map(({ signal, count }) => ({
          signal,
          count,
        })),
        [{ signal: 'dispute_needs_response', count: 1 }],
      );
      assert.match(
        restricted(
          runtimeUrl,
          `SET ROLE becomuna_app; SELECT * FROM becomuna_auth.provider_payment_health('stripe','platform:test')`,
        ),
        /permission denied/,
      );

      // Seat check: with every Harbor Class at capacity the price list says
      // so and checkout refuses before an invoice or payment page exists.
      const pricesOpen = await client.GET(
        '/api/v1/deployments/{deploymentId}/prices',
        { params: { path: { deploymentId: IDS.harborDeployment } } },
      );
      assert.equal(pricesOpen.data?.seatsAvailable, true);
      adminPsql(
        DATABASE,
        `UPDATE classes SET capacity = 1 WHERE deployment_id = '${IDS.harborDeployment}'`,
      );
      const pricesFull = await client.GET(
        '/api/v1/deployments/{deploymentId}/prices',
        { params: { path: { deploymentId: IDS.harborDeployment } } },
      );
      assert.equal(pricesFull.data?.seatsAvailable, false);
      const fullOrder = await purchase('checkout:learner-a-full');
      const invoicesBefore = count('SELECT count(*) FROM invoices');
      const fullCheckout = await client.POST(
        '/api/v1/purchases/{orderId}/checkout',
        { params: { path: { orderId: fullOrder } } },
      );
      assert.equal(fullCheckout.response.status, 409);
      assert.equal(count('SELECT count(*) FROM invoices'), invoicesBefore);
      adminPsql(
        DATABASE,
        `UPDATE classes SET capacity = NULL WHERE deployment_id = '${IDS.harborDeployment}'`,
      );

      assert.match(
        restricted(
          runtimeUrl,
          `SET ROLE becomuna_app; SELECT becomuna_auth.deployment_open_seat('${IDS.harborDeployment}')`,
        ),
        /permission denied/,
      );

      // Seller payouts. Only finance opens the seller's connected account,
      // once; the worker transfers the net of the settled, fulfilled and
      // undisputed sale after the hold and reverses the seller share of a
      // later refund.
      const sellerOrg = adminPsql(
        DATABASE,
        `SELECT seller_organization_id FROM purchase_orders WHERE id='${recoveryOrder}'`,
      ).trim();
      const payoutPath = { params: { path: { organizationId: sellerOrg } } };
      const learnerPayouts = await client.GET(
        '/api/v1/organizations/{organizationId}/payout-account',
        payoutPath,
      );
      assert.deepEqual(learnerPayouts.data, { available: true, account: null });
      assert.equal(
        (
          await client.POST(
            '/api/v1/organizations/{organizationId}/payout-account/onboarding',
            payoutPath,
          )
        ).response.status,
        404,
      );
      assert.equal(stripe.connect.accounts.length, 0);
      await signIn('finance-a');
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const onboarding = await client.POST(
          '/api/v1/organizations/{organizationId}/payout-account/onboarding',
          payoutPath,
        );
        assert.equal(onboarding.response.status, 200);
        assert.equal(
          onboarding.data?.onboardingUrl,
          'https://connect.stripe.com/setup/e/acct_testseller',
        );
      }
      assert.equal(stripe.connect.accounts.length, 1);
      const payoutAccount = await client.GET(
        '/api/v1/organizations/{organizationId}/payout-account',
        payoutPath,
      );
      assert.equal(payoutAccount.data?.account?.state, 'onboarding');
      assert.equal(payoutAccount.data?.account?.feeBasisPoints, 1000);
      const payoutProvider = provider.payouts;
      assert.ok(payoutProvider);
      const payoutRepository = createSellerPayoutRepository(workerDatabase, {
        provider: 'stripe',
        account: 'platform:test',
      });
      // Onboarding incomplete: nothing is transferred.
      const notReady = await runSellerPayouts(
        payoutRepository,
        payoutProvider,
        { holdHours: 0 },
      );
      assert.equal(notReady.transfers.sent.length, 0);
      stripe.connect.account = {
        payouts_enabled: true,
        details_submitted: true,
      };
      // Within the hold: the account becomes active, still no transfer.
      const held = await runSellerPayouts(payoutRepository, payoutProvider, {
        holdHours: 24,
      });
      assert.equal(held.accounts.refreshed, 1);
      assert.equal(held.transfers.sent.length, 0);
      const recoveryPayment = adminPsql(
        DATABASE,
        `SELECT id FROM payments WHERE external_id='pi_test_checkout_c'`,
      ).trim();
      const paid = await runSellerPayouts(payoutRepository, payoutProvider, {
        holdHours: 0,
      });
      assert.equal(paid.alert, false);
      assert.ok(paid.transfers.sent.includes(recoveryPayment));
      // A payment lost in full to a dispute has nothing to transfer, and an
      // open dispute holds the transfer.
      for (const disputed of ['pi_test_checkout_a', 'pi_test_checkout_d']) {
        assert.equal(
          count(
            `SELECT count(*) FROM seller_transfers t JOIN payments p ON p.id=t.payment_id
             WHERE p.external_id='${disputed}'`,
          ),
          0,
        );
      }
      const sentTransfer = stripe.connect.transfers.find(
        (form) => form.get('transfer_group') === 'pi_test_checkout_c',
      );
      assert.equal(sentTransfer?.get('amount'), '10800');
      assert.equal(sentTransfer?.get('destination'), 'acct_testseller');
      assert.equal(
        sentTransfer?.get('source_transaction'),
        'ch_test_checkout_c',
      );
      const repeated = await runSellerPayouts(
        payoutRepository,
        payoutProvider,
        {
          holdHours: 0,
        },
      );
      assert.deepEqual(repeated.transfers, { sent: [], failed: [] });
      adminPsql(
        DATABASE,
        `INSERT INTO refunds(id,payment_id,external_id,amount,state,occurred_at)
         VALUES (gen_random_uuid(),'${recoveryPayment}','re_test_partial',60,'settled',now())`,
      );
      const reversed = await runSellerPayouts(
        payoutRepository,
        payoutProvider,
        { holdHours: 0 },
      );
      assert.equal(reversed.reversals.sent.length, 1);
      assert.equal(stripe.connect.reversals[0]?.body.get('amount'), '5400');
      const statement = await client.GET(
        '/api/v1/organizations/{organizationId}/seller-transfers',
        payoutPath,
      );
      const line = statement.data?.items.find(
        (item) => item.paymentReference === 'pi_test_checkout_c',
      );
      assert.equal(line?.orderId, recoveryOrder);
      assert.equal(Number(line?.gross), 120);
      assert.equal(Number(line?.fee), 12);
      assert.equal(Number(line?.net), 108);
      assert.equal(Number(line?.reversed), 54);
      // A won dispute releases the held transfer.
      adminPsql(
        DATABASE,
        `UPDATE payment_disputes SET state='won', closed_at=now()
         WHERE external_id='du_test_checkout_d'`,
      );
      const released = await runSellerPayouts(
        payoutRepository,
        payoutProvider,
        { holdHours: 0 },
      );
      assert.equal(released.transfers.sent.length, 1);
      assert.equal(
        count(
          `SELECT count(*) FROM seller_transfers t JOIN payments p ON p.id=t.payment_id
           WHERE p.external_id='pi_test_checkout_d'`,
        ),
        1,
      );
      // A dispute lost after the transfer takes back the seller share,
      // never more than what remains of the transfer.
      adminPsql(
        DATABASE,
        `INSERT INTO payment_disputes(id,payment_id,provider,provider_account,external_id,
           amount,currency,reason,state,opened_at,closed_at)
         VALUES (gen_random_uuid(),'${recoveryPayment}','stripe','platform:test',
           'du_test_late',80,'USD','fraudulent','lost',now(),now())`,
      );
      const clawed = await runSellerPayouts(payoutRepository, payoutProvider, {
        holdHours: 0,
      });
      assert.equal(clawed.alert, false);
      assert.equal(clawed.reversals.sent.length, 1);
      const disputeReversal = stripe.connect.reversals.at(-1);
      assert.equal(disputeReversal?.body.get('amount'), '5400');
      assert.ok(disputeReversal?.body.get('metadata[becomuna_dispute_id]'));
      assert.equal(
        adminPsql(
          DATABASE,
          `SELECT reversed FROM seller_transfers t JOIN payments p ON p.id=t.payment_id
           WHERE p.external_id='pi_test_checkout_c'`,
        ).trim(),
        '108.000000',
      );
      assert.deepEqual(
        (
          await runSellerPayouts(payoutRepository, payoutProvider, {
            holdHours: 0,
          })
        ).reversals,
        { sent: [], failed: [] },
      );
      assert.match(
        restricted(
          runtimeUrl,
          `SET ROLE becomuna_app; SELECT * FROM becomuna_auth.pending_seller_transfers('stripe','platform:test',0,5)`,
        ),
        /permission denied/,
      );
      assert.match(
        restricted(
          workerUrl,
          `SET ROLE becomuna_payment_worker; SELECT count(*) FROM seller_transfers`,
        ),
        /permission denied/,
      );
      await signIn('learner-a');
      assert.deepEqual(
        (
          await client.GET(
            '/api/v1/organizations/{organizationId}/seller-transfers',
            payoutPath,
          )
        ).data?.items,
        [],
      );

      // Restricted roles: the application cannot record payments, and the
      // worker cannot read or write ledger tables directly.
      assert.match(
        restricted(
          runtimeUrl,
          `SET ROLE becomuna_app; SELECT * FROM becomuna_auth.record_provider_payment('stripe','platform:test','evt_x','${'0'.repeat(64)}','${orderId}','pi_x',120,'USD',gen_random_uuid(),gen_random_uuid(),gen_random_uuid())`,
        ),
        /permission denied/,
      );
      assert.match(
        restricted(
          runtimeUrl,
          `SET ROLE becomuna_app; SELECT * FROM becomuna_auth.record_provider_dispute('stripe','platform:test','evt_x','${'0'.repeat(64)}','pi_test_checkout_a','du_x',1,'USD','general','won',NULL,gen_random_uuid(),gen_random_uuid())`,
        ),
        /permission denied/,
      );
      assert.match(
        restricted(
          workerUrl,
          `SET ROLE becomuna_payment_worker; SELECT count(*) FROM payment_disputes`,
        ),
        /permission denied/,
      );
      assert.match(
        restricted(
          runtimeUrl,
          `SET ROLE becomuna_app; SELECT * FROM becomuna_auth.list_unfulfilled_settled_purchases(5)`,
        ),
        /permission denied/,
      );
      assert.match(
        restricted(
          workerUrl,
          `SET ROLE becomuna_payment_worker; SELECT count(*) FROM payments`,
        ),
        /permission denied/,
      );
      assert.match(
        restricted(
          workerUrl,
          `SET ROLE becomuna_payment_worker; SELECT * FROM becomuna_auth.fulfill_paid_personal_purchase_as('${IDS.learner}','${orderId}',gen_random_uuid(),gen_random_uuid(),gen_random_uuid())`,
        ),
        /permission denied/,
      );
    } finally {
      await api.close();
      await workerDatabase.close();
    }
  },
);
