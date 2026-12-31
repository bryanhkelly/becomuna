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
import type { SchemaTypes } from '../../foundation/schema-types.js';
import {
  createOrganizationAnnouncementService,
  deliveryOutcomes,
} from './organization-announcement-service.js';

const text = { type: 'string' } as const;
const count = { type: 'integer' } as const;
const instantSchema = { type: 'string', format: 'date-time' } as const;
const nullableInstant = {
  type: ['string', 'null'],
  format: 'date-time',
} as const;
const placeKind = {
  type: 'string',
  enum: ['organization', 'site', 'program', 'class'],
} as const;
const audience = {
  type: 'string',
  enum: ['everyone', 'learners', 'staff'],
} as const;
const outcome = { type: 'string', enum: deliveryOutcomes } as const;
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
const outcomeCounts = {
  type: 'array',
  items: recordSchemaOf({ outcome, people: count }),
} as const;
const organizationParams = recordSchemaOf({ organizationId: uuidSchema });
const announcementParams = recordSchemaOf({ announcementId: uuidSchema });

/** Announcements to an organization, a site or a program, and what became of
 * every announcement, class announcements included. */
export function registerOrganizationAnnouncementRoutes(
  server: FastifyInstance,
  database: Database,
) {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createOrganizationAnnouncementService(database);

  app.get(
    '/api/v1/organizations/:organizationId/announcement-places',
    {
      schema: {
        ...shared,
        operationId: 'listAnnouncementPlaces',
        params: organizationParams,
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                kind: placeKind,
                id: uuidSchema,
                name: text,
                /** The program a class belongs to. */
                detail: { type: ['string', 'null'] },
              }),
            },
            complete: { type: 'boolean' },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.places(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/announcement-reach',
    {
      schema: {
        ...shared,
        operationId: 'getAnnouncementReach',
        params: organizationParams,
        querystring: recordSchemaOf({
          placeKind,
          placeId: uuidSchema,
          audience,
        }),
        response: {
          200: recordSchemaOf({
            learners: count,
            family: count,
            staff: count,
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.reach(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        { kind: request.query.placeKind, id: request.query.placeId },
        request.query.audience,
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/announcements',
    {
      schema: {
        ...shared,
        operationId: 'listOrganizationAnnouncements',
        params: organizationParams,
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              announcementId: uuidSchema,
              place: recordSchemaOf({
                kind: placeKind,
                id: uuidSchema,
                name: text,
              }),
              audience,
              title: text,
              body: text,
              authorName: text,
              scheduledFor: nullableInstant,
              /** Null while it waits for its time. */
              publishedAt: nullableInstant,
              withdrawnAt: nullableInstant,
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) =>
      service.list(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.query,
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/announcements',
    {
      schema: {
        ...shared,
        operationId: 'postOrganizationAnnouncement',
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['place', 'audience', 'title', 'body', 'idempotencyKey'],
          properties: {
            place: recordSchemaOf({
              kind: {
                type: 'string',
                enum: ['organization', 'site', 'program'],
              },
              id: uuidSchema,
            }),
            audience,
            title: { type: 'string', minLength: 1, maxLength: 160 },
            body: { type: 'string', minLength: 1, maxLength: 5000 },
            /** Sent at once when left out. */
            sendAt: instantSchema,
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: {
          200: recordSchemaOf({ announcementId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.post(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.body,
      ),
  );

  app.post(
    '/api/v1/organization-announcements/:announcementId/withdraw',
    {
      schema: {
        ...shared,
        operationId: 'withdrawOrganizationAnnouncement',
        params: announcementParams,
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
      service.withdraw(
        bearerCredential(request.headers.authorization),
        request.params.announcementId,
      ),
  );

  app.get(
    '/api/v1/announcements/:announcementId/report',
    {
      schema: {
        ...shared,
        operationId: 'getAnnouncementReport',
        params: announcementParams,
        response: {
          200: recordSchemaOf({
            told: count,
            learners: count,
            family: count,
            staff: count,
            /** Null once it was withdrawn: it can no longer be known. */
            opened: { type: ['integer', 'null'] },
            muted: count,
            email: outcomeCounts,
            push: outcomeCounts,
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.report(
        bearerCredential(request.headers.authorization),
        request.params.announcementId,
      ),
  );

  app.get(
    '/api/v1/announcements/:announcementId/people',
    {
      schema: {
        ...shared,
        operationId: 'listAnnouncementPeople',
        params: announcementParams,
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              personId: uuidSchema,
              name: text,
              part: { type: 'string', enum: ['learner', 'family', 'staff'] },
              email: outcome,
              push: outcome,
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) =>
      service.people(
        bearerCredential(request.headers.authorization),
        request.params.announcementId,
        request.query,
      ),
  );

  app.get(
    '/api/v1/me/organization-announcements',
    {
      schema: {
        ...shared,
        operationId: 'listMyOrganizationAnnouncements',
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              announcementId: uuidSchema,
              organizationId: uuidSchema,
              organizationName: text,
              /** The site or program it was for, or the organization. */
              placeName: text,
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
}
