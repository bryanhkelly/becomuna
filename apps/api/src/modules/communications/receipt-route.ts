import type { FastifyInstance } from 'fastify';
import { createDatabase } from '../../foundation/database.js';
import { errorSchema } from '../../foundation/http.js';
import {
  reconcileResendReceipt,
  type CampaignReceiptRepository,
} from './dispatch-receipts.js';
import { createCampaignDispatchRepository } from './dispatch-repository.js';
import { createGuestInvitationDispatchRepository } from './guest-invitation-dispatch.js';
import {
  combinedReceiptRepository,
  createNotificationDigestRepository,
  createNotificationDispatchRepository,
  notificationEmailSettings,
} from './notification-dispatch-repository.js';
import {
  resendWebhookMaxBytes,
  ResendWebhookAuthenticationError,
  ResendWebhookPayloadError,
} from './resend-webhook.js';
import { campaignWorkerTarget } from './worker-configuration.js';
import {
  filledSettings,
  requiredSettings,
  ServiceSettingsError,
} from '../../foundation/service-settings.js';

export interface ResendReceiptTarget {
  secret: string;
  repository: CampaignReceiptRepository;
  close?: () => Promise<void>;
}

export function loadResendReceiptTarget(
  settings: NodeJS.ProcessEnv,
): ResendReceiptTarget | undefined {
  const environment = filledSettings(settings);
  if (environment['BECOMUNA_RESEND_WEBHOOK_ENABLED'] !== '1') {
    return undefined;
  }
  const { RESEND_WEBHOOK_SECRET: secret } = requiredSettings(
    'Email receipts',
    environment,
    [
      'RESEND_WEBHOOK_SECRET',
      'BECOMUNA_COMMUNICATIONS_WORKER_ENABLED',
      'COMMUNICATIONS_WORKER_DATABASE_URL',
      'COMMUNICATIONS_WORKER_DATABASE_NAME',
    ],
  );
  if (
    !/^whsec_[A-Za-z0-9+/=]+$/.test(secret) ||
    Buffer.from(secret.slice(6), 'base64').length < 16
  ) {
    throw new ServiceSettingsError(
      'Resend webhook configuration is invalid: RESEND_WEBHOOK_SECRET',
    );
  }
  const target = campaignWorkerTarget(environment);
  const notifications = notificationEmailSettings(environment);
  const database = createDatabase(target.database);
  const campaigns = createCampaignDispatchRepository(database);
  return {
    secret,
    // Notification receipts are matched only where notification email is on,
    // so a deployment without it keeps the campaign-only behavior.
    repository: notifications
      ? combinedReceiptRepository(
          campaigns,
          createNotificationDispatchRepository(database, notifications),
          createNotificationDigestRepository(database, notifications),
          createGuestInvitationDispatchRepository(database, notifications),
        )
      : campaigns,
    close: () => database.close(),
  };
}

export async function registerResendReceiptRoute(
  app: FastifyInstance,
  target: ResendReceiptTarget | undefined,
): Promise<void> {
  // Keep the raw parser encapsulated; ordinary API JSON parsing is unchanged.
  await app.register((scope, _options, done) => {
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser(
      'application/json',
      { parseAs: 'buffer', bodyLimit: resendWebhookMaxBytes },
      (_request, body, done) => done(null, body),
    );
    scope.addHook('onClose', async () => {
      await target?.close?.();
    });
    scope.post<{ Body: Buffer }>(
      '/api/v1/providers/resend/webhook',
      {
        bodyLimit: resendWebhookMaxBytes,
        schema: {
          operationId: 'receiveResendDeliveryReceipt',
          tags: ['Communications'],
          summary: 'Receive a signed Resend delivery receipt',
          description:
            'The exact application/json bytes and all three Svix headers authenticate the provider callback. Not an end-user operation.',
          security: [{ resendWebhookSignature: [] }],
          headers: {
            type: 'object',
            properties: {
              'svix-id': { type: 'string' },
              'svix-timestamp': { type: 'string' },
              'svix-signature': { type: 'string' },
            },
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
        const error = (status: number, code: string, message: string) =>
          reply.status(status).send({
            code,
            message,
            correlationId: request.id,
          });
        if (!target) {
          return error(
            503,
            'unavailable',
            'Receipt processing is unavailable.',
          );
        }
        if (!Buffer.isBuffer(request.body)) {
          return error(400, 'invalid_request', 'Invalid receipt body.');
        }
        const headers = new Headers();
        for (const name of ['svix-id', 'svix-timestamp', 'svix-signature']) {
          const value = request.headers[name];
          if (typeof value === 'string') headers.set(name, value);
        }
        try {
          const result = await reconcileResendReceipt(
            target.repository,
            request.body,
            headers,
            target.secret,
          );
          if (result === 'unmatched') {
            return error(409, 'conflict', 'Receipt could not be matched.');
          }
          return reply.status(204).send();
        } catch (cause) {
          if (cause instanceof ResendWebhookAuthenticationError) {
            return error(401, 'unauthorized', 'Receipt authentication failed.');
          }
          if (cause instanceof ResendWebhookPayloadError) {
            return error(400, 'invalid_request', 'Invalid receipt payload.');
          }
          return error(
            503,
            'unavailable',
            'Receipt processing is unavailable.',
          );
        }
      },
    );
    done();
  });
}
