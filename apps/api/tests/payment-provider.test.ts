import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { loadPaymentProvider } from '../src/modules/commerce/payment-configuration.js';
import {
  checkoutWindowSeconds,
  createStripeProvider,
} from '../src/modules/commerce/stripe.js';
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
  livemode: false,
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
  assert.throws(() =>
    loadPaymentProvider({ STRIPE_CONNECTED_ACCOUNT: 'acct_synthetic' }),
  );
  for (const connectedAccount of ['', 'acct_', 'wrong', 'acct_bad\r\nHeader']) {
    assert.throws(() => createStripeProvider({ ...config, connectedAccount }), {
      message: 'Payment provider configuration is invalid',
    });
  }
});

// 2027-01-04T10:30:00Z: window 2027-01-04T10:00Z..12:00Z.
const href = (url: string | URL | Request) =>
  typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
const clock = () => Date.UTC(2027, 0, 4, 10, 30);
const window = Math.floor(clock() / 1000 / checkoutWindowSeconds);

void test('checkout pins order, amount and stable request key', async () => {
  const provider = createStripeProvider(
    config,
    (url, init) => {
      if (
        href(url).startsWith('https://api.stripe.com/v1/checkout/sessions?')
      ) {
        return Promise.resolve(Response.json({ data: [] }));
      }
      assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions');
      assert.equal(init?.method, 'POST');
      assert.equal(new Headers(init.headers).get('Stripe-Account'), null);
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
        checkout.idempotencyKey + '/w' + window,
      );
      assert.equal(
        init.body.get('expires_at'),
        String(Date.UTC(2027, 0, 4, 13) / 1000),
      );
      return Promise.resolve(Response.json(receipt));
    },
    clock,
  );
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
        livemode: false,
        amount_received: 2500,
        currency: 'usd',
        status: 'succeeded',
        metadata: { becomuna_order_id: orderId },
      }),
    );
  });
  assert.deepEqual(await provider.readPayment('pi_example', checkout), {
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
    currency: 'usd',
    idempotencyKey: 'refund/example-01',
  });
  assert.equal(refund.state, 'pending');
  assert.equal(refund.reference, 're_example');
  assert.equal(refund.amountMinor, 500);
});

void test('Stripe webhook rejects tampering and stale signatures', () => {
  const scope = { organizationId: orderId, liveMode: false };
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
  const first = readStripeWebhook(body, signature, secret, scope, now);
  assert.ok(first);
  const { replayKey, signalHash, ...normalized } = first;
  assert.match(replayKey, /^[0-9a-f]{64}$/);
  assert.match(signalHash, /^[0-9a-f]{64}$/);
  assert.deepEqual(normalized, {
    provider: 'stripe',
    eventId: 'evt_example',
    reference: 'pi_example',
    kind: 'payment_intent.succeeded',
    liveMode: false,
    occurredAt: new Date(now).toISOString(),
  });
  assert.equal(
    readStripeWebhook(
      body,
      signature,
      secret,
      { ...scope, liveMode: true },
      now,
    ),
    undefined,
  );
  assert.throws(() =>
    readStripeWebhook(body, signature + ',t=' + timestamp, secret, scope, now),
  );
  assert.throws(() =>
    readStripeWebhook(body, signature, secret, scope, now + 301_000),
  );
  assert.throws(() =>
    readStripeWebhook(
      Buffer.concat([body, Buffer.from(' ')]),
      signature,
      secret,
      scope,
      now,
    ),
  );
});

