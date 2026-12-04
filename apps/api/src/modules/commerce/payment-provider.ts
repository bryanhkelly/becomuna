/** Minor units are exact integers; conversion from ledger decimals is owned
 * by Commerce. A checkout or refund receipt is not ledger settlement.
 */
export interface CheckoutRequest {
  orderId: string;
  amountMinor: number;
  currency: string;
  description: string;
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

export interface RefundRequest {
  refundId: string;
  paymentReference: string;
  amountMinor: number;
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

export interface PaymentProvider {
  readonly name: string;
  createCheckout(input: Readonly<CheckoutRequest>): Promise<CheckoutReceipt>;
  readPayment(reference: string): Promise<PaymentReceipt>;
  createRefund(input: Readonly<RefundRequest>): Promise<RefundReceipt>;
}

export class PaymentProviderError extends Error {
  constructor(readonly code: 'invalid' | 'rejected' | 'unconfirmed') {
    super('Payment provider: ' + code);
    this.name = 'PaymentProviderError';
  }
}
