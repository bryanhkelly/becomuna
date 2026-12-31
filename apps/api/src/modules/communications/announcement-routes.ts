import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { createAnnouncementService } from './announcement-service.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const text = { type: 'string' } as const;
const nullableText = { type: ['string', 'null'] } as const;
const instantSchema = { type: 'string', format: 'date-time' } as const;
const nullableInstant = {
  type: ['string', 'null'],
  format: 'date-time',
} as const;
const shared = {
  tags: ['Communications'],
  security: [{ bearerAuth: [] }],
};
const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
} as const;

const announcementProjection = recordSchemaOf({
  announcementId: uuidSchema,
  classId: uuidSchema,
  authorPersonId: uuidSchema,
  authorName: text,
  title: text,
  body: text,
  publishedAt: instantSchema,
  withdrawnAt: nullableInstant,
  /** Its time has not come; only those who may post see it. */
  waiting: { type: 'boolean' },
  canManage: { type: 'boolean' },
});
const alertFields = {
  alertId: uuidSchema,
  siteId: { ...uuidSchema, nullable: true },
  siteName: nullableText,
  title: text,
  body: text,
  sentAt: instantSchema,
  recipientCount: { type: ['integer', 'null'] },
} as const;
const announcementBody = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'body', 'idempotencyKey'],
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 160 },
    body: { type: 'string', minLength: 1, maxLength: 5000 },
    /** Posted at once when left out. */
    sendAt: instantSchema,
    idempotencyKey: idempotencyKeySchema,
  },
} as const;
const alertBody = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'body', 'idempotencyKey'],
  properties: {
    siteId: uuidSchema,
    title: { type: 'string', minLength: 1, maxLength: 160 },
    body: { type: 'string', minLength: 1, maxLength: 2000 },
    idempotencyKey: idempotencyKeySchema,
  },
} as const;

/** Class announcements and urgent school-family alerts. */
export function registerAnnouncementRoutes(
  server: FastifyInstance,
  database: Database,
) {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createAnnouncementService(database);

  app.get(
    '/api/v1/me/class-announcements',
    {
      schema: {
        ...shared,
        operationId: 'listMyClassAnnouncements',
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              announcementId: uuidSchema,
              classId: uuidSchema,
              classTitle: text,
              authorPersonId: uuidSchema,
              authorName: text,
              title: text,
              body: text,
              publishedAt: instantSchema,
              isOwn: { type: 'boolean' },
              /** Marks it read; absent on the reader's own. */
              notificationId: { ...uuidSchema, nullable: true },
              unread: { type: 'boolean' },
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) =>
      service.mine(
        bearerCredential(request.headers.authorization),
        request.query,
      ),
  );

  app.get(
    '/api/v1/classes/:classId/announcements',
    {
      schema: {
        ...shared,
        operationId: 'listClassAnnouncements',
        params: recordSchemaOf({ classId: uuidSchema }),
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 100 },
            before: instantSchema,
          },
        },
        response: {
          200: recordSchemaOf({
            items: { type: 'array', items: announcementProjection },
            canPost: { type: 'boolean' },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.classAnnouncements(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.query,
      ),
  );

  app.post(
    '/api/v1/classes/:classId/announcements',
    {
      schema: {
        ...shared,
        operationId: 'postClassAnnouncement',
        params: recordSchemaOf({ classId: uuidSchema }),
        body: announcementBody,
        response: {
          200: recordSchemaOf({ announcementId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.postClassAnnouncement(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.body,
      ),
  );

  app.post(
    '/api/v1/class-announcements/:announcementId/withdraw',
    {
      schema: {
        ...shared,
        operationId: 'withdrawClassAnnouncement',
        params: recordSchemaOf({ announcementId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            announcementId: uuidSchema,
            state: { type: 'string', enum: ['withdrawn'] },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.withdrawClassAnnouncement(
        bearerCredential(request.headers.authorization),
        request.params.announcementId,
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/alerts',
    {
      schema: {
        ...shared,
        operationId: 'listOrganizationAlerts',
        params: recordSchemaOf({ organizationId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({ ...alertFields, authorName: text }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.organizationAlerts(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/alerts',
    {
      schema: {
        ...shared,
        operationId: 'sendOrganizationAlert',
        params: recordSchemaOf({ organizationId: uuidSchema }),
        body: alertBody,
        response: {
          200: recordSchemaOf({ alertId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.sendOrganizationAlert(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.body,
      ),
  );

  app.get(
    '/api/v1/alerts/:alertId',
    {
      schema: {
        ...shared,
        operationId: 'getOrganizationAlert',
        params: recordSchemaOf({ alertId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            ...alertFields,
            organizationId: uuidSchema,
            organizationName: text,
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.organizationAlert(
        bearerCredential(request.headers.authorization),
        request.params.alertId,
      ),
  );
}
