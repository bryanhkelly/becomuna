import type { FastifyInstance } from 'fastify';
import { readRequestSelection } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import {
  collectionSchemaOf,
  errorSchema,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import { createSisService } from './service.js';

const personalHistory = collectionSchemaOf(
  recordSchemaOf({
    id: uuidSchema,
    enrollmentId: uuidSchema,
    learnerId: uuidSchema,
    operationId: uuidSchema,
    operationName: { type: 'string' },
    attendanceDate: { type: 'string', format: 'date' },
    state: { type: 'string' },
    recordedBy: uuidSchema,
    isCurrent: { type: 'boolean' },
    supersedesId: { ...uuidSchema, nullable: true },
  }),
);

const roster = collectionSchemaOf(
  recordSchemaOf({
    enrollmentId: uuidSchema,
    learnerId: uuidSchema,
    givenName: { type: 'string' },
    familyName: { type: 'string' },
    deploymentId: uuidSchema,
    deploymentName: { type: 'string' },
    attendanceId: { ...uuidSchema, nullable: true },
    attendanceState: { type: 'string', nullable: true },
    presenceIds: { type: 'array', items: uuidSchema },
  }),
);

/** Register from registerSisRoutes only after forward migration promotion.
 * This is the canonical recording roster, not expected-attendance policy.
 */
export function registerAttendanceRecordingRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createSisService(database);
  app.get(
    '/api/v1/me/daily-attendance',
    {
      schema: {
        operationId: 'listMyDailyAttendance',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: {
          ...pageQuerySchema,
          properties: {
            ...pageQuerySchema.properties,
            operationId: uuidSchema,
          },
        },
        response: {
          200: personalHistory,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.personalAttendance(
        bearerCredential(request.headers.authorization),
        request.query as {
          operationId?: string;
          limit?: number;
          cursor?: string;
        },
      );
    },
  );
  app.get(
    '/api/v1/daily-attendance/recording-roster',
    {
      schema: {
        operationId: 'listDailyAttendanceRecordingRoster',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: {
          ...pageQuerySchema,
          required: ['operationId', 'date'],
          properties: {
            ...pageQuerySchema.properties,
            operationId: uuidSchema,
            date: { type: 'string', format: 'date' },
          },
        },
        response: {
          200: roster,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.attendanceRecordingRoster(
        bearerCredential(request.headers.authorization),
        request.query as {
          operationId: string;
          date: string;
          limit?: number;
          cursor?: string;
        },
        readRequestSelection(request.headers).siteId,
      );
    },
  );
}