void test('refund recovery only reads the original refund and checks all financial terms', async () => {
  const expected = {
    refundId,
    paymentReference: 'pi_example',
    amountMinor: 500,
    currency: 'usd',
  };
  const original = {
    id: 're_example',
    payment_intent: 'pi_example',
    amount: 500,
    currency: 'usd',
    status: 'succeeded',
    metadata: { becomuna_refund_id: refundId },
  };
  const providerFor = (patch: Record<string, unknown>) =>
    createStripeProvider(config, (url, init) => {
      assert.equal(init?.method, 'GET');
      assert.equal(url, 'https://api.stripe.com/v1/refunds/re_example');
      return Promise.resolve(Response.json({ ...original, ...patch }));
    });
  assert.equal(
    (await providerFor({}).readRefund('re_example', expected)).state,
    'succeeded',
  );
  for (const patch of [
    { id: 're_other' },
    { payment_intent: 'pi_other' },
    { amount: 501 },
    { currency: 'eur' },
    { metadata: { becomuna_refund_id: orderId } },
    { status: 'unknown' },
  ]) {
    await assert.rejects(
      providerFor(patch).readRefund('re_example', expected),
      { code: 'unconfirmed' },
    );
  }
  await assert.rejects(providerFor({}).readRefund('pi_example', expected), {
    code: 'invalid',
  });
  const provider = createStripeProvider(config, () =>
    Promise.resolve(Response.json({ ...original, currency: 'eur' })),
  );
  await assert.rejects(
    provider.createRefund({ ...expected, idempotencyKey: 'refund/example-01' }),
    { code: 'unconfirmed' },
  );
});

void test('mixed environments and incomplete payment evidence cannot confirm a purchase', async () => {
  const payment = {
    id: 'pi_example',
    amount: 2500,
    amount_received: 2500,
    currency: 'usd',
    status: 'succeeded',
    livemode: false,
    metadata: { becomuna_order_id: orderId },
  };
  for (const patch of [
    { livemode: true },
    { currency: 'eur' },
    { metadata: { becomuna_order_id: refundId } },
    { amount: 2400, amount_received: 2400 },
    { amount_received: 0 },
    { amount_received: 2499 },
    { amount_received: 2501 },
  ]) {
    const provider = createStripeProvider(config, () =>
      Promise.resolve(Response.json({ ...payment, ...patch })),
    );
    await assert.rejects(provider.readPayment(payment.id, checkout), {
      code: 'unconfirmed',
    });
  }
  for (const patch of [
    { livemode: true },
    { url: 'http://checkout.stripe.com/pay' },
  ]) {
    const provider = createStripeProvider(config, () =>
      Promise.resolve(Response.json({ ...receipt, ...patch })),
    );
    await assert.rejects(provider.createCheckout(checkout), {
      code: 'unconfirmed',
    });
  }
});

void test('signed retries keep identity, isolate tenants and flag changed evidence', () => {
  const timestamp = 1796407200;
  const secret = 'whsec_synthetic_example';
  const scope = { organizationId: orderId, liveMode: false };
  function deliver(
    reference: string,
    organizationId = orderId,
    account?: string,
  ) {
    const body = Buffer.from(
      JSON.stringify({
        id: 'evt_one',
        created: timestamp - 10,
        type: 'refund.updated',
        livemode: false,
        account,
        data: { object: { id: reference } },
      }),
    );
    const digest = createHmac('sha256', secret)
      .update(timestamp + '.')
      .update(body)
      .digest('hex');
    return readStripeWebhook(
      body,
      't=' + timestamp + ',v1=' + digest,
      secret,
      { ...scope, organizationId },
      timestamp * 1000,
    );
  }
  const first = deliver('re_original');
  assert.ok(first);
  assert.deepEqual(deliver('re_original'), first);
  const changed = deliver('re_different');
  assert.equal(changed?.replayKey, first.replayKey);
  assert.notEqual(changed?.signalHash, first.signalHash);
  const other = deliver('re_original', refundId);
  assert.ok(other);
  assert.notEqual(other.replayKey, first.replayKey);
  assert.equal(deliver('pi_wrong'), undefined);
  assert.equal(deliver('re_original', orderId, 'acct_other'), undefined);
});

