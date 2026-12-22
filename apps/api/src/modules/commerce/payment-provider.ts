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

/** Connected seller account status, read back from the provider. */
export interface PayoutAccountStatus {
  reference: string;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
}

/** Who a transfer pays: the seller of the sale, or the curriculum supplier
 * whose accepted share of it Becomuna pays directly. Defaults to seller. */
export type TransferRecipient = 'seller' | 'supplier';

export interface SellerTransferRequest {
  /** Becomuna payment whose net share is transferred; one transfer each. */
  paymentId: string;
  recipient?: TransferRecipient;
  paymentReference: string;
  destination: string;
  amountMinor: number;
  currency: string;
  /** What Becomuna holds of the payment after the refunds and lost disputes
   * it has recorded. A transfer is refused while the provider shows less kept
   * on the charge: a refund made outside Becomuna. */
  grossMinor: number;
}

/** The seller share of a refund, or of a dispute lost after the transfer,
 * is taken back. Exactly one of `refundId` and `disputeId`. */
export type TransferReversalRequest = (
  | { refundId: string; disputeId?: never }
  | { disputeId: string; refundId?: never }
) & {
  transferReference: string;
  amountMinor: number;
  recipient?: TransferRecipient;
};

/** Merchant-of-record seller payouts through connected provider accounts
 * ("separate charges and transfers"). Present only when configured. */
export interface SellerPayoutProvider {
  /** Provider account scope label, the same as the payment worker's. */
  readonly account: string;
  /** Platform fee in basis points, copied onto each new payout account. */
  readonly feeBasisPoints: number;
  createAccount(organizationId: string): Promise<{ reference: string }>;
  /** Single-use provider onboarding page for the seller's finance staff. */
  createOnboardingLink(
    reference: string,
    organizationId: string,
  ): Promise<{ url: string }>;
  readAccount(reference: string): Promise<PayoutAccountStatus>;
  createTransfer(
    input: Readonly<SellerTransferRequest>,
  ): Promise<{ reference: string }>;
  createTransferReversal(
    input: Readonly<TransferReversalRequest>,
  ): Promise<{ reference: string }>;
}

export interface PaymentProvider {
  readonly name: string;
  readonly policies?: CheckoutPolicies;
  readonly payouts?: SellerPayoutProvider;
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
