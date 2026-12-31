import { createHmac } from 'node:crypto';
import { createDatabase } from '../../../src/foundation/database.js';
import type { PaymentWebhookTarget } from '../../../src/modules/commerce/payment-webhook-route.js';
import { createProviderPaymentRepository } from '../../../src/modules/commerce/payment-worker.js';
import { createStripeProvider } from '../../../src/modules/commerce/stripe.js';
import { RUNTIME_PASSWORD, type DisposableDatabase } from './disposable-api.js';

export const WEBHOOK_PATH = '/api/v1/providers/stripe/webhook';
const SECRET = 'whsec_syntheticcheckoutsecret01';
const MERCHANT = 'f9000000-0000-4000-8000-000000000001';

/** Controlled Stripe test double: checkout sessions and payment intents. */
export function stripeDouble() {
  const intents = new Map<
    string,
    { orderId: string; amount: number; status: string }
  >();
  /** Refunds sent to Stripe, keyed by its reference. */
  const refunds = new Map<
    string,
    { refundId: string; payment: string; amount: number }
  >();
  /** How Stripe answers the next refund requests. */
  const refundRequests = {
    answer: 'accepted' as 'accepted' | 'declined' | 'lost',
    /** Refund ids Stripe was asked for, in order, repeats included. */
    received: [] as string[],
  };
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
    if (url === 'https://api.stripe.com/v1/refunds' && body) {
      const refundId = body.get('metadata[becomuna_refund_id]') ?? '';
      const payment = body.get('payment_intent') ?? '';
      const amount = Number(body.get('amount'));
      refundRequests.received.push(refundId);
      if (refundRequests.answer === 'declined')
        return Promise.resolve(new Response('{}', { status: 400 }));
      // The same request again returns the refund it already made.
      const reference =
        [...refunds].find(([, sent]) => sent.refundId === refundId)?.[0] ??
        're_test_' + String(refunds.size + 1);
      refunds.set(reference, { refundId, payment, amount });
      if (refundRequests.answer === 'lost')
        return Promise.reject(new TypeError('connection lost'));
      return Promise.resolve(
        Response.json({
          id: reference,
          amount,
          currency: 'usd',
          payment_intent: payment,
          status: 'pending',
          metadata: { becomuna_refund_id: refundId },
        }),
      );
    }
    const refundReference = url.split('/refunds/')[1];
    if (refundReference) {
      const refund = refunds.get(refundReference);
      return Promise.resolve(
        refund
          ? Response.json({
              id: refundReference,
              amount: refund.amount,
              currency: 'usd',
              payment_intent: refund.payment,
              status: 'succeeded',
              metadata: { becomuna_refund_id: refund.refundId },
            })
          : new Response('{}', { status: 404 }),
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
  return {
    intents,
    refunds,
    refundRequests,
    checkouts,
    disputes,
    connect,
    request,
  };
}

/** A provider event about a payment or a refund, signed as Stripe signs it. */
function signedEvent(
  eventId: string,
  type: string,
  object: Record<string, unknown>,
) {
  const payload = JSON.stringify({
    id: eventId,
    type,
    livemode: false,
    created: Math.floor(Date.now() / 1000) - 5,
    data: { object },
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

export function signedPaymentEvent(
  eventId: string,
  reference: string,
  orderId: string,
  type = 'payment_intent.succeeded',
) {
  return signedEvent(eventId, type, {
    id: reference,
    object: 'payment_intent',
    metadata: { becomuna_order_id: orderId },
  });
}

export function signedRefundEvent(
  eventId: string,
  reference: string,
  refundId: string,
) {
  return signedEvent(eventId, 'refund.updated', {
    id: reference,
    object: 'refund',
    metadata: { becomuna_refund_id: refundId },
  });
}

/**
 * The payment worker under its own restricted login, reading payments back
 * from the double, and the webhook target that records them.
 */
export function openPaymentWorker(
  disposable: Pick<DisposableDatabase, 'name' | 'runtimeUrl' | 'admin'>,
  stripe: ReturnType<typeof stripeDouble>,
) {
  disposable.admin(
    `DO $$ BEGIN
       CREATE ROLE becomuna_payment_worker_runtime LOGIN PASSWORD '${RUNTIME_PASSWORD}'
         NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
     EXCEPTION WHEN duplicate_object THEN
       ALTER ROLE becomuna_payment_worker_runtime PASSWORD '${RUNTIME_PASSWORD}';
     END $$;
     GRANT becomuna_payment_worker TO becomuna_payment_worker_runtime;
     GRANT CONNECT ON DATABASE ${disposable.name} TO becomuna_payment_worker_runtime;`,
  );
  const url = new URL(disposable.runtimeUrl);
  url.username = 'becomuna_payment_worker_runtime';
  url.password = RUNTIME_PASSWORD;
  const database = createDatabase({
    connectionString: url.toString(),
    runtimeRole: 'becomuna_payment_worker_runtime',
    appRole: 'becomuna_payment_worker',
    databaseName: disposable.name,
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
  const repository = createProviderPaymentRepository(database, {
    provider: 'stripe',
    account: 'platform:test',
  });
  const webhookTarget: PaymentWebhookTarget = {
    secret: SECRET,
    scope: { organizationId: MERCHANT, liveMode: false },
    context: { repository, provider, account: 'platform:test' },
  };
  return { url: url.toString(), database, repository, provider, webhookTarget };
}
