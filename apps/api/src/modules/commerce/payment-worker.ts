import type { Database, DatabaseTarget } from '../../foundation/database.js';
import { createHash } from 'node:crypto';
import { deterministicId } from '../../foundation/identity.js';
import { uuidPattern } from '../../foundation/http.js';
import {
  PaymentProviderError,
  type DisputeState,
  type PaymentProvider,
} from './payment-provider.js';
import type { PaymentEvent } from './stripe-webhook.js';

/** Explicit worker database target shared by the provider callback and the
 * fulfillment recovery job. Never the application principal. */
export function paymentWorkerTarget(
  environment: NodeJS.ProcessEnv,
): DatabaseTarget {
  const connectionString = environment['PAYMENT_WORKER_DATABASE_URL'];
  const databaseName = environment['PAYMENT_WORKER_DATABASE_NAME'];
  if (!connectionString || !databaseName) {
    throw new Error('An explicit payment worker target is required');
  }
  return {
    connectionString,
    databaseName,
    runtimeRole: 'becomuna_payment_worker_runtime',
    appRole: 'becomuna_payment_worker',
    poolMax: 2,
  };
}

export interface ProviderPurchaseTerms {
  orderId: string;
  invoiceId: string;
  amount: string;
  currency: string;
  minorUnits: number;
  orderState: string;
  fulfilled: boolean;
  /** An organization's curriculum order is fulfilled by its seller. */
  buyerKind?: 'person' | 'organization';
}

export interface ProviderPaymentRecord {
  provider: string;
  account: string;
  eventId: string;
  payloadDigest: string;
  orderId: string;
  paymentReference: string;
  amount: string;
  currency: string;
}

export interface RecordedProviderPayment {
  paymentId: string;
  allocationId: string | null;
  outstanding: string | null;
  replayed: boolean;
}

export interface ProviderRefundTerms {
  refundId: string;
  paymentReference: string;
  provider: string;
  account: string;
  amount: string;
  currency: string;
  minorUnits: number;
  state: string;
}

export type ProviderRefundState =
  'pending' | 'settled' | 'failed' | 'cancelled';

export interface ProviderRefundRecord {
  provider: string;
  account: string;
  eventId: string;
  payloadDigest: string;
  refundId: string;
  refundReference: string;
  state: ProviderRefundState;
}

export interface ProviderDisputeRecord {
  provider: string;
  account: string;
  eventId: string;
  payloadDigest: string;
  paymentReference: string;
  disputeReference: string;
  amountMinor: number;
  currency: string;
  reason: string;
  state: DisputeState;
  evidenceDueBy: string | null;
}

export interface PaymentHealthSignal {
  signal: string;
  count: number;
  oldestAt: string | null;
}

export interface ProviderPaymentRepository {
  terms(orderId: string): Promise<ProviderPurchaseTerms | undefined>;
  record(input: ProviderPaymentRecord): Promise<RecordedProviderPayment>;
  refundTerms(refundId: string): Promise<ProviderRefundTerms | undefined>;
  recordRefund(
    input: ProviderRefundRecord,
  ): Promise<{ state: string; replayed: boolean }>;
  recordDispute(
    input: ProviderDisputeRecord,
  ): Promise<{ disputeId: string; state: string; replayed: boolean }>;
  recordedPayments(references: string[]): Promise<Set<string>>;
  health(): Promise<PaymentHealthSignal[]>;
  fulfill(orderId: string): Promise<{ fulfillmentId: string; state: string }>;
  listUnfulfilled(limit: number): Promise<string[]>;
}