void test('connected account is immutable across checkout, payment and refund transport', async () => {
  const expectedRefund = {
    refundId,
    paymentReference: 'pi_example',
    amountMinor: 500,
    currency: 'usd',
    idempotencyKey: 'refund/example-01',
  };
  const account = 'acct_syntheticA';
  const calls: string[] = [];
  const provider = loadPaymentProvider(
    {
      PAYMENT_PROVIDER: 'stripe',
      STRIPE_API_KEY: config.apiKey,
      STRIPE_SUCCESS_URL: config.successUrl,
      STRIPE_CANCEL_URL: config.cancelUrl,
      STRIPE_CONNECTED_ACCOUNT: account,
    },
    (url, init) => {
      assert.equal(new Headers(init?.headers).get('Stripe-Account'), account);
      const href =
        typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
      const path = href.replace('https://api.stripe.com/v1/', '');
      calls.push(path);
      if (path === 'checkout/sessions') {
        return Promise.resolve(Response.json(receipt));
      }
      if (path === 'payment_intents/pi_example') {
        return Promise.resolve(
          Response.json({
            id: 'pi_example',
            amount: 2500,
            amount_received: 2500,
            currency: 'usd',
            livemode: false,
            status: 'succeeded',
            metadata: { becomuna_order_id: orderId },
          }),
        );
      }
      assert.ok(path === 'refunds' || path === 'refunds/re_example');
      return Promise.resolve(
        Response.json({
          id: 're_example',
          amount: 500,
          currency: 'usd',
          payment_intent: 'pi_example',
          status: 'succeeded',
          metadata: { becomuna_refund_id: refundId },
        }),
      );
    },
  );
  assert.ok(provider);
  await provider.createCheckout(checkout);
  await provider.readPayment('pi_example', checkout);
  await provider.createRefund(expectedRefund);
  await provider.readRefund('re_example', expectedRefund);
  assert.equal(calls.shift(), 'checkout/sessions');
  assert.match(calls.shift() ?? '', /^checkout\/sessions\?status=open&/);
  assert.deepEqual(calls, [
    'payment_intents/pi_example',
    'refunds',
    'refunds/re_example',
  ]);

  const mutableConfig = { ...config, connectedAccount: 'acct_syntheticB' };
  const isolated = createStripeProvider(mutableConfig, (_url, init) => {
    assert.equal(
      new Headers(init?.headers).get('Stripe-Account'),
      'acct_syntheticB',
    );
    return Promise.resolve(Response.json(receipt));
  });
  mutableConfig.connectedAccount = account;
  await isolated.createCheckout(checkout);
});

void test('a later window opens a new session and expires the earlier one', async () => {
  const posts: { path: string; key: string | null; expires: string | null }[] =
    [];
  let now = clock();
  const provider = createStripeProvider(
    config,
    (url, init) => {
      const path = href(url).replace('https://api.stripe.com/v1/', '');
      if (path.startsWith('checkout/sessions?')) {
        return Promise.resolve(
          Response.json({
            data: [
              {
                id: 'cs_test_earlier',
                client_reference_id: orderId,
                status: 'open',
              },
              { id: receipt.id, client_reference_id: orderId, status: 'open' },
              {
                id: 'cs_test_other',
                client_reference_id: refundId,
                status: 'open',
              },
            ],
          }),
        );
      }
      const body = init?.body instanceof URLSearchParams ? init.body : null;
      posts.push({
        path,
        key: new Headers(init?.headers).get('Idempotency-Key'),
        expires: body?.get('expires_at') ?? null,
      });
      return Promise.resolve(Response.json(receipt));
    },
    () => now,
  );
  await provider.createCheckout(checkout);
  now += checkoutWindowSeconds * 1000;
  await provider.createCheckout(checkout);
  const sessions = posts.filter((post) => post.path === 'checkout/sessions');
  assert.equal(sessions.length, 2);
  assert.notEqual(sessions[0]?.key, sessions[1]?.key);
  assert.equal(
    Number(sessions[1]?.expires) - Number(sessions[0]?.expires),
    checkoutWindowSeconds,
  );
  // Only the order's other open session is expired, once per checkout.
  assert.deepEqual(
    posts.filter((post) => post.path.endsWith('/expire')).map((p) => p.path),
    [
      'checkout/sessions/cs_test_earlier/expire',
      'checkout/sessions/cs_test_earlier/expire',
    ],
  );
});

void test('a failed sweep does not fail checkout', async () => {
  const provider = createStripeProvider(
    config,
    (url) =>
      href(url).includes('?')
        ? Promise.resolve(new Response('', { status: 500 }))
        : Promise.resolve(Response.json(receipt)),
    clock,
  );
  assert.equal((await provider.createCheckout(checkout)).url, receipt.url);
});

