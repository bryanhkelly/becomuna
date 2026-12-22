import { z } from 'zod';
import { uuidPattern } from '../../foundation/http.js';
import { stripeConnectedAccountPattern } from './stripe-account.js';
import {
  PaymentProviderError,
  type CheckoutPolicies,
  type CheckoutRequest,
  type DisputeState,
  type PaymentProvider,
  type RefundExpectation,
  type RefundReceipt,
  type RefundRequest,
  type SellerPayoutProvider,
} from './payment-provider.js';

const id = z.string().regex(/^[A-Za-z0-9_]{1,255}$/);
const amount = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const currency = z.string().regex(/^[a-z]{3}$/);
const keyPattern = /^[A-Za-z0-9._:/-]{8,128}$/;

/** Hosted checkout sessions are created per two-hour window and expire one
 * hour after their window ends (Stripe allows 30 minutes to 24 hours). A
 * buyer who returns after a session expired gets a fresh, working session;
 * within a window, retries replay the same session through its key. */
export const checkoutWindowSeconds = 2 * 60 * 60;
const checkoutGraceSeconds = 60 * 60;

const openSessionsSchema = z.object({
  data: z.array(
    z.object({
      id,
      client_reference_id: z.string().nullable().optional(),
      status: z.string().nullable().optional(),
    }),
  ),
});

const checkoutSchema = z.object({
  id,
  livemode: z.boolean(),
  url: z.string().url(),
  client_reference_id: z.string(),
  amount_total: amount,
  currency,
});

const paymentSchema = z.object({
  id,
  amount: amount,
  amount_received: amount,
  livemode: z.boolean(),
  currency,
  status: z.string(),
  metadata: z.object({ becomuna_order_id: z.string().uuid() }),
});

const refundSchema = z.object({
  id,
  amount: amount,
  currency,
  payment_intent: id,
  status: z.enum([
    'pending',
    'requires_action',
    'succeeded',
    'failed',
    'canceled',
  ]),
  metadata: z.object({ becomuna_refund_id: z.string().uuid() }),
});

const disputeStates = [
  'warning_needs_response',
  'warning_under_review',
  'warning_closed',
  'needs_response',
  'under_review',
  'won',
  'lost',
  'prevented',
] as const satisfies readonly DisputeState[];

const disputeSchema = z.object({
  id,
  amount: amount,
  currency,
  livemode: z.boolean(),
  payment_intent: id,
  reason: z.string().regex(/^[a-z_]{1,64}$/),
  status: z.enum(disputeStates),
  evidence_details: z
    .object({ due_by: z.number().int().nonnegative().nullable().optional() })
    .nullable()
    .optional(),
});

const paymentListSchema = z.object({
  has_more: z.boolean(),
  data: z.array(
    z.object({
      id,
      status: z.string(),
      metadata: z
        .object({ becomuna_order_id: z.string().optional() })
        .passthrough()
        .nullable()
        .optional(),
    }),
  ),
});

const connectedAccountSchema = z.object({
  id,
  payouts_enabled: z.boolean().nullable().optional(),
  details_submitted: z.boolean().nullable().optional(),
  capabilities: z
    .object({ transfers: z.string().optional() })
    .passthrough()
    .nullable()
    .optional(),
  metadata: z
    .object({ becomuna_organization_id: z.string().optional() })
    .passthrough()
    .nullable()
    .optional(),
});

const accountLinkSchema = z.object({ url: z.string().url() });

const chargeOfPaymentSchema = z.object({
  id,
  livemode: z.boolean(),
  status: z.string(),
  latest_charge: id,
});

const chargeBalanceSchema = z.object({
  id,
  amount,
  amount_refunded: z.number().int().nonnegative(),
});

const transferSchema = z.object({
  id,
  amount,
  currency,
  destination: id,
  livemode: z.boolean(),
});

const transferReversalSchema = z.object({ id, amount, transfer: id });

const existingTransfersSchema = z.object({
  data: z.array(
    transferSchema.extend({
      metadata: z.record(z.string(), z.string()).optional(),
    }),
  ),
});

function httpsUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new PaymentProviderError('invalid');
  }
  return url;
}

function validAmount(value: number): boolean {
  return amount.safeParse(value).success && value > 0;
}

