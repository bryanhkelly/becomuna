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
import type { SchemaTypes } from '../../foundation/schema-types.js';

const siteRoster = collectionSchemaOf(
  recordSchemaOf({
    participantId: uuidSchema,
    occurrenceId: uuidSchema,
    classId: uuidSchema,
    classTitle: { type: 'string' },
    enrollmentId: uuidSchema,
    learnerId: uuidSchema,
    givenName: { type: 'string' },
    familyName: { type: 'string' },
    startsAt: { type: 'string', format: 'date-time' },
    endsAt: { type: 'string', format: 'date-time' },
    sessionState: { type: 'string' },
    revisionId: { ...uuidSchema, nullable: true },
    attendanceState: { type: 'string', nullable: true },
    reason: {
      type: 'string',
      nullable: true,
      description:
        'Why the learner was away, for staff who may read or correct this attendance. Null for learners and families.',
    },
    runId: { ...uuidSchema, nullable: true },
    verificationClosesAt: {
      type: 'string',
      format: 'date-time',
      nullable: true,
    },
    canRecord: { type: 'boolean' },
    /** What the front desk recorded that touches this class, if anything. */
    desk: {
      ...recordSchemaOf({
        kind: { type: 'string', enum: ['arrival', 'departure'] },
        at: { type: 'string', format: 'date-time' },
        backAt: { type: 'string', format: 'date-time', nullable: true },
        excused: { type: 'boolean' },
        suggested: {
          type: 'string',
          enum: ['absent', 'excused', 'late', 'partial'],
        },
      }),
      nullable: true,
    },
  }),
);

const history = collectionSchemaOf(
  recordSchemaOf({
    revisionId: uuidSchema,
    participantId: uuidSchema,
    learnerId: uuidSchema,
    state: { type: 'string' },
    recordedBy: uuidSchema,
    observedAt: { type: 'string', format: 'date-time' },
    isCurrent: { type: 'boolean' },
    reason: {
      type: 'string',
      nullable: true,
      description:
        'Why the learner was away, for staff who may read or correct this attendance. Null for learners and families.',
    },
    supersedesId: { ...uuidSchema, nullable: true },
  }),
);

/** Register from registerInstructionRoutes only after migration promotion. */
export function registerSessionAttendanceReadRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createInstructionService(database);
  app.get(
    '/api/v1/class-sessions/:occurrenceId/attendance-verification',
    {
      schema: {
        operationId: 'getSessionAttendanceVerification',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({ occurrenceId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            requiresVerification: { type: 'boolean' },
            runId: { ...uuidSchema, nullable: true },
            closesAt: { type: 'string', format: 'date-time', nullable: true },
            verificationOpen: { type: 'boolean' },
          }),
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.attendanceVerificationContext(
        bearerCredential(request.headers.authorization),
        request.params.occurrenceId,
      );
    },
  );
  app.get(
    '/api/v1/operations/:operationId/sites/:siteId/session-attendance',
    {
      schema: {
        operationId: 'listSiteSessionAttendance',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({ operationId: uuidSchema, siteId: uuidSchema }),
        querystring: {
          ...pageQuerySchema,
          required: ['date'],
          properties: {
            ...pageQuerySchema.properties,
            date: { type: 'string', format: 'date' },
          },
        },
        response: {
          200: siteRoster,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.siteSessionAttendanceRoster(
        bearerCredential(request.headers.authorization),
        request.params,
        request.query,
      );
    },
  );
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
        request.params.occurrenceId,
        request.query,
      );
    },
  );
}
