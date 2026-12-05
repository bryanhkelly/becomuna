import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  collectionSchemaOf,
  errorSchema,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import { createInstructionService } from './service.js';

const history = collectionSchemaOf(
  recordSchemaOf({
    revisionId: uuidSchema,
    participantId: uuidSchema,
    learnerId: uuidSchema,
    state: { type: 'string' },
    recordedBy: uuidSchema,
    observedAt: { type: 'string', format: 'date-time' },
    isCurrent: { type: 'boolean' },
    supersedesId: { ...uuidSchema, nullable: true },
  }),
);

/** Register from registerInstructionRoutes only after migration promotion. */
export function registerSessionAttendanceReadRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createInstructionService(database);
  app.get(
    '/api/v1/class-sessions/:occurrenceId/attendance',
    {
      schema: {
        operationId: 'listInstructionSessionAttendance',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({ occurrenceId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: history,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.sessionAttendanceHistory(
        bearerCredential(request.headers.authorization),
        (request.params as { occurrenceId: string }).occurrenceId,
        request.query as { limit?: number; cursor?: string },
      );
    },
  );
}