export function createProviderPaymentRepository(
  database: Database,
  scope: { provider: string; account: string },
): ProviderPaymentRepository {
  return {
    recordedPayments(references) {
      if (references.length === 0) return Promise.resolve(new Set());
      return database.run({ readOnly: true }, async (sql) => {
        const result = await sql.query<{ payment_reference: string }>(
          `SELECT payment_reference
           FROM becomuna_auth.provider_recorded_payments($1,$2,$3::text[])`,
          [scope.provider, scope.account, references.slice(0, 500)],
        );
        return new Set(result.rows.map((row) => row.payment_reference));
      });
    },
    health() {
      return database.run({ readOnly: true }, async (sql) => {
        const result = await sql.query<{
          signal: string;
          item_count: string;
          oldest_at: Date | null;
        }>(
          `SELECT signal, item_count::text, oldest_at
           FROM becomuna_auth.provider_payment_health($1,$2)`,
          [scope.provider, scope.account],
        );
        return result.rows.map((row) => ({
          signal: row.signal,
          count: Number(row.item_count),
          oldestAt: row.oldest_at ? row.oldest_at.toISOString() : null,
        }));
      });
    },
    terms(orderId) {
      return database.run({ readOnly: true }, async (sql) => {
        const result = await sql.query<{
          order_id: string;
          invoice_id: string;
          amount: string;
          currency: string;
          minor_units: number;
          order_state: string;
          fulfilled: boolean;
          buyer_kind: string;
        }>(
          `SELECT order_id, invoice_id, amount::text, currency, minor_units,
                  order_state, fulfilled, buyer_kind
           FROM becomuna_auth.provider_purchase_terms($1)`,
          [orderId],
        );
        const row = result.rows[0];
        if (!row || result.rows.length !== 1) return undefined;
        return {
          orderId: row.order_id,
          invoiceId: row.invoice_id,
          amount: row.amount,
          currency: row.currency,
          minorUnits: Number(row.minor_units),
          orderState: row.order_state,
          fulfilled: row.fulfilled,
          buyerKind:
            row.buyer_kind === 'organization' ? 'organization' : 'person',
        };
      });
    },
    record(input) {
      const paymentId = deterministicId([
        'provider-payment',
        input.provider,
        input.account,
        input.paymentReference,
      ]);
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{
          payment_id: string;
          allocation_id: string | null;
          outstanding: string | null;
          replayed: boolean;
        }>(
          `SELECT payment_id, allocation_id, outstanding::text, replayed
           FROM becomuna_auth.record_provider_payment(
             $1,$2,$3,$4,$5,$6,$7::numeric,$8,$9,$10,$11)`,
          [
            input.provider,
            input.account,
            input.eventId,
            input.payloadDigest,
            input.orderId,
            input.paymentReference,
            input.amount,
            input.currency,
            deterministicId([
              'provider-payment-event',
              input.provider,
              input.account,
              input.eventId,
            ]),
            paymentId,
            deterministicId(['provider-payment-allocation', paymentId]),
          ],
        );
        const row = result.rows[0];
        if (!row) throw new Error('Provider payment was not recorded');
        return {
          paymentId: row.payment_id,
          allocationId: row.allocation_id,
          outstanding: row.outstanding,
          replayed: row.replayed,
        };
      });
    },
    refundTerms(refundId) {
      return database.run({ readOnly: true }, async (sql) => {
        const result = await sql.query<{
          refund_id: string;
          payment_reference: string;
          provider: string;
          provider_account: string;
          amount: string;
          currency: string;
          minor_units: number;
          state: string;
        }>(
          `SELECT refund_id, payment_reference, provider, provider_account,
                  amount::text, currency, minor_units, state
           FROM becomuna_auth.provider_refund_terms($1)`,
          [refundId],
        );
        const row = result.rows[0];
        if (!row || result.rows.length !== 1) return undefined;
        return {
          refundId: row.refund_id,
          paymentReference: row.payment_reference,
          provider: row.provider,
          account: row.provider_account,
          amount: row.amount,
          currency: row.currency,
          minorUnits: Number(row.minor_units),
          state: row.state,
        };
      });
    },
    recordRefund(input) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{ state: string; replayed: boolean }>(
          `SELECT state, replayed
           FROM becomuna_auth.record_provider_refund($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            input.provider,
            input.account,
            input.eventId,
            input.payloadDigest,
            input.refundId,
            input.refundReference,
            input.state,
            deterministicId([
              'provider-payment-event',
              input.provider,
              input.account,
              input.eventId,
            ]),
          ],
        );
        const row = result.rows[0];
        if (!row) throw new Error('Provider refund was not recorded');
        return { state: row.state, replayed: row.replayed };
      });
    },
    recordDispute(input) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{
          dispute_id: string;
          state: string;
          replayed: boolean;
        }>(
          `SELECT dispute_id, state, replayed
           FROM becomuna_auth.record_provider_dispute(
             $1,$2,$3,$4,$5,$6,$7::bigint,$8,$9,$10,$11::timestamptz,$12,$13)`,
          [
            input.provider,
            input.account,
            input.eventId,
            input.payloadDigest,
            input.paymentReference,
            input.disputeReference,
            input.amountMinor,
            input.currency,
            input.reason,
            input.state,
            input.evidenceDueBy,
            deterministicId([
              'provider-payment-event',
              input.provider,
              input.account,
              input.eventId,
            ]),
            deterministicId([
              'provider-dispute',
              input.provider,
              input.account,
              input.disputeReference,
            ]),
          ],
        );
        const row = result.rows[0];
        if (!row) throw new Error('Provider dispute was not recorded');
        return {
          disputeId: row.dispute_id,
          state: row.state,
          replayed: row.replayed,
        };
      });
    },
    fulfill(orderId) {
      const requestId = deterministicId(['provider-fulfillment', orderId]);
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{
          fulfillment_id: string;
          state: string;
        }>(
          `SELECT fulfillment_id, state
           FROM becomuna_auth.fulfill_settled_personal_purchase($1,$2,$3,$4)`,
          [
            orderId,
            deterministicId(['provider-entitlement', requestId]),
            deterministicId(['provider-fulfillment-row', requestId]),
            requestId,
          ],
        );
        const row = result.rows[0];
        if (!row) throw new Error('Purchase was not fulfilled');
        return { fulfillmentId: row.fulfillment_id, state: row.state };
      });
    },
    listUnfulfilled(limit) {
      return database.run({ readOnly: true }, async (sql) => {
        const result = await sql.query<{ order_id: string }>(
          'SELECT order_id FROM becomuna_auth.list_unfulfilled_settled_purchases($1)',
          [limit],
        );
        return result.rows.map((row) => row.order_id);
      });
    },
  };
}

/** Provider account scope of the payment worker, from the same configuration
 * as the webhook endpoint. */
export function paymentWorkerScope(environment: NodeJS.ProcessEnv): {
  provider: string;
  account: string;
} {
  const apiKey = environment['STRIPE_API_KEY'] ?? '';
  if (!/^(sk|rk)_(test|live)_/.test(apiKey))
    throw new Error('Payment provider configuration is incomplete');
  return {
    provider: 'stripe',
    account: providerAccountLabel(
      apiKey.split('_')[1] === 'live',
      environment['STRIPE_CONNECTED_ACCOUNT'] || undefined,
    ),
  };
}

/** Exact decimal to provider minor units; refuses any loss of precision. */
export function minorUnits(amount: string, digits: number): number {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(amount);
  if (!match || !Number.isInteger(digits) || digits < 0 || digits > 4) {
    throw new PaymentProviderError('invalid');
  }
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  if (/[^0]/.test(fraction.slice(digits))) {
    throw new PaymentProviderError('invalid');
  }
  const value = BigInt(whole + fraction.slice(0, digits).padEnd(digits, '0'));
  if (value <= 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new PaymentProviderError('invalid');
  }
  return Number(value);
}

/** Provider account label: the Becomuna merchant-of-record platform account,
 * or a connected account when explicitly configured, separated by mode. */
export function providerAccountLabel(
  liveMode: boolean,
  connectedAccount?: string,
): string {
  return (connectedAccount ?? 'platform') + (liveMode ? ':live' : ':test');
}

export type PaymentEventOutcome =
  'recorded' | 'replayed' | 'ignored' | 'unmatched' | 'conflict';

export interface PaymentEventContext {
  repository: ProviderPaymentRepository;
  provider: PaymentProvider;
  account: string;
  onFulfillmentError?: (orderId: string, error: unknown) => void;
}

/** Classify a refused ledger command. The worker database translates
 * PostgreSQL errors into API errors; raw driver codes are accepted too.
 * Unknown failures (including serialization retries) are rethrown so the
 * provider redelivers. */
function refusal(error: unknown): 'unmatched' | 'conflict' | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'P0002' || code === 'not_found') return 'unmatched';
  if (
    code === '23505' ||
    code === '23514' ||
    code === 'conflict' ||
    code === 'invalid_precondition'
  )
    return 'conflict';
  return undefined;
}

/** Apply one authenticated provider event. The callback is never trusted for
 * amounts: the order terms come from the database and the payment is read
 * back from the provider before any ledger effect. Fulfillment runs after the
 * payment commits; its failure is left to the recovery job. */
export async function applyPaymentEvent(
  context: PaymentEventContext,
  event: PaymentEvent,
): Promise<PaymentEventOutcome> {
  if (event.kind.startsWith('refund.')) return applyRefundEvent(context, event);
  if (event.kind.startsWith('charge.dispute.'))
    return applyDisputeEvent(context, event);
  if (event.kind !== 'payment_intent.succeeded') return 'ignored';
  const orderId = event.orderId;
  if (!orderId || !uuidPattern.test(orderId)) return 'ignored';
  const terms = await context.repository.terms(orderId);
  if (!terms) return 'unmatched';
  const receipt = await context.provider.readPayment(event.reference, {
    orderId,
    amountMinor: minorUnits(terms.amount, terms.minorUnits),
    currency: terms.currency.toLowerCase(),
  });
  if (receipt.state !== 'succeeded') return 'ignored';
  let recorded: RecordedProviderPayment;
  try {
    recorded = await context.repository.record({
      provider: context.provider.name,
      account: context.account,
      eventId: event.eventId,
      payloadDigest: event.signalHash,
      orderId,
      paymentReference: receipt.reference,
      amount: terms.amount,
      currency: terms.currency,
    });
  } catch (error) {
    const outcome = refusal(error);
    if (outcome) return outcome;
    throw error;
  }
  if (
    terms.buyerKind !== 'organization' &&
    recorded.allocationId &&
    /^0(?:\.0+)?$/.test(recorded.outstanding ?? '')
  ) {
    try {
      await context.repository.fulfill(orderId);
    } catch (error) {
      context.onFulfillmentError?.(orderId, error);
    }
  }
  return recorded.replayed ? 'replayed' : 'recorded';
}

const refundStates: Record<string, ProviderRefundState> = {
  pending: 'pending',
  succeeded: 'settled',
  failed: 'failed',
  cancelled: 'cancelled',
};

/** Record the provider's current refund state, read back against the refund
 * Becomuna requested. Access is revoked only by finance reconciliation. */
async function applyRefundEvent(
  context: PaymentEventContext,
  event: PaymentEvent,
): Promise<PaymentEventOutcome> {
  const refundId = event.refundId;
  if (!refundId || !uuidPattern.test(refundId)) return 'ignored';
  const terms = await context.repository.refundTerms(refundId);
  if (
    !terms ||
    terms.provider !== context.provider.name ||
    terms.account !== context.account
  )
    return 'unmatched';
  const receipt = await context.provider.readRefund(event.reference, {
    refundId,
    paymentReference: terms.paymentReference,
    amountMinor: minorUnits(terms.amount, terms.minorUnits),
    currency: terms.currency.toLowerCase(),
  });
  const state = refundStates[receipt.state];
  if (!state) return 'ignored';
  try {
    const recorded = await context.repository.recordRefund({
      provider: context.provider.name,
      account: context.account,
      eventId: event.eventId,
      payloadDigest: event.signalHash,
      refundId,
      refundReference: receipt.reference,
      state,
    });
    return recorded.replayed ? 'replayed' : 'recorded';
  } catch (error) {
    const outcome = refusal(error);
    if (outcome) return outcome;
    throw error;
  }
}

/** Record the provider's current dispute state against the recorded settled
 * payment it names. Becomuna is merchant of record: a dispute is flagged for
 * finance and never revokes access or moves allocations by itself. */
async function applyDisputeEvent(
  context: PaymentEventContext,
  event: PaymentEvent,
): Promise<PaymentEventOutcome> {
  const receipt = await context.provider.readDispute(event.reference);
  try {
    const recorded = await context.repository.recordDispute({
      provider: context.provider.name,
      account: context.account,
      eventId: event.eventId,
      payloadDigest: event.signalHash,
      paymentReference: receipt.paymentReference,
      disputeReference: receipt.reference,
      amountMinor: receipt.amountMinor,
      currency: receipt.currency.toUpperCase(),
      reason: receipt.reason,
      state: receipt.state,
      evidenceDueBy: receipt.evidenceDueBy,
    });
    return recorded.replayed ? 'replayed' : 'recorded';
  } catch (error) {
    const outcome = refusal(error);
    if (outcome) return outcome;
    throw error;
  }
}

/** Complete fulfillment for settled orders whose fulfillment did not finish. */
export async function recoverPaidFulfillment(
  repository: ProviderPaymentRepository,
  limit = 20,
): Promise<{ fulfilled: string[]; failed: string[] }> {
  const fulfilled: string[] = [];
  const failed: string[] = [];
  for (const orderId of await repository.listUnfulfilled(limit)) {
    try {
      await repository.fulfill(orderId);
      fulfilled.push(orderId);
    } catch {
      failed.push(orderId);
    }
  }
  return { fulfilled, failed };
}

export interface ReconciliationReport {
  checked: number;
  /** Provider payments that were missing from the ledger and are now recorded. */
  recovered: string[];
  /** Provider payments still missing or refused; each needs a person. */
  unresolved: { reference: string; outcome: string }[];
  fulfillment: { fulfilled: string[]; failed: string[] };
  signals: PaymentHealthSignal[];
  alert: boolean;
}

/** Compare recent provider payments with the ledger. A payment whose webhook
 * was lost is applied through the same readback path as the webhook, with a
 * reconciliation event identity. Then retry fulfillment and report conditions
 * that need finance. Safe to repeat. */
export async function reconcileProviderPayments(
  context: PaymentEventContext,
  options: { sinceSeconds: number; limit?: number },
): Promise<ReconciliationReport> {
  const payments = await context.provider.listSucceededPayments(
    options.sinceSeconds,
    options.limit ?? 500,
  );
  const recorded = await context.repository.recordedPayments(
    payments.map((payment) => payment.reference),
  );
  const recovered: string[] = [];
  const unresolved: { reference: string; outcome: string }[] = [];
  for (const payment of payments) {
    if (recorded.has(payment.reference)) continue;
    const eventId = 'reconcile_' + payment.reference;
    try {
      const outcome = await applyPaymentEvent(context, {
        provider: context.provider.name,
        eventId,
        reference: payment.reference,
        kind: 'payment_intent.succeeded',
        liveMode: context.account.endsWith(':live'),
        occurredAt: new Date().toISOString(),
        replayKey: createHash('sha256').update(eventId).digest('hex'),
        signalHash: createHash('sha256')
          .update(JSON.stringify(['reconcile', payment.reference]))
          .digest('hex'),
        orderId: payment.orderId,
      });
      if (outcome === 'recorded' || outcome === 'replayed')
        recovered.push(payment.reference);
      else unresolved.push({ reference: payment.reference, outcome });
    } catch {
      unresolved.push({ reference: payment.reference, outcome: 'error' });
    }
  }
  const fulfillment = await recoverPaidFulfillment(context.repository, 100);
  const signals = await context.repository.health();
  return {
    checked: payments.length,
    recovered,
    unresolved,
    fulfillment,
    signals,
    alert:
      unresolved.length > 0 ||
      fulfillment.failed.length > 0 ||
      signals.length > 0,
  };
}
