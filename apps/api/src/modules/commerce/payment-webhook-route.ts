import type { FastifyInstance } from 'fastify';
import { createDatabase } from '../../foundation/database.js';
import { errorSchema, uuidPattern } from '../../foundation/http.js';
import { loadPaymentProvider } from './payment-configuration.js';
import { PaymentProviderError } from './payment-provider.js';
import {
  applyPaymentEvent,
  createProviderPaymentRepository,
  paymentWorkerTarget,
  providerAccountLabel,
  type PaymentEventContext,
} from './payment-worker.js';
import { readStripeWebhook } from './stripe-webhook.js';
import {
  filledSettings,
  requiredSettings,
  ServiceSettingsError,
} from '../../foundation/service-settings.js';

const maxBodyBytes = 256 * 1024;

export interface PaymentWebhookTarget {
  secret: string;
  scope: {
    organizationId: string;
    liveMode: boolean;
    connectedAccount?: string;
  };
  context: PaymentEventContext;
  close?: () => Promise<void>;
}

/** Becomuna is the merchant of record: one platform provider account, bound
 * to the configured merchant organization. Nothing in the request selects the
 * tenant, account or mode. Disabled unless explicitly enabled. */
export function loadPaymentWebhookTarget(
  settings: NodeJS.ProcessEnv,
): PaymentWebhookTarget | undefined {
  const environment = filledSettings(settings);
  if (environment['BECOMUNA_PAYMENT_WEBHOOK_ENABLED'] !== '1') {
    return undefined;
  }
  const {
    STRIPE_WEBHOOK_SECRET: secret,
    PAYMENT_MERCHANT_ORGANIZATION_ID: merchant,
    STRIPE_API_KEY: apiKey,
  } = requiredSettings('Payment webhook', environment, [
    'STRIPE_WEBHOOK_SECRET',
    'PAYMENT_MERCHANT_ORGANIZATION_ID',
    'STRIPE_API_KEY',
    'PAYMENT_WORKER_DATABASE_URL',
    'PAYMENT_WORKER_DATABASE_NAME',
  ]);
  const provider = loadPaymentProvider(environment);
  if (
    !provider ||
    !/^whsec_[A-Za-z0-9]{16,}$/.test(secret) ||
    !uuidPattern.test(merchant)
  ) {
    throw new ServiceSettingsError(
      'Payment webhook configuration is invalid: check STRIPE_WEBHOOK_SECRET and PAYMENT_MERCHANT_ORGANIZATION_ID',
    );
  }
  const liveMode = apiKey.split('_')[1] === 'live';
  const connectedAccount = environment['STRIPE_CONNECTED_ACCOUNT'];
  const database = createDatabase(paymentWorkerTarget(environment));
  return {
    secret,
    scope: {
      organizationId: merchant,
      liveMode,
      ...(connectedAccount ? { connectedAccount } : {}),
    },
    context: {
      repository: createProviderPaymentRepository(database, {
        provider: provider.name,
        account: providerAccountLabel(liveMode, connectedAccount),
      }),
      provider,
      account: providerAccountLabel(liveMode, connectedAccount),
    },
    close: () => database.close(),
  };
}

export async function registerPaymentWebhookRoute(
  app: FastifyInstance,
  target: PaymentWebhookTarget | undefined,
): Promise<void> {
  // Keep the raw parser encapsulated; ordinary API JSON parsing is unchanged.
  await app.register((scope, _options, done) => {
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser(
      'application/json',
      { parseAs: 'buffer', bodyLimit: maxBodyBytes },
      (_request, body, callback) => callback(null, body),
    );
    scope.addHook('onClose', async () => {
      await target?.close?.();
    });
    scope.post<{ Body: Buffer }>(
      '/api/v1/providers/stripe/webhook',
      {
        bodyLimit: maxBodyBytes,
        schema: {
          operationId: 'receiveStripePaymentEvent',
          tags: ['Commerce'],
          summary: 'Receive a signed Stripe payment event',
          description:
            'The exact application/json bytes and the Stripe-Signature header authenticate the provider callback. The payment is read back from the provider and matched to the order terms before it is recorded. Not an end-user operation.',
          security: [{ stripeWebhookSignature: [] }],
          headers: {
            type: 'object',
            properties: { 'stripe-signature': { type: 'string' } },
          },
          response: {
            204: { type: 'null' },
            400: errorSchema,
            401: errorSchema,
            409: errorSchema,
            413: errorSchema,
            503: errorSchema,
          },
        },
      },
      async (request, reply) => {
        reply.header('Cache-Control', 'private, no-store');
        const error = (status: number, code: string, message: string) =>
          reply.status(status).send({
            code,
            message,
            correlationId: request.id,
          });
        if (!target) {
          return error(503, 'unavailable', 'Payment events are unavailable.');
        }
        if (!Buffer.isBuffer(request.body)) {
          return error(400, 'invalid_request', 'Invalid payment event body.');
        }
        const signature = request.headers['stripe-signature'];
        let event;
        try {
          event = readStripeWebhook(
            request.body,
            typeof signature === 'string' ? signature : '',
            target.secret,
            target.scope,
          );
        } catch {
          return error(
            401,
            'unauthorized',
            'Payment event authentication failed.',
          );
        }
        if (!event) return reply.status(204).send();
        try {
          const outcome = await applyPaymentEvent(
            {
              ...target.context,
              onFulfillmentError: (orderId) =>
                request.log.warn(
                  { orderId },
                  'paid fulfillment deferred to recovery',
                ),
            },
            event,
          );
          if (outcome === 'unmatched' || outcome === 'conflict') {
            request.log.warn(
              { eventId: event.eventId, outcome },
              'payment event not applied',
            );
            return error(409, 'conflict', 'Payment event was not applied.');
          }
          return reply.status(204).send();
        } catch (cause) {
          if (
            cause instanceof PaymentProviderError &&
            cause.code !== 'unconfirmed'
          ) {
            return error(409, 'conflict', 'Payment event was not applied.');
          }
          return error(
            503,
            'unavailable',
            'Payment event processing is unavailable.',
          );
        }
      },
    );
    done();
  });
}
