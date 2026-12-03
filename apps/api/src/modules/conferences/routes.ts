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

// Public conference contracts are fixed-shape. Do not expose unrestricted
// database columns (including private preparation or outcome notes).
const bookingOutcome = {
  type: 'object',
  additionalProperties: false,
  required: ['bookingId', 'slotId', 'learnerId', 'state'],
  properties: {
    bookingId: uuidSchema,
    slotId: uuidSchema,
    learnerId: uuidSchema,
    state: { type: 'string', enum: ['booked'] },
  },
} as const;

const replacementOutcome = {
  type: 'object',
  additionalProperties: false,
  required: ['bookingId', 'replacedBookingId', 'slotId', 'learnerId', 'state'],
  properties: {
    bookingId: uuidSchema,
    replacedBookingId: uuidSchema,
    slotId: uuidSchema,
    learnerId: uuidSchema,
    state: { type: 'string', enum: ['booked'] },
  },
} as const;

const cancellationOutcome = {
  type: 'object',
  additionalProperties: false,
  required: ['bookingId', 'state'],
  properties: {
    bookingId: uuidSchema,
    state: { type: 'string', enum: ['cancelled'] },
  },
} as const;

const idempotency = {
  type: 'string',
  pattern: '^[A-Za-z0-9._:-]{8,128}$',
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
          201: bookingOutcome,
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
          200: replacementOutcome,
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
          200: cancellationOutcome,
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
}