void test('dispute readback checks mode and normalizes the provider state', async () => {
  const original = {
    id: 'du_example',
    amount: 2500,
    currency: 'usd',
    livemode: false,
    payment_intent: 'pi_example',
    reason: 'product_not_received',
    status: 'needs_response',
    evidence_details: { due_by: 1800000000 },
  };
  const calls: string[] = [];
  const providerFor = (patch: object) =>
    createStripeProvider(config, (url) => {
      calls.push(href(url));
      return Promise.resolve(Response.json({ ...original, ...patch }));
    });
  assert.deepEqual(await providerFor({}).readDispute('du_example'), {
    provider: 'stripe',
    reference: 'du_example',
    paymentReference: 'pi_example',
    amountMinor: 2500,
    currency: 'usd',
    reason: 'product_not_received',
    state: 'needs_response',
    evidenceDueBy: new Date(1800000000 * 1000).toISOString(),
  });
  assert.match(calls[0] ?? '', /\/disputes\/du_example$/);
  assert.equal(
    (
      await providerFor({ status: 'won', evidence_details: null }).readDispute(
        'du_example',
      )
    ).evidenceDueBy,
    null,
  );
  for (const patch of [
    { id: 'du_other' },
    { livemode: true },
    { payment_intent: 'ch_example' },
    { amount: 0 },
    { status: 'charge_refunded' },
    { reason: 'Not Valid' },
  ]) {
    await assert.rejects(providerFor(patch).readDispute('du_example'), {
      code: 'unconfirmed',
    });
  }
  await assert.rejects(providerFor({}).readDispute('pi_example'), {
    code: 'invalid',
  });
});

void test('dispute webhooks carry dispute references only', () => {
  const scope = { organizationId: orderId, liveMode: false };
  const timestamp = 1796407200;
  const secret = 'whsec_synthetic_example';
  const read = (type: string, id: string) => {
    const body = Buffer.from(
      JSON.stringify({
        id: 'evt_dispute',
        type,
        created: timestamp,
        livemode: false,
        data: { object: { id } },
      }),
    );
    const digest = createHmac('sha256', secret)
      .update(timestamp + '.')
      .update(body)
      .digest('hex');
    return readStripeWebhook(
      body,
      't=' + timestamp + ',v1=' + digest,
      secret,
      scope,
      timestamp * 1000,
    );
  };
  assert.equal(
    read('charge.dispute.created', 'du_example')?.kind,
    'charge.dispute.created',
  );
  assert.equal(
    read('charge.dispute.closed', 'dp_example')?.reference,
    'dp_example',
  );
  assert.equal(read('charge.dispute.created', 'pi_example'), undefined);
  assert.equal(read('payment_intent.succeeded', 'du_example'), undefined);
  assert.equal(read('refund.created', 'pi_example'), undefined);
});

void test('succeeded payment listing pages and keeps only Becomuna payments', async () => {
  const pages = [
    {
      has_more: true,
      data: [
        {
          id: 'pi_a',
          status: 'succeeded',
          metadata: { becomuna_order_id: orderId },
        },
        {
          id: 'pi_b',
          status: 'requires_payment_method',
          metadata: { becomuna_order_id: orderId },
        },
        { id: 'pi_c', status: 'succeeded', metadata: {} },
      ],
    },
    {
      has_more: false,
      data: [
        {
          id: 'pi_d',
          status: 'succeeded',
          metadata: { becomuna_order_id: refundId },
        },
      ],
    },
  ];
  const urls: string[] = [];
  const provider = createStripeProvider(config, (url) => {
    urls.push(href(url));
    return Promise.resolve(Response.json(pages.shift()));
  });
  assert.deepEqual(await provider.listSucceededPayments(1800000000, 50), [
    { reference: 'pi_a', orderId },
    { reference: 'pi_d', orderId: refundId },
  ]);
  assert.match(
    urls[0] ?? '',
    /payment_intents\?limit=100&created%5Bgte%5D=1800000000$/,
  );
  assert.match(urls[1] ?? '', /starting_after=pi_c$/);
  await assert.rejects(provider.listSucceededPayments(-1, 10), {
    code: 'invalid',
  });
});

