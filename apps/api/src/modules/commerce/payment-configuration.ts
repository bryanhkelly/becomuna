import type { PaymentProvider } from './payment-provider.js';
import { createStripeProvider } from './stripe.js';
import {
  filledSettings,
  requiredSettings,
  ServiceSettingsError,
} from '../../foundation/service-settings.js';

export function loadPaymentProvider(
  settings: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): PaymentProvider | undefined {
  const env = filledSettings(settings);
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
    throw new ServiceSettingsError(
      'Payment provider is unsupported: PAYMENT_PROVIDER must be stripe',
    );
  }
  const required = requiredSettings('Payment provider', env, [
    'STRIPE_API_KEY',
    'STRIPE_SUCCESS_URL',
    'STRIPE_CANCEL_URL',
  ]);
  return createStripeProvider(
    {
      apiKey: required.STRIPE_API_KEY,
      successUrl: required.STRIPE_SUCCESS_URL,
      cancelUrl: required.STRIPE_CANCEL_URL,
      ...(connectedAccount !== undefined ? { connectedAccount } : {}),
      automaticTax: flag(env['STRIPE_AUTOMATIC_TAX'], 'inclusive'),
      requireTerms: flag(env['STRIPE_REQUIRE_TERMS'], '1'),
      policies: {
        termsUrl: env['PAYMENT_TERMS_URL'] || null,
        refundPolicyUrl: env['PAYMENT_REFUND_POLICY_URL'] || null,
        supportUrl: env['PAYMENT_SUPPORT_URL'] || null,
      },
      ...(env['STRIPE_CONNECT_RETURN_URL']
        ? {
            connect: {
              returnUrl: env['STRIPE_CONNECT_RETURN_URL'],
              feeBasisPoints: platformFeeBasisPoints(env),
            },
          }
        : {}),
    },
    request,
  );
}

function flag(value: string | undefined, enabled: string): boolean {
  if (value === undefined || value === '' || value === '0') return false;
  if (value === enabled) return true;
  throw new Error('Payment provider configuration is invalid');
}

/** Platform fee on each online sale, in basis points (100 = 1%). Copied onto
 * a seller's payout account when it is opened. */
export function platformFeeBasisPoints(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const value = env['PAYMENT_PLATFORM_FEE_BPS']?.trim() || '0';
  if (!/^\d{1,5}$/.test(value) || Number(value) > 10000) {
    throw new Error('Payment provider configuration is invalid');
  }
  return Number(value);
}