function validRefund(input: Readonly<RefundExpectation>): boolean {
  return (
    uuidPattern.test(input.refundId) &&
    /^pi_[A-Za-z0-9_]{1,252}$/.test(input.paymentReference) &&
    validAmount(input.amountMinor) &&
    currency.safeParse(input.currency).success
  );
}

function refundReceipt(
  raw: unknown,
  input: Readonly<RefundExpectation>,
  reference?: string,
): RefundReceipt {
  const result = refundSchema.safeParse(raw);
  if (!result.success) throw new PaymentProviderError('unconfirmed');
  const value = result.data;
  if (
    !/^re_[A-Za-z0-9_]+$/.test(value.id) ||
    (reference !== undefined && reference !== value.id) ||
    value.currency !== input.currency ||
    value.payment_intent !== input.paymentReference ||
    value.amount !== input.amountMinor ||
    value.metadata.becomuna_refund_id !== input.refundId
  ) {
    throw new PaymentProviderError('unconfirmed');
  }
  const state =
    value.status === 'canceled'
      ? 'cancelled'
      : value.status === 'requires_action'
        ? 'pending'
        : value.status;
  return {
    provider: 'stripe',
    reference: value.id,
    refundId: input.refundId,
    paymentReference: value.payment_intent,
    amountMinor: value.amount,
    currency: value.currency,
    state,
  };
}

