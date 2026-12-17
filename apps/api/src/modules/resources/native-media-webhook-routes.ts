import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { errorSchema } from '../../foundation/http.js';
import type { NativeMediaWebhookAccount } from './native-media-observation.js';
import {
  createNativeMediaReceiptRepository,
  reconcileNativeMediaReceipt,
} from './native-media-receipts.js';

const maxBodyBytes = 1024 * 1024;

/** Unregistered until the receipt migration, restricted worker and provider
 * account binding are accepted. The endpoint never accepts a tenant/account
 * identifier from the payload, path or query. */
export function registerNativeMediaWebhookRoute(
  app: FastifyInstance,
  workerDatabase: Database,
  account: NativeMediaWebhookAccount,
): void {
  const repository = createNativeMediaReceiptRepository(workerDatabase);
  // Scope the raw-body parser to the provider callback. Do not change the
  // existing JSON parser or consume a body before signature verification.
  void app.register((scope, _options, done) => {
    scope.addContentTypeParser(
      'application/webhook+json',
      { parseAs: 'buffer', bodyLimit: maxBodyBytes },
      (_request, body, callback) => callback(null, body),
    );
    scope.post<{ Body: Buffer }>(
      '/api/v1/provider-callbacks/livekit',
      {
        bodyLimit: maxBodyBytes,
        schema: {
          operationId: 'receiveNativeMediaObservation',
          tags: ['Resources'],
          response: {
            401: errorSchema,
            404: errorSchema,
            409: errorSchema,
            503: errorSchema,
          },
        },
      },
      async (request, reply) => {
        reply.header('Cache-Control', 'private, no-store');
        if (!Buffer.isBuffer(request.body)) {
          return reply.code(415).send();
        }
        await reconcileNativeMediaReceipt(
          repository,
          request.body,
          request.headers.authorization,
          account,
        );
        return reply.code(204).send();
      },
    );
    done();
  });
}
