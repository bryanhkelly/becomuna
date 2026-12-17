import type { PaymentProvider } from './payment-provider.js';
import { createStripeProvider } from './stripe.js';

export function loadPaymentProvider(
  env: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): PaymentProvider | undefined {
  const selected = env['PAYMENT_PROVIDER'];
  const apiKey = env['STRIPE_API_KEY'];
  const successUrl = env['STRIPE_SUCCESS_URL'];
  const cancelUrl = env['STRIPE_CANCEL_URL'];
  const connectedAccount = env['STRIPE_CONNECTED_ACCOUNT'];
  if (
    [selected, apiKey, successUrl, cancelUrl, connectedAccount].every(
      (v) => v === undefined,
    )
  ) {
    return undefined;
  }
  if ((selected ?? 'stripe') !== 'stripe') {
    throw new Error('Payment provider is unsupported');
  }
  if (!apiKey || !successUrl || !cancelUrl) {
    throw new Error('Payment provider configuration is incomplete');
  }
  return createStripeProvider(
    {
      apiKey,
      successUrl,
      cancelUrl,
      ...(connectedAccount !== undefined ? { connectedAccount } : {}),
    },
    request,
  );
}
