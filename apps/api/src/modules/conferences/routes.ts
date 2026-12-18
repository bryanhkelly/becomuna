import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema as idempotency,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { createConferenceService } from './service.js';

const visibility = {
  type: 'string',
  enum: ['staff_private', 'authorized_participants'],
} as const;

const text = { type: 'string' } as const;
const integer = { type: 'integer' } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;
const nullableInstant = { ...timestamp, nullable: true } as const;

const booked = {
  bookingId: uuidSchema,
  slotId: uuidSchema,
  learnerId: uuidSchema,
  state: { type: 'string', enum: ['booked'] },
} as const;

const projections = {
  listDependents: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      personId: uuidSchema,
      givenName: text,
      familyName: text,
      validFrom: nullableInstant,
      validTo: nullableInstant,
    }),
  ),
  listConferenceSlots: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      seriesId: uuidSchema,
      title: text,
      startsAt: nullableInstant,
      endsAt: nullableInstant,
      capacity: integer,
      booked: integer,
      remaining: integer,
    }),
  ),
  listConferenceBookings: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      seriesId: uuidSchema,
      title: text,
      state: text,
      learnerId: uuidSchema,
      startsAt: nullableInstant,
      endsAt: nullableInstant,
    }),
  ),
  createConferenceBooking: recordSchemaOf(booked),
  replaceConferenceBooking: recordSchemaOf({
    ...booked,
    replacedBookingId: uuidSchema,
  }),
  cancelConferenceBooking: recordSchemaOf({
    bookingId: uuidSchema,
    state: { type: 'string', enum: ['cancelled'] },
  }),
  listConferenceSeries: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      operationId: uuidSchema,
      organizerId: uuidSchema,
      title: text,
      state: text,
      slotCount: integer,
    }),
  ),
  createConferenceSeries: recordSchemaOf({
    seriesId: uuidSchema,
    state: { type: 'string', enum: ['draft'] },
  }),
  publishConferenceSeries: recordSchemaOf({
    seriesId: uuidSchema,
    state: { type: 'string', enum: ['published'] },
  }),
  createConferenceSlot: recordSchemaOf({
    slotId: uuidSchema,
    eventId: uuidSchema,
    seriesId: uuidSchema,
    startsAt: timestamp,
    endsAt: timestamp,
    capacity: integer,
  }),
  createConferenceSlotRun: recordSchemaOf({
    runId: uuidSchema,
    seriesId: uuidSchema,
    slots: {
      type: 'array',
      items: recordSchemaOf({
        slotId: uuidSchema,
        eventId: uuidSchema,
        startsAt: timestamp,
        endsAt: timestamp,
      }),
    },
  }),
  prepareConference: recordSchemaOf({
    bookingId: uuidSchema,
    noteId: uuidSchema,
    visibility,
    state: { type: 'string', enum: ['prepared'] },
  }),
  completeConference: recordSchemaOf({
    bookingId: uuidSchema,
    noteId: uuidSchema,
    outcome: { type: 'string', enum: ['held', 'no_show'] },
    state: { type: 'string', enum: ['completed', 'no_show'] },
    visibility,
  }),
  listConferenceNotes: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      bookingId: uuidSchema,
      authorId: uuidSchema,
      body: text,
      visibility,
      createdAt: nullableInstant,
    }),
  ),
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
        response: { 200: projections.listDependents, 401: errorSchema },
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
        response: {
          200: projections.listConferenceSlots,
          401: errorSchema,
          404: errorSchema,
        },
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
        response: { 200: projections.listConferenceBookings, 401: errorSchema },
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
          201: projections.createConferenceBooking,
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
          200: projections.replaceConferenceBooking,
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
          200: projections.cancelConferenceBooking,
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
          200: projections.listConferenceSeries,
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
          201: projections.createConferenceSeries,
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
          200: projections.publishConferenceSeries,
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
          201: projections.createConferenceSlot,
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
    '/api/v1/conference-series/:seriesId/slot-runs',
    {
      schema: {
        operationId: 'createConferenceSlotRun',
        tags: ['Conferences'],
        summary:
          'Office hours: back-to-back slots at the same local time each week',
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
            'firstStartsAt',
            'slotMinutes',
            'slotsPerDay',
            'weeks',
            'capacity',
            'idempotencyKey',
          ],
          properties: {
            calendarId: uuidSchema,
            title: { type: 'string', minLength: 1, maxLength: 200 },
            firstStartsAt: { type: 'string', format: 'date-time' },
            slotMinutes: { type: 'integer', minimum: 5, maximum: 240 },
            slotsPerDay: { type: 'integer', minimum: 1, maximum: 12 },
            weeks: { type: 'integer', minimum: 1, maximum: 26 },
            capacity: { type: 'integer', minimum: 1, maximum: 99 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: projections.createConferenceSlotRun,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await service.createSlotRun(
        bearerCredential(request.headers.authorization),
        (request.params as { seriesId: string }).seriesId,
        request.body as {
          calendarId: string;
          title: string;
          firstStartsAt: string;
          slotMinutes: number;
          slotsPerDay: number;
          weeks: number;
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
          200: projections.prepareConference,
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
          200: projections.completeConference,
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
          200: projections.listConferenceNotes,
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
