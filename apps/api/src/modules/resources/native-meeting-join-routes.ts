import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  idempotencyKeySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  createNativeMeetingJoinService,
  type NativeLiveKitAccountResolver,
} from './native-meeting-join.js';

const record = (properties: Record<string, object>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});

/** Short-lived, no-store participant credential for an authorized join. */
export function registerClassSessionNativeMediaJoinRoute(
  app: FastifyInstance,
  database: Database,
  resolveAccount: NativeLiveKitAccountResolver | undefined,
): void {
  const service = createNativeMeetingJoinService(database, resolveAccount);
  app.post<{
    Params: { occurrenceId: string };
    Body: { idempotencyKey: string };
  }>(
    '/api/v1/class-sessions/:occurrenceId/native-media-join',
    {
      schema: {
        operationId: 'joinClassSessionNativeMedia',
        tags: ['Resources'],
        security: [{ bearerAuth: [] }],
        params: record({ occurrenceId: uuidSchema }),
        body: record({ idempotencyKey: idempotencyKeySchema }),
        response: {
          200: record({
            connectionId: uuidSchema,
            participation: {
              type: 'string',
              enum: ['viewer', 'participant', 'presenter'],
            },
            serverUrl: { type: 'string' },
            participantToken: { type: 'string' },
            expiresAt: { type: 'string', format: 'date-time' },
          }),
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      reply.header('Referrer-Policy', 'no-referrer');
      return service.join(
        bearerCredential(request.headers.authorization),
        request.params.occurrenceId,
        request.body.idempotencyKey,
      );
    },
  );
}