void test('checkout policies, inclusive tax and terms consent are opt-in', async () => {
  const forms: URLSearchParams[] = [];
  const request: typeof fetch = (url, init) => {
    if (href(url).includes('/checkout/sessions?'))
      return Promise.resolve(Response.json({ data: [] }));
    forms.push(init?.body as URLSearchParams);
    return Promise.resolve(Response.json(receipt));
  };
  const plain = createStripeProvider(config, request, clock);
  await plain.createCheckout(checkout);
  assert.equal(forms[0]?.get('automatic_tax[enabled]'), null);
  assert.equal(forms[0]?.get('consent_collection[terms_of_service]'), null);
  assert.equal(
    forms[0]?.get('custom_text[submit][message]'),
    'Becomuna is the merchant of record for this purchase.',
  );
  assert.deepEqual(plain.policies, {
    termsUrl: null,
    refundPolicyUrl: null,
    supportUrl: null,
  });

  const full = createStripeProvider(
    {
      ...config,
      automaticTax: true,
      requireTerms: true,
      policies: {
        refundPolicyUrl: 'https://becomuna.example.test/refunds',
        supportUrl: 'https://becomuna.example.test/help',
      },
    },
    request,
    clock,
  );
  await full.createCheckout(checkout);
  assert.equal(forms[1]?.get('automatic_tax[enabled]'), 'true');
  assert.equal(
    forms[1]?.get('line_items[0][price_data][tax_behavior]'),
    'inclusive',
  );
  assert.equal(
    forms[1]?.get('consent_collection[terms_of_service]'),
    'required',
  );
  assert.match(
    forms[1]?.get('custom_text[submit][message]') ?? '',
    /\[refund policy\]\(https:\/\/becomuna\.example\.test\/refunds\)/,
  );
  assert.throws(() =>
    createStripeProvider({
      ...config,
      policies: { termsUrl: 'http://x.test' },
    }),
  );
  assert.throws(() =>
    loadPaymentProvider({
      STRIPE_API_KEY: config.apiKey,
      STRIPE_SUCCESS_URL: config.successUrl,
      STRIPE_CANCEL_URL: config.cancelUrl,
      STRIPE_AUTOMATIC_TAX: 'exclusive',
    }),
  );
});

