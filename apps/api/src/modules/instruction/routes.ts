import type { FastifyInstance } from 'fastify';
import { bearerCredential } from '../../foundation/identity.js';
import {
  errorSchema,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { createInstructionService } from './service.js';
import type { Database } from '../../foundation/database.js';

const presenceBody = {
  type: 'object',
  additionalProperties: false,
  required: ['enrollmentId', 'presenceId'],
  properties: {
    enrollmentId: uuidSchema,
    presenceId: uuidSchema,
  },
} as const;

const attendanceBody = {
  type: 'object',
  additionalProperties: false,
  required: ['revisionId', 'state'],
  properties: {
    revisionId: uuidSchema,
    expectedHead: { ...uuidSchema, nullable: true },
    state: { type: 'string', minLength: 1, maxLength: 32 },
  },
} as const;

const collection = {
  type: 'object',
  additionalProperties: false,
  required: ['items', 'nextCursor'],
  properties: {
    items: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
    },
    nextCursor: { type: 'string', nullable: true },
  },
} as const;

export function registerInstructionRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createInstructionService(database);
  app.get(
    '/api/v1/teaching-classes',
    {
      schema: {
        operationId: 'listTeachingClasses',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: {
          200: collection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
        },
      },
    },
    async (request) =>
      service.teaching(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );
  app.get(
    '/api/v1/learning-classes',
    {
      schema: {
        operationId: 'listLearningClasses',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: { 200: collection, 400: errorSchema, 401: errorSchema },
      },
    },
    async (request) =>
      service.learning(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );
  app.get(
    '/api/v1/classes/:classId/roster',
    {
      schema: {
        operationId: 'getClassRoster',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: collection,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { classId: string };
      return service.roster(
        bearerCredential(request.headers.authorization),
        params.classId,
        request.query as { limit?: number; cursor?: string },
      );
    },
  );
  app.get(
    '/api/v1/classes/:classId/schedule',
    {
      schema: {
        operationId: 'getClassSchedule',
        querystring: pageQuerySchema,
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        response: {
          200: collection,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { classId: string };
      return service.schedule(
        bearerCredential(request.headers.authorization),
        params.classId,
        request.query as { limit?: number; cursor?: string },
      );
    },
  );
  app.post(
    '/api/v1/session-participants/:participantId/attendance',
    {
      schema: {
        operationId: 'recordSessionAttendance',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['participantId'],
          properties: { participantId: uuidSchema },
        },
        body: attendanceBody,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['participantId', 'revisionId', 'state'],
            properties: {
              participantId: uuidSchema,
              revisionId: uuidSchema,
              state: { type: 'string' },
            },
          },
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
    async (request) => {
      const params = request.params as { participantId: string };
      return service.recordAttendance(
        bearerCredential(request.headers.authorization),
        params.participantId,
        request.body as {
          revisionId: string;
          expectedHead?: string | null;
          state: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/supervision-blocks/:blockId/presence/check-in',
    {
      schema: {
        operationId: 'checkInRoomPresence',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['blockId'],
          properties: { blockId: uuidSchema },
        },
        body: presenceBody,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['presenceId', 'blockId', 'enrollmentId', 'state'],
            properties: {
              presenceId: uuidSchema,
              blockId: uuidSchema,
              enrollmentId: uuidSchema,
              state: { type: 'string', enum: ['present'] },
            },
          },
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
    async (request) => {
      const params = request.params as { blockId: string };
      return service.recordPresence(
        bearerCredential(request.headers.authorization),
        params.blockId,
        request.body as { enrollmentId: string; presenceId: string },
        false,
      );
    },
  );

  app.post(
    '/api/v1/supervision-blocks/:blockId/presence/check-out',
    {
      schema: {
        operationId: 'checkOutRoomPresence',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['blockId'],
          properties: { blockId: uuidSchema },
        },
        body: presenceBody,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['presenceId', 'blockId', 'enrollmentId', 'state'],
            properties: {
              presenceId: uuidSchema,
              blockId: uuidSchema,
              enrollmentId: uuidSchema,
              state: { type: 'string', enum: ['departed'] },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { blockId: string };
      return service.recordPresence(
        bearerCredential(request.headers.authorization),
        params.blockId,
        request.body as { enrollmentId: string; presenceId: string },
        true,
      );
    },
  );
  app.get(
    '/api/v1/supervision-assignments',
    {
      schema: {
        operationId: 'listMySupervisionAssignments',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: {
          200: collection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
        },
      },
    },
    async (request) =>
      service.supervision(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );
}

/** WS-00 registers this only after the scoped forward migration is accepted. */
export function registerInstructionDeliveryRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createInstructionService(database);
  app.post(
    '/api/v1/class-sessions/:occurrenceId/open',
    {
      schema: {
        operationId: 'openInstructionalSession',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['runId'],
          properties: {
            runId: uuidSchema,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['runId', 'occurrenceId'],
            properties: { runId: uuidSchema, occurrenceId: uuidSchema },
          },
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
    async (request) => {
      const { occurrenceId } = request.params as { occurrenceId: string };
      const body = request.body as { runId: string };
      return service.openDelivery(
        bearerCredential(request.headers.authorization),
        occurrenceId,
        body.runId,
      );
    },
  );

  app.post(
    '/api/v1/class-sessions/:occurrenceId/finish',
    {
      schema: {
        operationId: 'finishInstructionalSession',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['runId', 'eventId', 'requestId'],
          properties: {
            runId: uuidSchema,
            eventId: uuidSchema,
            requestId: uuidSchema,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['runId', 'occurrenceId'],
            properties: { runId: uuidSchema, occurrenceId: uuidSchema },
          },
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
    async (request) => {
      const { occurrenceId } = request.params as { occurrenceId: string };
      const body = request.body as {
        runId: string;
        eventId: string;
        requestId: string;
      };
      return service.finishDelivery(
        bearerCredential(request.headers.authorization),
        occurrenceId,
        body,
      );
    },
  );

  app.post(
    '/api/v1/supervision-blocks/:blockId/handoff',
    {
      schema: {
        operationId: 'acceptRoomHandoff',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['blockId'],
          properties: { blockId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'outgoingId',
            'incomingId',
            'newPrimaryId',
            'eventId',
            'requestId',
            'reason',
          ],
          properties: {
            outgoingId: uuidSchema,
            incomingId: uuidSchema,
            newPrimaryId: uuidSchema,
            eventId: uuidSchema,
            requestId: uuidSchema,
            reason: { type: 'string', minLength: 1, maxLength: 1000 },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['primaryAssignmentId', 'blockId'],
            properties: {
              primaryAssignmentId: uuidSchema,
              blockId: uuidSchema,
            },
          },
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
    async (request) => {
      const { blockId } = request.params as { blockId: string };
      const body = request.body as {
        outgoingId: string;
        incomingId: string;
        newPrimaryId: string;
        eventId: string;
        requestId: string;
        reason: string;
      };
      return service.acceptHandoff(
        bearerCredential(request.headers.authorization),
        blockId,
        body,
      );
    },
  );
  app.post(
    '/api/v1/classes/:classId/staff-assignments',
    {
      schema: {
        operationId: 'assignClassStaff',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['personId', 'assignmentId', 'role', 'validFrom'],
          properties: {
            personId: uuidSchema,
            assignmentId: uuidSchema,
            role: {
              type: 'string',
              enum: [
                'teacher',
                'instructor',
                'facilitator',
                'tutor',
                'assistant',
                'grader',
              ],
            },
            validFrom: { type: 'string', format: 'date-time' },
            validTo: { type: 'string', format: 'date-time', nullable: true },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['assignmentId', 'classId'],
            properties: { assignmentId: uuidSchema, classId: uuidSchema },
          },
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
    async (request) => {
      const { classId } = request.params as { classId: string };
      return service.assignClassStaff(
        bearerCredential(request.headers.authorization),
        classId,
        request.body as {
          personId: string;
          assignmentId: string;
          role: string;
          validFrom: string;
          validTo?: string | null;
        },
      );
    },
  );

  app.post(
    '/api/v1/classes/:classId/sessions',
    {
      schema: {
        operationId: 'scheduleClassOccurrence',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'occurrenceId',
            'eventId',
            'calendarId',
            'title',
            'startsAt',
            'endsAt',
          ],
          properties: {
            occurrenceId: uuidSchema,
            eventId: uuidSchema,
            calendarId: uuidSchema,
            title: { type: 'string', minLength: 1, maxLength: 250 },
            startsAt: { type: 'string', format: 'date-time' },
            endsAt: { type: 'string', format: 'date-time' },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['occurrenceId', 'classId', 'eventId'],
            properties: {
              occurrenceId: uuidSchema,
              classId: uuidSchema,
              eventId: uuidSchema,
            },
          },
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
    async (request) => {
      const { classId } = request.params as { classId: string };
      return service.scheduleOccurrence(
        bearerCredential(request.headers.authorization),
        classId,
        request.body as {
          occurrenceId: string;
          eventId: string;
          calendarId: string;
          title: string;
          startsAt: string;
          endsAt: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/class-sessions/:occurrenceId/room-reservations',
    {
      schema: {
        operationId: 'reserveInstructionRoom',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['spaceId', 'reservationId'],
          properties: {
            spaceId: uuidSchema,
            reservationId: uuidSchema,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['reservationId', 'occurrenceId', 'spaceId'],
            properties: {
              reservationId: uuidSchema,
              occurrenceId: uuidSchema,
              spaceId: uuidSchema,
            },
          },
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
    async (request) => {
      const { occurrenceId } = request.params as { occurrenceId: string };
      return service.reserveRoom(
        bearerCredential(request.headers.authorization),
        occurrenceId,
        request.body as { spaceId: string; reservationId: string },
      );
    },
  );
  app.post(
    '/api/v1/class-sessions/:occurrenceId/reschedule',
    {
      schema: {
        operationId: 'rescheduleClassOccurrence',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['expectedStart', 'expectedEnd', 'startsAt', 'endsAt'],
          properties: {
            expectedStart: { type: 'string', format: 'date-time' },
            expectedEnd: { type: 'string', format: 'date-time' },
            startsAt: { type: 'string', format: 'date-time' },
            endsAt: { type: 'string', format: 'date-time' },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['occurrenceId', 'state'],
            properties: {
              occurrenceId: uuidSchema,
              state: { type: 'string', enum: ['scheduled'] },
            },
          },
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
    async (request) => {
      const { occurrenceId } = request.params as { occurrenceId: string };
      return service.changeOccurrence(
        bearerCredential(request.headers.authorization),
        occurrenceId,
        request.body as {
          expectedStart: string;
          expectedEnd: string;
          startsAt: string;
          endsAt: string;
        },
        false,
      );
    },
  );

  app.post(
    '/api/v1/class-sessions/:occurrenceId/cancel',
    {
      schema: {
        operationId: 'cancelClassOccurrence',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['expectedStart', 'expectedEnd'],
          properties: {
            expectedStart: { type: 'string', format: 'date-time' },
            expectedEnd: { type: 'string', format: 'date-time' },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['occurrenceId', 'state'],
            properties: {
              occurrenceId: uuidSchema,
              state: { type: 'string', enum: ['cancelled'] },
            },
          },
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
    async (request) => {
      const { occurrenceId } = request.params as { occurrenceId: string };
      return service.changeOccurrence(
        bearerCredential(request.headers.authorization),
        occurrenceId,
        request.body as { expectedStart: string; expectedEnd: string },
        true,
      );
    },
  );
}
