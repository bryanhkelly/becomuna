import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  errorSchema,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { createConferenceService } from './service.js';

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

const idempotency = {
  type: 'string',
  pattern: '^[A-Za-z0-9._:-]{8,128}$',
} as const;

const visibility = {
  type: 'string',
  enum: ['staff_private', 'authorized_participants'],
} as const;

export function registerConferenceRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createConferenceService(database);
  app.get(
    '/api/v1/dependents',
    {
      schema: {
        operationId: 'listDependents',
        tags: ['Conferences'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: { 200: collection, 401: errorSchema },
      },
    },
    async (request) =>
      service.dependents(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.get(
    '/api/v1/conference-slots',
    {
      schema: {
        operationId: 'listConferenceSlots',
        tags: ['Conferences'],
        security: [{ bearerAuth: [] }],
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['learnerId'],
          properties: {
            learnerId: uuidSchema,
            limit: { type: 'integer', minimum: 1, maximum: 99 },
            cursor: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
        response: { 200: collection, 401: errorSchema, 404: errorSchema },
      },
    },
    async (request) => {
      const query = request.query as {
        learnerId: string;
        limit?: number;
        cursor?: string;
      };
      return service.slots(
        bearerCredential(request.headers.authorization),
        query.learnerId,
        query,
      );
    },
  );

  app.get(
    '/api/v1/conference-bookings',
    {
      schema: {
        operationId: 'listConferenceBookings',
        tags: ['Conferences'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: { 200: collection, 401: errorSchema },
      },
    },
    async (request) =>
      service.bookings(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/conference-bookings',
    {
      schema: {
        operationId: 'createConferenceBooking',
        tags: ['Conferences'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['slotId', 'learnerId', 'idempotencyKey'],
          properties: {
            slotId: uuidSchema,
            learnerId: uuidSchema,
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: { type: 'object', additionalProperties: true },
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await service.book(
        bearerCredential(request.headers.authorization),
        request.body as {
          slotId: string;
          learnerId: string;
          idempotencyKey: string;
        },
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/conference-bookings/:bookingId/replacement',
    {
      schema: {
        operationId: 'replaceConferenceBooking',
        tags: ['Conferences'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['bookingId'],
          properties: { bookingId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['slotId', 'learnerId', 'idempotencyKey'],
          properties: {
            slotId: uuidSchema,
            learnerId: uuidSchema,
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: { type: 'object', additionalProperties: true },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { bookingId: string };
      return service.replace(
        bearerCredential(request.headers.authorization),
        params.bookingId,
        request.body as {
          slotId: string;
          learnerId: string;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/conference-bookings/:bookingId/cancellation',
    {
      schema: {
        operationId: 'cancelConferenceBooking',
        tags: ['Conferences'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['bookingId'],
          properties: { bookingId: uuidSchema },
        },
        response: {
          200: { type: 'object', additionalProperties: true },
          401: errorSchema,
          404: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { bookingId: string };
      return service.cancel(
        bearerCredential(request.headers.authorization),
        params.bookingId,
      );
    },
  );

  app.get(
    '/api/v1/conference-series',
    {
      schema: {
        operationId: 'listConferenceSeries',
        tags: ['Conferences'],
        security: [{ bearerAuth: [] }],
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId'],
          properties: {
            operationId: uuidSchema,
            limit: { type: 'integer', minimum: 1, maximum: 99 },
            cursor: { type: 'string', minLength: 1, maxLength: 200 },
          },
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
      const query = request.query as {
        operationId: string;
        limit?: number;
        cursor?: string;
      };
      return service.series(
        bearerCredential(request.headers.authorization),
        query.operationId,
        query,
      );
    },
  );

  app.post(
    '/api/v1/conference-series',
    {
      schema: {
        operationId: 'createConferenceSeries',
        tags: ['Conferences'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'title', 'idempotencyKey'],
          properties: {
            operationId: uuidSchema,
            title: { type: 'string', minLength: 1, maxLength: 200 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: { type: 'object', additionalProperties: true },
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await service.createSeries(
        bearerCredential(request.headers.authorization),
        request.body as {
          operationId: string;
          title: string;
          idempotencyKey: string;
        },
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/conference-series/:seriesId/publication',
    {
      schema: {
        operationId: 'publishConferenceSeries',
        tags: ['Conferences'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['seriesId'],
          properties: { seriesId: uuidSchema },
        },
        response: {
          200: { type: 'object', additionalProperties: true },
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.publishSeries(
        bearerCredential(request.headers.authorization),
        (request.params as { seriesId: string }).seriesId,
      ),
  );

  app.post(
    '/api/v1/conference-series/:seriesId/slots',
    {
      schema: {
        operationId: 'createConferenceSlot',
        tags: ['Conferences'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['seriesId'],
          properties: { seriesId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'calendarId',
            'title',
            'startsAt',
            'endsAt',
            'capacity',
            'idempotencyKey',
          ],
          properties: {
            calendarId: uuidSchema,
            title: { type: 'string', minLength: 1, maxLength: 200 },
            startsAt: { type: 'string', format: 'date-time' },
            endsAt: { type: 'string', format: 'date-time' },
            capacity: { type: 'integer', minimum: 1, maximum: 99 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: { type: 'object', additionalProperties: true },
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await service.createSlot(
        bearerCredential(request.headers.authorization),
        (request.params as { seriesId: string }).seriesId,
        request.body as {
          calendarId: string;
          title: string;
          startsAt: string;
          endsAt: string;
          capacity: number;
          idempotencyKey: string;
        },
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/conference-bookings/:bookingId/preparation',
    {
      schema: {
        operationId: 'prepareConference',
        tags: ['Conferences'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['bookingId'],
          properties: { bookingId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['idempotencyKey', 'body', 'visibility'],
          properties: {
            idempotencyKey: idempotency,
            body: { type: 'string', minLength: 1, maxLength: 10000 },
            visibility,
          },
        },
        response: {
          200: { type: 'object', additionalProperties: true },
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.prepare(
        bearerCredential(request.headers.authorization),
        (request.params as { bookingId: string }).bookingId,
        request.body as {
          idempotencyKey: string;
          body: string;
          visibility: 'staff_private' | 'authorized_participants';
        },
      ),
  );

  app.post(
    '/api/v1/conference-bookings/:bookingId/completion',
    {
      schema: {
        operationId: 'completeConference',
        tags: ['Conferences'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['bookingId'],
          properties: { bookingId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['idempotencyKey', 'outcome', 'note', 'visibility'],
          properties: {
            idempotencyKey: idempotency,
            outcome: { type: 'string', enum: ['held', 'no_show'] },
            note: { type: 'string', minLength: 1, maxLength: 10000 },
            visibility,
            followUp: {
              type: 'object',
              additionalProperties: false,
              required: ['title'],
              properties: {
                title: { type: 'string', minLength: 1, maxLength: 200 },
              },
            },
          },
        },
        response: {
          200: { type: 'object', additionalProperties: true },
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.complete(
        bearerCredential(request.headers.authorization),
        (request.params as { bookingId: string }).bookingId,
        request.body as {
          idempotencyKey: string;
          outcome: 'held' | 'no_show';
          note: string;
          visibility: 'staff_private' | 'authorized_participants';
          followUp?: { title: string };
        },
      ),
  );

  app.get(
    '/api/v1/conference-bookings/:bookingId/notes',
    {
      schema: {
        operationId: 'listConferenceNotes',
        tags: ['Conferences'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['bookingId'],
          properties: { bookingId: uuidSchema },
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
    async (request) =>
      service.notes(
        bearerCredential(request.headers.authorization),
        (request.params as { bookingId: string }).bookingId,
        request.query as { limit?: number; cursor?: string },
      ),
  );
}