/** All amounts and return destinations must originate from authorized owners. */
export function createStripeProvider(
  config: {
    apiKey: string;
    successUrl: string;
    cancelUrl: string;
    connectedAccount?: string;
    /** Inclusive Stripe Tax: tax is calculated within the listed price, so
     * the checkout total stays equal to the invoice. Requires Stripe Tax
     * registrations on the account. */
    automaticTax?: boolean;
    /** Require acceptance of the terms of service set in the Stripe
     * dashboard. */
    requireTerms?: boolean;
    policies?: Partial<CheckoutPolicies>;
    /** Seller payouts through Stripe Connect. Onboarding returns to this
     * https page with the organization added. Not available when the
     * platform itself acts as a connected account. */
    connect?: { returnUrl: string; feeBasisPoints: number };
  },
  request: typeof fetch = fetch,
  clock: () => number = Date.now,
): PaymentProvider {
  const { apiKey, connectedAccount } = config;
  if (
    !/^(sk|rk)_(test|live)_[A-Za-z0-9_]+$/.test(apiKey) ||
    (connectedAccount !== undefined &&
      !stripeConnectedAccountPattern.test(connectedAccount))
  ) {
    throw new Error('Payment provider configuration is invalid');
  }
  if (config.connect && connectedAccount !== undefined) {
    throw new Error('Payment provider configuration is invalid');
  }
  const liveMode = apiKey.split('_')[1] === 'live';
  const connectReturnUrl = config.connect
    ? httpsUrl(config.connect.returnUrl).href
    : undefined;
  const successUrl = httpsUrl(config.successUrl).href;
  const cancelUrl = httpsUrl(config.cancelUrl).href;
  const policy = (value: string | null | undefined) =>
    value ? httpsUrl(value).href : null;
  const policies: CheckoutPolicies = {
    termsUrl: policy(config.policies?.termsUrl),
    refundPolicyUrl: policy(config.policies?.refundPolicyUrl),
    supportUrl: policy(config.policies?.supportUrl),
  };
  const submitMessage = [
    'Becomuna is the merchant of record for this purchase.',
    policies.refundPolicyUrl
      ? `Refunds: [refund policy](${policies.refundPolicyUrl}).`
      : '',
    policies.supportUrl ? `Help: [support](${policies.supportUrl}).` : '',
  ]
    .filter(Boolean)
    .join(' ');

  async function call(
    path: string,
    form?: URLSearchParams,
    key?: string,
  ): Promise<unknown> {
    try {
      const response = await request('https://api.stripe.com/v1/' + path, {
        method: form ? 'POST' : 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
        headers: {
          Authorization: 'Bearer ' + apiKey,
          ...(connectedAccount ? { 'Stripe-Account': connectedAccount } : {}),
          ...(form
            ? { 'Content-Type': 'application/x-www-form-urlencoded' }
            : {}),
          ...(key ? { 'Idempotency-Key': key } : {}),
        },
        ...(form ? { body: form } : {}),
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        const uncertain =
          response.status >= 500 || [408, 409, 429].includes(response.status);
        throw new PaymentProviderError(uncertain ? 'unconfirmed' : 'rejected');
      }
      const value: unknown = await response.json();
      return value;
    } catch (error) {
      if (error instanceof PaymentProviderError) throw error;
      throw new PaymentProviderError('unconfirmed');
    }
  }

  /** Best effort: close the order's other open sessions so an earlier tab
   * cannot also be paid. A payment that still arrives is recorded and kept
   * unallocated for finance review; it is never applied twice. */
  async function expireEarlierSessions(
    orderId: string,
    current: string,
    nowSeconds: number,
  ) {
    try {
      const query = new URLSearchParams({
        status: 'open',
        limit: '100',
        'created[gte]': String(nowSeconds - 24 * 60 * 60),
      });
      const listed = openSessionsSchema.safeParse(
        await call('checkout/sessions?' + query.toString()),
      );
      if (!listed.success) return;
      for (const session of listed.data.data) {
        if (
          session.client_reference_id !== orderId ||
          session.id === current ||
          session.status !== 'open' ||
          !session.id.startsWith('cs_')
        ) {
          continue;
        }
        await call(
          'checkout/sessions/' + session.id + '/expire',
          new URLSearchParams(),
        ).catch(() => undefined);
      }
    } catch {
      // The new session is valid either way.
    }
  }

  const feeBasisPoints = config.connect?.feeBasisPoints ?? 0;
  if (
    !Number.isInteger(feeBasisPoints) ||
    feeBasisPoints < 0 ||
    feeBasisPoints > 10000
  ) {
    throw new Error('Payment provider configuration is invalid');
  }
  const payouts: SellerPayoutProvider | undefined = connectReturnUrl
    ? createPayouts(connectReturnUrl)
    : undefined;

  function createPayouts(returnUrl: string): SellerPayoutProvider {
    const accountPattern = stripeConnectedAccountPattern;
    return {
      account: 'platform' + (liveMode ? ':live' : ':test'),
      feeBasisPoints,
      async createAccount(organizationId) {
        if (!uuidPattern.test(organizationId)) {
          throw new PaymentProviderError('invalid');
        }
        const form = new URLSearchParams({
          type: 'express',
          'capabilities[transfers][requested]': 'true',
          'metadata[becomuna_organization_id]': organizationId,
        });
        const result = connectedAccountSchema.safeParse(
          await call('accounts', form, 'payout-account/' + organizationId),
        );
        if (
          !result.success ||
          !accountPattern.test(result.data.id) ||
          result.data.metadata?.becomuna_organization_id !== organizationId
        ) {
          throw new PaymentProviderError('unconfirmed');
        }
        return { reference: result.data.id };
      },
      async createOnboardingLink(reference, organizationId) {
        if (
          !accountPattern.test(reference) ||
          !uuidPattern.test(organizationId)
        ) {
          throw new PaymentProviderError('invalid');
        }
        const back = new URL(returnUrl);
        back.searchParams.set('organization', organizationId);
        const refresh = new URL(back);
        refresh.searchParams.set('payouts', 'refresh');
        const form = new URLSearchParams({
          account: reference,
          type: 'account_onboarding',
          return_url: back.href,
          refresh_url: refresh.href,
        });
        const result = accountLinkSchema.safeParse(
          await call('account_links', form),
        );
        if (!result.success) throw new PaymentProviderError('unconfirmed');
        const url = new URL(result.data.url);
        if (
          url.protocol !== 'https:' ||
          url.username ||
          url.password ||
          url.port ||
          url.hostname !== 'connect.stripe.com'
        ) {
          throw new PaymentProviderError('unconfirmed');
        }
        return { url: url.href };
      },
      async readAccount(reference) {
        if (!accountPattern.test(reference)) {
          throw new PaymentProviderError('invalid');
        }
        const result = connectedAccountSchema.safeParse(
          await call('accounts/' + reference),
        );
        if (!result.success || result.data.id !== reference) {
          throw new PaymentProviderError('unconfirmed');
        }
        const value = result.data;
        return {
          reference,
          payoutsEnabled:
            value.payouts_enabled === true &&
            value.capabilities?.transfers === 'active',
          detailsSubmitted: value.details_submitted === true,
        };
      },
      async createTransfer(input) {
        if (
          !uuidPattern.test(input.paymentId) ||
          !/^pi_[A-Za-z0-9_]{1,252}$/.test(input.paymentReference) ||
          !accountPattern.test(input.destination) ||
          !validAmount(input.amountMinor) ||
          !validAmount(input.grossMinor) ||
          !currency.safeParse(input.currency).success
        ) {
          throw new PaymentProviderError('invalid');
        }
        // The transfer is funded by the sale's own charge, so it never
        // draws on unrelated platform balance.
        const payment = chargeOfPaymentSchema.safeParse(
          await call('payment_intents/' + input.paymentReference),
        );
        if (
          !payment.success ||
          payment.data.id !== input.paymentReference ||
          payment.data.livemode !== liveMode ||
          payment.data.status !== 'succeeded' ||
          !/^(ch|py)_[A-Za-z0-9_]+$/.test(payment.data.latest_charge)
        ) {
          throw new PaymentProviderError('unconfirmed');
        }
        const form = new URLSearchParams({
          amount: String(input.amountMinor),
          currency: input.currency,
          destination: input.destination,
          source_transaction: payment.data.latest_charge,
          transfer_group: input.paymentReference,
          'metadata[becomuna_payment_id]': input.paymentId,
        });
        // A sale pays at most one seller and one supplier transfer.
        const supplier = input.recipient === 'supplier';
        if (supplier) form.set('metadata[becomuna_recipient]', 'supplier');
        // The idempotency key lasts 24 hours at Stripe. A transfer sent before
        // a record that kept failing for longer is found again here instead
        // of being sent twice.
        const sent = existingTransfersSchema.safeParse(
          await call(
            'transfers?' +
              new URLSearchParams({
                transfer_group: input.paymentReference,
                limit: '100',
              }).toString(),
          ),
        );
        if (!sent.success) throw new PaymentProviderError('unconfirmed');
        const earlier = sent.data.data.find(
          (transfer) =>
            transfer.metadata?.['becomuna_payment_id'] === input.paymentId &&
            (transfer.metadata?.['becomuna_recipient'] === 'supplier') ===
              supplier,
        );
        if (!earlier) {
          // A refund made outside Becomuna is not in the recorded gross; the
          // sale is held for finance instead of paying out refunded money.
          const charge = chargeBalanceSchema.safeParse(
            await call('charges/' + payment.data.latest_charge),
          );
          if (
            !charge.success ||
            charge.data.id !== payment.data.latest_charge
          ) {
            throw new PaymentProviderError('unconfirmed');
          }
          if (
            charge.data.amount - charge.data.amount_refunded <
            input.grossMinor
          ) {
            throw new PaymentProviderError('rejected');
          }
        }
        const result = earlier
          ? transferSchema.safeParse(earlier)
          : transferSchema.safeParse(
              await call(
                'transfers',
                form,
                (supplier ? 'supplier-transfer/' : 'transfer/') +
                  input.paymentId,
              ),
            );
        if (
          !result.success ||
          !/^tr_[A-Za-z0-9_]+$/.test(result.data.id) ||
          result.data.amount !== input.amountMinor ||
          result.data.currency !== input.currency ||
          result.data.destination !== input.destination ||
          result.data.livemode !== liveMode
        ) {
          throw new PaymentProviderError('unconfirmed');
        }
        return { reference: result.data.id };
      },
      async createTransferReversal(input) {
        const source = input.refundId ?? input.disputeId;
        if (
          (input.refundId === undefined) === (input.disputeId === undefined) ||
          !uuidPattern.test(source ?? '') ||
          !/^tr_[A-Za-z0-9_]{1,252}$/.test(input.transferReference) ||
          !validAmount(input.amountMinor)
        ) {
          throw new PaymentProviderError('invalid');
        }
        const form = new URLSearchParams({
          amount: String(input.amountMinor),
          ...(input.refundId
            ? { 'metadata[becomuna_refund_id]': input.refundId }
            : { 'metadata[becomuna_dispute_id]': input.disputeId ?? '' }),
        });
        const prefix =
          input.recipient === 'supplier'
            ? 'supplier-transfer-reversal/'
            : 'transfer-reversal/';
        if (input.recipient === 'supplier') {
          form.set('metadata[becomuna_recipient]', 'supplier');
        }
        const result = transferReversalSchema.safeParse(
          await call(
            'transfers/' + input.transferReference + '/reversals',
            form,
            input.refundId
              ? prefix + input.refundId
              : prefix + 'dispute/' + (input.disputeId ?? ''),
          ),
        );
        if (
          !result.success ||
          !/^trr_[A-Za-z0-9_]+$/.test(result.data.id) ||
          result.data.amount !== input.amountMinor ||
          result.data.transfer !== input.transferReference
        ) {
          throw new PaymentProviderError('unconfirmed');
        }
        return { reference: result.data.id };
      },
    };
  }

  return {
    name: 'stripe',
    policies,
    ...(payouts ? { payouts } : {}),
    async createCheckout(input: Readonly<CheckoutRequest>) {
      if (
        !uuidPattern.test(input.orderId) ||
        !validAmount(input.amountMinor) ||
        !currency.safeParse(input.currency).success ||
        !input.description.trim() ||
        input.description.length > 255 ||
        !keyPattern.test(input.idempotencyKey)
      ) {
        throw new PaymentProviderError('invalid');
      }
      // Return destinations are fixed by configuration; only the order is added.
      const success = new URL(successUrl);
      success.searchParams.set('order', input.orderId);
      const cancel = new URL(cancelUrl);
      cancel.searchParams.set('order', input.orderId);
      if (input.invoiceId !== undefined) {
        if (!uuidPattern.test(input.invoiceId)) {
          throw new PaymentProviderError('invalid');
        }
        success.searchParams.set('invoice', input.invoiceId);
        cancel.searchParams.set('invoice', input.invoiceId);
      }
      const nowSeconds = Math.floor(clock() / 1000);
      const window = Math.floor(nowSeconds / checkoutWindowSeconds);
      const expiresAt =
        (window + 1) * checkoutWindowSeconds + checkoutGraceSeconds;
      const key = input.idempotencyKey + '/w' + window;
      if (!keyPattern.test(key)) throw new PaymentProviderError('invalid');
      const form = new URLSearchParams({
        mode: 'payment',
        expires_at: String(expiresAt),
        success_url: success.href,
        cancel_url: cancel.href,
        client_reference_id: input.orderId,
        'payment_intent_data[metadata][becomuna_order_id]': input.orderId,
        'line_items[0][price_data][currency]': input.currency,
        'line_items[0][price_data][unit_amount]': String(input.amountMinor),
        'line_items[0][price_data][product_data][name]': input.description,
        'line_items[0][quantity]': '1',
        'custom_text[submit][message]': submitMessage,
      });
      if (config.automaticTax) {
        form.set('automatic_tax[enabled]', 'true');
        form.set('line_items[0][price_data][tax_behavior]', 'inclusive');
      }
      if (config.requireTerms) {
        form.set('consent_collection[terms_of_service]', 'required');
      }
      const result = checkoutSchema.safeParse(
        await call('checkout/sessions', form, key),
      );
      if (!result.success) throw new PaymentProviderError('unconfirmed');
      const value = result.data;
      const url = new URL(value.url);
      if (
        !value.id.startsWith('cs_') ||
        value.livemode !== liveMode ||
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.hostname !== 'checkout.stripe.com' ||
        url.port ||
        value.client_reference_id !== input.orderId ||
        value.amount_total !== input.amountMinor ||
        value.currency !== input.currency
      ) {
        throw new PaymentProviderError('unconfirmed');
      }
      await expireEarlierSessions(input.orderId, value.id, nowSeconds);
      return { provider: 'stripe', reference: value.id, url: value.url };
    },
    async readPayment(reference, expected) {
      if (
        !/^pi_[A-Za-z0-9_]{1,252}$/.test(reference) ||
        !uuidPattern.test(expected.orderId) ||
        !validAmount(expected.amountMinor) ||
        !currency.safeParse(expected.currency).success
      ) {
        throw new PaymentProviderError('invalid');
      }
      const result = paymentSchema.safeParse(
        await call('payment_intents/' + reference),
      );
      if (!result.success || result.data.id !== reference) {
        throw new PaymentProviderError('unconfirmed');
      }
      const value = result.data;
      if (
        value.livemode !== liveMode ||
        value.metadata.becomuna_order_id !== expected.orderId ||
        value.currency !== expected.currency ||
        value.amount !== expected.amountMinor ||
        (value.status === 'succeeded' &&
          (!validAmount(value.amount_received) ||
            value.amount_received !== value.amount))
      )
        throw new PaymentProviderError('unconfirmed');
      const state =
        value.status === 'succeeded'
          ? 'succeeded'
          : value.status === 'canceled'
            ? 'cancelled'
            : 'pending';
      return {
        provider: 'stripe',
        reference: value.id,
        orderId: value.metadata.becomuna_order_id,
        amountMinor: value.amount_received,
        currency: value.currency,
        state,
      };
    },
    async createRefund(input: Readonly<RefundRequest>) {
      if (!validRefund(input) || !keyPattern.test(input.idempotencyKey)) {
        throw new PaymentProviderError('invalid');
      }
      const form = new URLSearchParams({
        payment_intent: input.paymentReference,
        amount: String(input.amountMinor),
        'metadata[becomuna_refund_id]': input.refundId,
      });
      return refundReceipt(
        await call('refunds', form, input.idempotencyKey),
        input,
      );
    },
    async readRefund(reference, expected) {
      if (!/^re_[A-Za-z0-9_]{1,252}$/.test(reference) || !validRefund(expected))
        throw new PaymentProviderError('invalid');
      return refundReceipt(
        await call('refunds/' + reference),
        expected,
        reference,
      );
    },
    async readDispute(reference) {
      if (!/^(du|dp)_[A-Za-z0-9_]{1,252}$/.test(reference))
        throw new PaymentProviderError('invalid');
      const result = disputeSchema.safeParse(
        await call('disputes/' + reference),
      );
      if (
        !result.success ||
        result.data.id !== reference ||
        result.data.livemode !== liveMode ||
        !/^pi_[A-Za-z0-9_]+$/.test(result.data.payment_intent) ||
        !validAmount(result.data.amount)
      ) {
        throw new PaymentProviderError('unconfirmed');
      }
      const value = result.data;
      const dueBy = value.evidence_details?.due_by;
      return {
        provider: 'stripe',
        reference: value.id,
        paymentReference: value.payment_intent,
        amountMinor: value.amount,
        currency: value.currency,
        reason: value.reason,
        state: value.status,
        evidenceDueBy:
          typeof dueBy === 'number' && dueBy > 0
            ? new Date(dueBy * 1000).toISOString()
            : null,
      };
    },
    async listSucceededPayments(sinceSeconds, limit) {
      if (
        !Number.isSafeInteger(sinceSeconds) ||
        sinceSeconds < 0 ||
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > 1000
      )
        throw new PaymentProviderError('invalid');
      const found: { reference: string; orderId: string }[] = [];
      let after: string | undefined;
      for (let page = 0; page < 10 && found.length < limit; page += 1) {
        const query = new URLSearchParams({
          limit: '100',
          'created[gte]': String(sinceSeconds),
          ...(after ? { starting_after: after } : {}),
        });
        const result = paymentListSchema.safeParse(
          await call('payment_intents?' + query.toString()),
        );
        if (!result.success) throw new PaymentProviderError('unconfirmed');
        for (const intent of result.data.data) {
          const orderId = intent.metadata?.becomuna_order_id;
          if (
            intent.status === 'succeeded' &&
            /^pi_[A-Za-z0-9_]+$/.test(intent.id) &&
            typeof orderId === 'string' &&
            uuidPattern.test(orderId)
          )
            found.push({
              reference: intent.id,
              orderId: orderId.toLowerCase(),
            });
        }
        after = result.data.data.at(-1)?.id;
        if (!result.data.has_more || !after) break;
      }
      return found.slice(0, limit);
    },
  };
}
