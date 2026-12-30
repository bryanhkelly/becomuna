import type { FastifyInstance } from 'fastify';
import { readRequestSelection } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import {
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import { createSisService } from './service.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const excuseDecision = {
  type: 'string',
  enum: ['approved', 'denied'],
} as const;
const nullableId = { ...uuidSchema, nullable: true } as const;
const reason = { type: 'string', minLength: 1, maxLength: 2000 } as const;
const excuseHistory = collectionSchemaOf(
  recordSchemaOf({
    requestId: uuidSchema,
    attendanceId: uuidSchema,
    enrollmentId: uuidSchema,
    learnerId: uuidSchema,
    learnerName: { type: 'string' },
    operationId: uuidSchema,
    attendanceDate: { type: 'string', format: 'date' },
    requestActorId: uuidSchema,
    requestReason: { type: 'string' },
    reviewId: nullableId,
    decision: { type: 'string', enum: ['pending', 'approved', 'denied'] },
    reviewReason: { type: 'string', nullable: true },
    reviewActorId: nullableId,
    reviewable: { type: 'boolean' },
    requestedAt: { type: 'string', format: 'date-time' },
    reviewedAt: { type: 'string', format: 'date-time', nullable: true },
  }),
);
const excuseErrors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;

const noticeState = {
  type: 'string',
  enum: ['submitted', 'acknowledged', 'withdrawn'],
} as const;
const noticeHistory = collectionSchemaOf(
  recordSchemaOf({
    noticeId: uuidSchema,
    enrollmentId: uuidSchema,
    learnerId: uuidSchema,
    learnerName: { type: 'string' },
    operationId: uuidSchema,
    programName: { type: 'string' },
    attendanceDate: { type: 'string', format: 'date' },
    reportedBy: uuidSchema,
    reason: { type: 'string' },
    state: noticeState,
    resolvedBy: nullableId,
    resolvedAt: { type: 'string', format: 'date-time', nullable: true },
    createdAt: { type: 'string', format: 'date-time' },
  }),
);
const noticeDay = recordSchemaOf({
  enrollmentId: uuidSchema,
  operationId: uuidSchema,
  operationName: { type: 'string' },
  programName: { type: 'string' },
  attendanceDate: { type: 'string', format: 'date' },
  occurrenceIds: { type: 'array', items: uuidSchema },
});
const daySchema = { type: 'string', format: 'date' } as const;
const countSchema = { type: 'string', pattern: '^[0-9]+$' } as const;
const attendanceSummaryDay = recordSchemaOf({
  attendanceDate: daySchema,
  expected: countSchema,
  marked: countSchema,
  unmarked: countSchema,
  present: countSchema,
  late: countSchema,
  partial: countSchema,
  absent: countSchema,
  excused: countSchema,
});

const personalHistory = collectionSchemaOf(
  recordSchemaOf({
    id: uuidSchema,
    enrollmentId: uuidSchema,
    learnerId: uuidSchema,
    operationId: uuidSchema,
    operationName: { type: 'string' },
    attendanceDate: { type: 'string', format: 'date' },
    state: { type: 'string' },
    /** Whether a late or partial day was excused; null when nobody has said. */
    excused: { type: 'boolean', nullable: true },
    /** The school's own code for the day. */
    code: { type: 'string', nullable: true },
    codeName: { type: 'string', nullable: true },
    recordedBy: uuidSchema,
    isCurrent: { type: 'boolean' },
    supersedesId: { ...uuidSchema, nullable: true },
  }),
);

