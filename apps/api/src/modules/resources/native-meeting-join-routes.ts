import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  idempotencyKeySchema,
  uuidSchema,
  recordSchemaOf as record,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { LiveKitConfiguration } from '../../foundation/livekit.js';
import { createNativeMeetingJoinService } from './native-meeting-join.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

/** Short-lived, no-store participant credential for an authorized join. */
export function registerClassSessionNativeMediaJoinRoute(
  server: FastifyInstance,
  database: Database,
  configuration: LiveKitConfiguration | undefined,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createNativeMeetingJoinService(database, configuration);
  app.post(
    '/api/v1/class-sessions/:occurrenceId/native-media-join',
    {
      schema: {
        operationId: 'joinClassSessionNativeMedia',
        tags: ['Resources'],
        security: [{ bearerAuth: [] }],
        params: record({ occurrenceId: uuidSchema }),
        description:
          'Issues a short-lived credential for the class video. With roomScreen, whoever teaches gets one that only watches, for the screen at the front of a room.',
        body: record(
          {
            idempotencyKey: idempotencyKeySchema,
            roomScreen: { type: 'boolean' },
          },
          ['roomScreen'],
        ),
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
        request.body.roomScreen,
      );
    },
  );
}
