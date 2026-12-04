import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  errorSchema,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { createNotificationService } from './service.js';

const notificationSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'eventKind', 'bookingId', 'state', 'createdAt'],
  properties: {
    id: uuidSchema,
    eventKind: {
      type: 'string',
      enum: ['conference.booked', 'conference.cancelled'],
    },
    bookingId: uuidSchema,
    state: { type: 'string', enum: ['unread', 'read'] },
    createdAt: { type: 'string', format: 'date-time' },
  },
} as const;

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
} as const;

export function registerNotificationRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createNotificationService(database);
  app.get(
    '/api/v1/notifications',
    {
      schema: {
        operationId: 'listNotifications',
        tags: ['Notifications'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items', 'nextCursor'],
            properties: {
              items: { type: 'array', items: notificationSchema },
              nextCursor: { type: 'string', nullable: true },
            },
          },
          ...errors,
        },
      },
    },
    async (request) =>
      service.list(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/notifications/processing',
    {
      schema: {
        operationId: 'processMyNotifications',
        tags: ['Notifications'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['limit'],
          properties: { limit: { type: 'integer', minimum: 1, maximum: 99 } },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['processed'],
            properties: {
              processed: { type: 'integer', minimum: 0, maximum: 99 },
            },
          },
          ...errors,
        },
      },
    },
    async (request) =>
      service.process(
        bearerCredential(request.headers.authorization),
        (request.body as { limit: number }).limit,
      ),
  );

  app.post(
    '/api/v1/notifications/:notificationId/read',
    {
      schema: {
        operationId: 'markNotificationRead',
        tags: ['Notifications'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['notificationId'],
          properties: { notificationId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'state'],
            properties: {
              id: uuidSchema,
              state: { type: 'string', enum: ['read'] },
            },
          },
          ...errors,
        },
      },
    },
    async (request) =>
      service.markRead(
        bearerCredential(request.headers.authorization),
        (request.params as { notificationId: string }).notificationId,
      ),
  );
}