void test('seller payouts are opt-in and pin accounts, amounts and keys', async () => {
  assert.equal(createStripeProvider(config).payouts, undefined);
  assert.throws(() =>
    createStripeProvider({
      ...config,
      connectedAccount: 'acct_platform',
      connect: {
        returnUrl: 'https://school.example.test/back',
        feeBasisPoints: 0,
      },
    }),
  );
  assert.throws(() =>
    createStripeProvider({
      ...config,
      connect: {
        returnUrl: 'https://school.example.test/back',
        feeBasisPoints: 10001,
      },
    }),
  );
  assert.throws(() =>
    loadPaymentProvider({
      STRIPE_API_KEY: 'sk_test_x',
      STRIPE_SUCCESS_URL: 'https://a.test/s',
      STRIPE_CANCEL_URL: 'https://a.test/c',
      STRIPE_CONNECT_RETURN_URL: 'https://a.test/r',
      PAYMENT_PLATFORM_FEE_BPS: '12.5',
    }),
  );
  const calls: { url: string; key: string | null; body?: URLSearchParams }[] =
    [];
  let linkHost = 'connect.stripe.com';
  let accountMetadata = orderId;
  let earlierTransfers: unknown[] = [];
  let refundedOnCharge = 0;
  const provider = createStripeProvider(
    {
      ...config,
      connect: {
        returnUrl: 'https://school.example.test/back',
        feeBasisPoints: 750,
      },
    },
    (url, init) => {
      const body = init?.body as URLSearchParams | undefined;
      const headers = new Headers(init?.headers);
      calls.push({
        url: href(url),
        key: headers.get('Idempotency-Key'),
        ...(body ? { body } : {}),
      });
      const path = href(url).replace('https://api.stripe.com/v1/', '');
      if (path === 'accounts')
        return Promise.resolve(
          Response.json({
            id: 'acct_seller',
            metadata: { becomuna_organization_id: accountMetadata },
          }),
        );
      if (path === 'account_links')
        return Promise.resolve(
          Response.json({ url: `https://${linkHost}/setup/x` }),
        );
      if (path === 'accounts/acct_seller')
        return Promise.resolve(
          Response.json({
            id: 'acct_seller',
            payouts_enabled: true,
            details_submitted: true,
            capabilities: { transfers: 'pending' },
          }),
        );
      if (path === 'payment_intents/pi_sale')
        return Promise.resolve(
          Response.json({
            id: 'pi_sale',
            livemode: false,
            status: 'succeeded',
            latest_charge: 'ch_sale',
          }),
        );
      if (path === 'charges/ch_sale')
        return Promise.resolve(
          Response.json({
            id: 'ch_sale',
            amount: 2500,
            amount_refunded: refundedOnCharge,
          }),
        );
      if (path === 'transfers?transfer_group=pi_sale&limit=100')
        return Promise.resolve(Response.json({ data: earlierTransfers }));
      if (path === 'transfers')
        return Promise.resolve(
          Response.json({
            id: 'tr_sale',
            amount: Number(body?.get('amount')),
            currency: 'usd',
            destination: 'acct_seller',
            livemode: false,
          }),
        );
      if (path === 'transfers/tr_sale/reversals')
        return Promise.resolve(
          Response.json({ id: 'trr_sale', amount: 99, transfer: 'tr_sale' }),
        );
      return Promise.resolve(new Response('{}', { status: 404 }));
    },
  );
  const payouts = provider.payouts;
  assert.ok(payouts);
  assert.equal(payouts.account, 'platform:test');
  assert.equal(payouts.feeBasisPoints, 750);
  assert.deepEqual(await payouts.createAccount(orderId), {
    reference: 'acct_seller',
  });
  assert.equal(calls.at(-1)?.key, `payout-account/${orderId}`);
  assert.equal(calls.at(-1)?.body?.get('type'), 'express');
  accountMetadata = refundId;
  await assert.rejects(payouts.createAccount(orderId), { code: 'unconfirmed' });
  const link = await payouts.createOnboardingLink('acct_seller', orderId);
  assert.equal(link.url, 'https://connect.stripe.com/setup/x');
  assert.equal(
    calls.at(-1)?.body?.get('return_url'),
    `https://school.example.test/back?organization=${orderId}`,
  );
  linkHost = 'connect.stripe.com.evil.test';
  await assert.rejects(payouts.createOnboardingLink('acct_seller', orderId), {
    code: 'unconfirmed',
  });
  await assert.rejects(payouts.createOnboardingLink('acct_x\r\n', orderId), {
    code: 'invalid',
  });
  // Payouts enabled but transfers capability not active is not ready.
  assert.deepEqual(await payouts.readAccount('acct_seller'), {
    reference: 'acct_seller',
    payoutsEnabled: false,
    detailsSubmitted: true,
  });
  const transfer = await payouts.createTransfer({
    paymentId: refundId,
    paymentReference: 'pi_sale',
    destination: 'acct_seller',
    grossMinor: 2500,
    amountMinor: 2312,
    currency: 'usd',
  });
  assert.deepEqual(transfer, { reference: 'tr_sale' });
  const sent = calls.at(-1);
  assert.equal(sent?.key, `transfer/${refundId}`);
  assert.equal(sent?.body?.get('source_transaction'), 'ch_sale');
  assert.equal(sent?.body?.get('amount'), '2312');
  // After Stripe forgets the idempotency key, a transfer already sent for the
  // sale is found again instead of being sent twice; the supplier's is not
  // taken for the seller's.
  earlierTransfers = [
    {
      id: 'tr_supplier_earlier',
      amount: 2312,
      currency: 'usd',
      destination: 'acct_seller',
      livemode: false,
      metadata: {
        becomuna_payment_id: refundId,
        becomuna_recipient: 'supplier',
      },
    },
    {
      id: 'tr_earlier',
      amount: 2312,
      currency: 'usd',
      destination: 'acct_seller',
      livemode: false,
      metadata: { becomuna_payment_id: refundId },
    },
  ];
  const before = calls.length;
  assert.deepEqual(
    await payouts.createTransfer({
      paymentId: refundId,
      paymentReference: 'pi_sale',
      destination: 'acct_seller',
      grossMinor: 2500,
      amountMinor: 2312,
      currency: 'usd',
    }),
    { reference: 'tr_earlier' },
  );
  assert.ok(
    calls.slice(before).every((call) => !call.url.endsWith('/v1/transfers')),
  );
  // An earlier transfer of another amount is not confirmed.
  await assert.rejects(
    payouts.createTransfer({
      paymentId: refundId,
      paymentReference: 'pi_sale',
      destination: 'acct_seller',
      grossMinor: 2500,
      amountMinor: 2000,
      currency: 'usd',
    }),
    { code: 'unconfirmed' },
  );
  earlierTransfers = [];
  // A refund made at the provider but not in Becomuna holds the payout.
  refundedOnCharge = 100;
  await assert.rejects(
    payouts.createTransfer({
      paymentId: refundId,
      paymentReference: 'pi_sale',
      destination: 'acct_seller',
      grossMinor: 2500,
      amountMinor: 2312,
      currency: 'usd',
    }),
    { code: 'rejected' },
  );
  // Once Becomuna has recorded it, the recorded gross is what Stripe kept.
  assert.deepEqual(
    await payouts.createTransfer({
      paymentId: refundId,
      paymentReference: 'pi_sale',
      destination: 'acct_seller',
      grossMinor: 2400,
      amountMinor: 2220,
      currency: 'usd',
    }),
    { reference: 'tr_sale' },
  );
  refundedOnCharge = 0;
  // A reversal answered with another amount is not confirmed.
  await assert.rejects(
    payouts.createTransferReversal({
      refundId,
      transferReference: 'tr_sale',
      amountMinor: 100,
    }),
    { code: 'unconfirmed' },
  );
  assert.deepEqual(
    await payouts.createTransferReversal({
      refundId,
      transferReference: 'tr_sale',
      amountMinor: 99,
    }),
    { reference: 'trr_sale' },
  );
  assert.equal(calls.at(-1)?.key, `transfer-reversal/${refundId}`);
  assert.deepEqual(
    await payouts.createTransferReversal({
      disputeId: orderId,
      transferReference: 'tr_sale',
      amountMinor: 99,
    }),
    { reference: 'trr_sale' },
  );
  assert.equal(calls.at(-1)?.key, `transfer-reversal/dispute/${orderId}`);
  assert.equal(
    calls.at(-1)?.body?.get('metadata[becomuna_dispute_id]'),
    orderId,
  );
  assert.equal(calls.at(-1)?.body?.get('metadata[becomuna_refund_id]'), null);
  // A curriculum supplier's transfer and reversals of the same sale use their
  // own idempotency keys, so they never replay the seller's.
  await payouts.createTransfer({
    paymentId: refundId,
    paymentReference: 'pi_sale',
    destination: 'acct_seller',
    grossMinor: 2500,
    amountMinor: 7000,
    currency: 'usd',
    recipient: 'supplier',
  });
  assert.equal(calls.at(-1)?.key, `supplier-transfer/${refundId}`);
  assert.equal(
    calls.at(-1)?.body?.get('metadata[becomuna_recipient]'),
    'supplier',
  );
  await payouts.createTransferReversal({
    refundId,
    transferReference: 'tr_sale',
    amountMinor: 99,
    recipient: 'supplier',
  });
  assert.equal(calls.at(-1)?.key, `supplier-transfer-reversal/${refundId}`);
  await payouts.createTransferReversal({
    disputeId: orderId,
    transferReference: 'tr_sale',
    amountMinor: 99,
    recipient: 'supplier',
  });
  assert.equal(
    calls.at(-1)?.key,
    `supplier-transfer-reversal/dispute/${orderId}`,
  );
  assert.equal(
    calls.at(-1)?.body?.get('metadata[becomuna_recipient]'),
    'supplier',
  );
  await assert.rejects(
    payouts.createTransferReversal({
      refundId,
      disputeId: orderId,
      transferReference: 'tr_sale',
      amountMinor: 99,
    } as never),
    { code: 'invalid' },
  );
});
