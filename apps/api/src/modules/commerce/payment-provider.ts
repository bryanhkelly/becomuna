/** Minor units are exact integers; conversion from ledger decimals is owned
 * by Commerce. A checkout or refund receipt is not ledger settlement.
 */
export interface PaymentExpectation {
  orderId: string;
  amountMinor: number;
  currency: string;
}

export interface CheckoutRequest extends PaymentExpectation {
  description: string;
  /** Added to the configured return destinations so the buyer can read the receipt. */
  invoiceId?: string;
  idempotencyKey: string;
}

export interface CheckoutReceipt {
  provider: string;
  reference: string;
  url: string;
}

export interface PaymentReceipt {
  provider: string;
  reference: string;
  orderId: string;
  amountMinor: number;
  currency: string;
  state: 'pending' | 'succeeded' | 'cancelled' | 'failed';
}

export interface RefundExpectation {
  currency: string;
  refundId: string;
  paymentReference: string;
  amountMinor: number;
}

export interface RefundRequest extends RefundExpectation {
  idempotencyKey: string;
}

export interface RefundReceipt {
  provider: string;
  reference: string;
  refundId: string;
  paymentReference: string;
  amountMinor: number;
  currency: string;
  state: 'pending' | 'succeeded' | 'failed' | 'cancelled';
}

export type DisputeState =
  | 'warning_needs_response'
  | 'warning_under_review'
  | 'warning_closed'
  | 'needs_response'
  | 'under_review'
  | 'won'
  | 'lost'
  | 'prevented';

/** Current provider dispute (chargeback) state, read back from the provider. */
export interface DisputeReceipt {
  provider: string;
  reference: string;
  paymentReference: string;
  amountMinor: number;
  currency: string;
  reason: string;
  state: DisputeState;
  evidenceDueBy: string | null;
}

/** Merchant-of-record policies shown before payment. Owner-supplied https
 * URLs; Becomuna does not author policy text. */
export interface CheckoutPolicies {
  termsUrl: string | null;
  refundPolicyUrl: string | null;
  supportUrl: string | null;
}

export interface PaymentProvider {
  readonly name: string;
  readonly policies?: CheckoutPolicies;
  createCheckout(input: Readonly<CheckoutRequest>): Promise<CheckoutReceipt>;
  readPayment(
    reference: string,
    expected: Readonly<PaymentExpectation>,
  ): Promise<PaymentReceipt>;
  readRefund(
    reference: string,
    expected: Readonly<RefundExpectation>,
  ): Promise<RefundReceipt>;
  createRefund(input: Readonly<RefundRequest>): Promise<RefundReceipt>;
  readDispute(reference: string): Promise<DisputeReceipt>;
  /** Succeeded Becomuna payments created at or after `sinceSeconds`, newest
   * first, at most `limit`. Each is read back again before any effect. */
  listSucceededPayments(
    sinceSeconds: number,
    limit: number,
  ): Promise<{ reference: string; orderId: string }[]>;
}

export class PaymentProviderError extends Error {
  constructor(readonly code: 'invalid' | 'rejected' | 'unconfirmed') {
    super('Payment provider: ' + code);
    this.name = 'PaymentProviderError';
  }
}
