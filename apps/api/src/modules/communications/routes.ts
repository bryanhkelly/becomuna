import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  errorSchema,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { createCommunicationsService } from './service.js';

const notificationSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'kind', 'state', 'payload', 'createdAt'],
  properties: {
    id: uuidSchema,
    kind: { type: 'string' },
    state: { type: 'string', enum: ['unread', 'read', 'archived'] },
    payload: { type: 'object', additionalProperties: true },
    createdAt: { type: 'string', format: 'date-time' },
  },
} as const;

const collectionSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['items', 'nextCursor'],
  properties: {
    items: { type: 'array', items: notificationSchema },
    nextCursor: { type: 'string', nullable: true },
  },
} as const;
const outcomeSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['notificationId', 'state'],
  properties: {
    notificationId: uuidSchema,
    state: { type: 'string', enum: ['unread', 'read', 'archived'] },
  },
} as const;
const params = {
  type: 'object',
  additionalProperties: false,
  required: ['notificationId'],
  properties: { notificationId: uuidSchema },
} as const;
const bookingParams = {
  type: 'object',
  additionalProperties: false,
  required: ['bookingId'],
  properties: { bookingId: uuidSchema },
} as const;
const errors = {
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
} as const;

export function registerCommunicationsRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createCommunicationsService(database);
  app.get(
    '/api/v1/me/notifications',
    {
      schema: {
        operationId: 'listMyNotifications',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: { 200: collectionSchema, ...errors },
      },
    },
    async (request) =>
      service.list(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/conference-bookings/:bookingId/notification-intent',
    {
      schema: {
        operationId: 'enqueueConferenceBookingNotification',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        params: bookingParams,
        response: { 200: outcomeSchema, ...errors },
      },
    },
    async (request) =>
      service.enqueueBooking(
        bearerCredential(request.headers.authorization),
        (request.params as { bookingId: string }).bookingId,
      ),
  );

  app.post(
    '/api/v1/me/notifications/:notificationId/read',
    {
      schema: {
        operationId: 'markMyNotificationRead',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        params,
        response: { 200: outcomeSchema, ...errors },
      },
    },
    async (request) =>
      service.markRead(
        bearerCredential(request.headers.authorization),
        (request.params as { notificationId: string }).notificationId,
      ),
  );
}