const attendanceState = {
  type: 'string',
  enum: ['present', 'absent', 'late', 'excused', 'partial'],
} as const;
const expectedRoster = collectionSchemaOf(
  recordSchemaOf({
    enrollmentId: uuidSchema,
    learnerId: uuidSchema,
    givenName: { type: 'string' },
    familyName: { type: 'string' },
    deploymentId: uuidSchema,
    deploymentName: { type: 'string' },
    siteIds: { type: 'array', items: uuidSchema },
    occurrenceIds: { type: 'array', items: uuidSchema },
    attendanceId: nullableId,
    attendanceState: { ...attendanceState, nullable: true },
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
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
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
            learnerId: uuidSchema,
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
        request.query,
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
        request.query,
        readRequestSelection(request.headers).siteId,
      );
    },
  );
  app.post(
    '/api/v1/daily-attendance/:attendanceId/excuse-requests',
    {
      schema: {
        operationId: 'submitAttendanceExcuse',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({ attendanceId: uuidSchema }),
        body: recordSchemaOf({ reason, idempotencyKey: idempotencyKeySchema }),
        response: {
          200: recordSchemaOf({
            requestId: uuidSchema,
            decision: { type: 'string', enum: ['pending'] },
          }),
          ...excuseErrors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.submitAttendanceExcuse(
        bearerCredential(request.headers.authorization),
        request.params.attendanceId,
        request.body,
      );
    },
  );
  app.post(
    '/api/v1/attendance-excuses/:requestId/review',
    {
      schema: {
        operationId: 'reviewAttendanceExcuse',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({ requestId: uuidSchema }),
        body: recordSchemaOf({
          operationId: uuidSchema,
          decision: excuseDecision,
          reason,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: recordSchemaOf({
            requestId: uuidSchema,
            reviewId: uuidSchema,
            decision: excuseDecision,
            correctionId: nullableId,
          }),
          ...excuseErrors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.reviewAttendanceExcuse(
        bearerCredential(request.headers.authorization),
        request.params.requestId,
        request.body,
      );
    },
  );
  app.get(
    '/api/v1/me/attendance-excuses',
    {
      schema: {
        operationId: 'listMyAttendanceExcuses',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: {
          ...pageQuerySchema,
          properties: {
            ...pageQuerySchema.properties,
            operationId: uuidSchema,
            learnerId: uuidSchema,
          },
        },
        response: { 200: excuseHistory, ...excuseErrors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.attendanceExcuses(
        bearerCredential(request.headers.authorization),
        request.query,
        true,
      );
    },
  );
  app.get(
    '/api/v1/attendance-excuses',
    {
      schema: {
        operationId: 'listAttendanceExcuses',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: {
          ...pageQuerySchema,
          required: ['operationId'],
          properties: {
            ...pageQuerySchema.properties,
            operationId: uuidSchema,
          },
        },
        response: { 200: excuseHistory, ...excuseErrors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.attendanceExcuses(
        bearerCredential(request.headers.authorization),
        request.query,
        false,
      );
    },
  );
  app.get(
    '/api/v1/daily-attendance/expected',
    {
      schema: {
        operationId: 'listExpectedDailyAttendance',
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
        response: { 200: expectedRoster, ...excuseErrors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.expectedAttendance(
        bearerCredential(request.headers.authorization),
        request.query,
      );
    },
  );
  app.post(
    '/api/v1/daily-attendance/batches',
    {
      schema: {
        operationId: 'recordDailyAttendanceBatch',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: recordSchemaOf({
          operationId: uuidSchema,
          date: { type: 'string', format: 'date' },
          idempotencyKey: idempotencyKeySchema,
          entries: {
            type: 'array',
            minItems: 1,
            maxItems: 50,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['enrollmentId', 'state', 'presenceIds'],
              properties: {
                enrollmentId: uuidSchema,
                state: attendanceState,
                priorAttendanceId: nullableId,
                codeId: uuidSchema,
                presenceIds: {
                  type: 'array',
                  maxItems: 99,
                  uniqueItems: true,
                  items: uuidSchema,
                },
              },
            },
          },
        }),
        response: {
          200: recordSchemaOf({
            batchId: uuidSchema,
            items: {
              type: 'array',
              items: recordSchemaOf({
                enrollmentId: uuidSchema,
                attendanceId: uuidSchema,
                state: attendanceState,
              }),
            },
          }),
          ...excuseErrors,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.recordAttendanceBatch(
        bearerCredential(request.headers.authorization),
        request.body,
      );
    },
  );
  app.get(
    '/api/v1/me/attendance-notice-days',
    {
      schema: {
        operationId: 'listMyAttendanceNoticeDays',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['from', 'to'],
          properties: { learnerId: uuidSchema, from: daySchema, to: daySchema },
        },
        response: {
          200: recordSchemaOf({ items: { type: 'array', items: noticeDay } }),
          ...excuseErrors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.attendanceNoticeDays(
        bearerCredential(request.headers.authorization),
        request.query,
      );
    },
  );
  app.get(
    '/api/v1/me/attendance-absence-notices',
    {
      schema: {
        operationId: 'listMyAttendanceAbsenceNotices',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: {
          ...pageQuerySchema,
          properties: {
            ...pageQuerySchema.properties,
            learnerId: uuidSchema,
            operationId: uuidSchema,
          },
        },
        response: { 200: noticeHistory, ...excuseErrors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.absenceNotices(
        bearerCredential(request.headers.authorization),
        request.query,
        true,
      );
    },
  );
  app.get(
    '/api/v1/attendance-absence-notices',
    {
      schema: {
        operationId: 'listAttendanceAbsenceNotices',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: {
          ...pageQuerySchema,
          required: ['operationId'],
          properties: {
            ...pageQuerySchema.properties,
            operationId: uuidSchema,
          },
        },
        response: { 200: noticeHistory, ...excuseErrors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.absenceNotices(
        bearerCredential(request.headers.authorization),
        request.query,
        false,
      );
    },
  );
  app.post(
    '/api/v1/attendance-absence-notices',
    {
      schema: {
        operationId: 'submitAttendanceAbsenceNotice',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: recordSchemaOf({
          enrollmentId: uuidSchema,
          attendanceDate: daySchema,
          reason,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: recordSchemaOf({ noticeId: uuidSchema }),
          ...excuseErrors,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.submitAbsenceNotice(
        bearerCredential(request.headers.authorization),
        request.body,
      );
    },
  );
  app.post(
    '/api/v1/attendance-absence-notices/:noticeId/resolve',
    {
      schema: {
        operationId: 'resolveAttendanceAbsenceNotice',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({ noticeId: uuidSchema }),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['state', 'idempotencyKey'],
          properties: {
            state: { type: 'string', enum: ['acknowledged', 'withdrawn'] },
            operationId: uuidSchema,
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: {
          200: recordSchemaOf({
            noticeId: uuidSchema,
            resolutionId: uuidSchema,
          }),
          ...excuseErrors,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.resolveAbsenceNotice(
        bearerCredential(request.headers.authorization),
        request.params.noticeId,
        request.body,
      );
    },
  );
  app.get(
    '/api/v1/daily-attendance/period-summary',
    {
      schema: {
        operationId: 'getAttendancePeriodSummary',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: recordSchemaOf({
          operationId: uuidSchema,
          from: daySchema,
          to: daySchema,
        }),
        response: {
          200: recordSchemaOf({
            items: { type: 'array', items: attendanceSummaryDay },
          }),
          ...excuseErrors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.attendancePeriodSummary(
        bearerCredential(request.headers.authorization),
        request.query,
      );
    },
  );
}
