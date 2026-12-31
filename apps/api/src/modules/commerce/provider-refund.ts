import { ApiError } from '../../foundation/errors.js';
import {
  type PaymentProvider,
  PaymentProviderError,
} from './payment-provider.js';
import { minorUnits } from './payment-worker.js';

export interface PendingRefund {
  refund_id: string;
  payment_reference: string;
  amount: string;
  currency: string;
  minor_units: number;
  state: string;
}

/** Sends a pending refund to the payment provider and returns the state to
 * report. The refund settles only from a verified provider event. When the
 * provider declines it, `abandon` releases the amount it held. */
export async function sendRefund(
  paymentProvider: PaymentProvider,
  refund: PendingRefund,
  abandon: () => Promise<unknown>,
): Promise<string> {
  if (refund.state !== 'pending') return refund.state;
  try {
    const receipt = await paymentProvider.createRefund({
      refundId: refund.refund_id,
      paymentReference: refund.payment_reference,
      amountMinor: minorUnits(refund.amount, Number(refund.minor_units)),
      currency: refund.currency.toLowerCase(),
      idempotencyKey: `refund/${refund.refund_id}`,
    });
    return receipt.state === 'failed' ? 'failed' : 'pending';
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error;
    if (error.code === 'unconfirmed') {
      throw new ApiError(
        503,
        'unavailable',
        'The refund outcome is not confirmed yet. Retry with the same request.',
      );
    }
    await abandon();
    throw new ApiError(
      422,
      'invalid_precondition',
      'The payment provider declined this refund.',
    );
  }
}

export function requireRefundProvider(
  paymentProvider: PaymentProvider | undefined,
): PaymentProvider {
  if (paymentProvider) return paymentProvider;
  throw new ApiError(503, 'unavailable', 'Online refunds are unavailable.');
}
