import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { loadPaymentProvider } from '../src/modules/commerce/payment-configuration.js';
import { createStripeProvider } from '../src/modules/commerce/stripe.js';
import { readStripeWebhook } from '../src/modules/commerce/stripe-webhook.js';

const config = {
  apiKey: 'sk_test_synthetic',
  successUrl: 'https://school.example.test/success',
  cancelUrl: 'https://school.example.test/cancel',
};
const orderId = '11111111-1111-4111-8111-111111111111';
const refundId = '22222222-2222-4222-8222-222222222222';
const checkout = {
  orderId,
  amountMinor: 2500,
  currency: 'usd',
  description: 'Class enrollment',
  idempotencyKey: 'order/checkout-01',
};
const receipt = {
  id: 'cs_test_example',
  url: 'https://checkout.stripe.com/c/pay/test',
  client_reference_id: orderId,
  amount_total: 2500,
  currency: 'usd',
};

void test('payment configuration fails closed', () => {
  assert.equal(loadPaymentProvider({}), undefined);
  assert.throws(() => loadPaymentProvider({ PAYMENT_PROVIDER: 'stripe' }));
  assert.throws(() => loadPaymentProvider({ PAYMENT_PROVIDER: 'other' }));
});

void test('checkout pins order, amount and stable request key', async () => {
  const provider = createStripeProvider(config, (url, init) => {
    assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions');
    assert.equal(init?.method, 'POST');
    assert.ok(init?.body instanceof URLSearchParams);
    assert.equal(init.body.get('client_reference_id'), orderId);
    const amount = init.body.get('line_items[0][price_data][unit_amount]');
    assert.equal(amount, '2500');
    assert.equal(
      init.body.get('payment_intent_data[metadata][becomuna_order_id]'),
      orderId,
    );
    assert.equal(
      new Headers(init.headers).get('Idempotency-Key'),
      checkout.idempotencyKey,
    );
    return Promise.resolve(Response.json(receipt));
  });
  assert.deepEqual(await provider.createCheckout(checkout), {
    provider: 'stripe',
    reference: receipt.id,
    url: receipt.url,
  });
});

void test('mismatched checkout evidence fails closed', async () => {
  const provider = createStripeProvider(config, () =>
    Promise.resolve(Response.json({ ...receipt, amount_total: 1 })),
  );
  await assert.rejects(provider.createCheckout(checkout), {
    code: 'unconfirmed',
  });
});

void test('payment readback preserves provider amount and state', async () => {
  const provider = createStripeProvider(config, (url, init) => {
    assert.equal(url, 'https://api.stripe.com/v1/payment_intents/pi_example');
    assert.equal(init?.method, 'GET');
    return Promise.resolve(
      Response.json({
        id: 'pi_example',
        amount: 2500,
        amount_received: 2500,
        currency: 'usd',
        status: 'succeeded',
        metadata: { becomuna_order_id: orderId },
      }),
    );
  });
  assert.deepEqual(await provider.readPayment('pi_example'), {
    provider: 'stripe',
    reference: 'pi_example',
    orderId,
    amountMinor: 2500,
    currency: 'usd',
    state: 'succeeded',
  });
});

void test('refund remains pending until confirmed', async () => {
  const provider = createStripeProvider(config, (url, init) => {
    assert.equal(url, 'https://api.stripe.com/v1/refunds');
    assert.ok(init?.body instanceof URLSearchParams);
    assert.equal(init.body.get('payment_intent'), 'pi_example');
    assert.equal(init.body.get('amount'), '500');
    return Promise.resolve(
      Response.json({
        id: 're_example',
        amount: 500,
        currency: 'usd',
        status: 'pending',
        payment_intent: 'pi_example',
        metadata: { becomuna_refund_id: refundId },
      }),
    );
  });
  const refund = await provider.createRefund({
    refundId,
    paymentReference: 'pi_example',
    amountMinor: 500,
    idempotencyKey: 'refund/example-01',
  });
  assert.equal(refund.state, 'pending');
  assert.equal(refund.reference, 're_example');
  assert.equal(refund.amountMinor, 500);
});

void test('Stripe webhook rejects tampering and stale signatures', () => {
  const timestamp = 1796407200;
  const secret = 'whsec_synthetic_example';
  const body = Buffer.from(
    JSON.stringify({
      id: 'evt_example',
      type: 'payment_intent.succeeded',
      created: timestamp,
      livemode: false,
      data: { object: { id: 'pi_example' } },
    }),
  );
  const digest = createHmac('sha256', secret)
    .update(timestamp + '.')
    .update(body)
    .digest('hex');
  const signature = 't=' + timestamp + ',v1=' + digest;
  const now = timestamp * 1000;
  assert.deepEqual(readStripeWebhook(body, signature, secret, now), {
    provider: 'stripe',
    eventId: 'evt_example',
    reference: 'pi_example',
    kind: 'payment_intent.succeeded',
    liveMode: false,
    occurredAt: new Date(now).toISOString(),
  });
  assert.throws(() =>
    readStripeWebhook(body, signature, secret, now + 301_000),
  );
  assert.throws(() =>
    readStripeWebhook(
      Buffer.concat([body, Buffer.from(' ')]),
      signature,
      secret,
      now,
    ),
  );
});
