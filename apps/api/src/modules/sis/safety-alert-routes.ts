import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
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
import { createSafetyAlertService } from './safety-alert-service.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const text = { type: 'string' } as const;
const bool = { type: 'boolean' } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;
const body = { type: 'string', minLength: 1, maxLength: 4000 } as const;
const label = { type: 'string', minLength: 1, maxLength: 200 } as const;
/** Turning either on needs who reviewed it, in which role, and when. */
const reviewedSwitch = {
  type: 'object',
  additionalProperties: false,
  required: ['enabled', 'idempotencyKey'],
  properties: {
    enabled: bool,
    reviewerName: label,
    reviewerRole: label,
    reviewedOn: { ...text, format: 'date' },
    idempotencyKey: idempotencyKeySchema,
  },
} as const;
const shared = { tags: ['SIS'], security: [{ bearerAuth: [] }] };
const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;
const alerts = collectionSchemaOf(
  recordSchemaOf({
    reportId: uuidSchema,
    learnerName: text,
    sentAt: timestamp,
    lastMessageAt: timestamp,
    /** Shown to the team only. */
    caseState: { ...text, nullable: true },
  }),
);

/** Reads and answers are never cached outside the page showing them. */
function credential(request: FastifyRequest, reply: FastifyReply) {
  reply.header('Cache-Control', 'private, no-store');
  return bearerCredential(request.headers.authorization);
}

export function registerSafetyAlertRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createSafetyAlertService(database);
  const reportParams = recordSchemaOf({ reportId: uuidSchema });
  const organizationParams = recordSchemaOf({ organizationId: uuidSchema });
  const reportOf = (request: { params: { reportId: string } }) =>
    request.params.reportId;
  const organizationOf = (request: { params: { organizationId: string } }) =>
    request.params.organizationId;
  app.get(
    '/api/v1/me/safety-alert-places',
    {
      schema: {
        ...shared,
        operationId: 'listSafetyAlertPlaces',
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                operationId: uuidSchema,
                organizationName: text,
                people: {
                  type: 'array',
                  items: recordSchemaOf({
                    personId: uuidSchema,
                    displayName: text,
                    readsAlerts: bool,
                  }),
                },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => service.places(credential(request, reply)),
  );
  app.get(
    '/api/v1/me/safety-alerts',
    {
      schema: {
        ...shared,
        operationId: 'listMySafetyAlerts',
        querystring: pageQuerySchema,
        response: { 200: alerts, ...errors },
      },
    },
    async (request, reply) =>
      service.mine(credential(request, reply), request.query),
  );
  app.get(
    '/api/v1/safety-alerts',
    {
      schema: {
        ...shared,
        operationId: 'listSafetyAlerts',
        querystring: {
          ...pageQuerySchema,
          required: ['operationId'],
          properties: {
            ...pageQuerySchema.properties,
            operationId: uuidSchema,
          },
        },
        response: { 200: alerts, ...errors },
      },
    },
    async (request, reply) =>
      service.team(credential(request, reply), request.query),
  );
  app.post(
    '/api/v1/safety-alerts',
    {
      schema: {
        ...shared,
        operationId: 'sendSafetyAlert',
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'body', 'idempotencyKey'],
          properties: {
            operationId: uuidSchema,
            aboutId: uuidSchema,
            body,
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: { 200: reportParams, ...errors },
      },
    },
    async (request, reply) =>
      service.send(credential(request, reply), request.body),
  );
  app.get(
    '/api/v1/safety-alerts/:reportId/messages',
    {
      schema: {
        ...shared,
        operationId: 'listSafetyAlertMessages',
        params: reportParams,
        response: {
          200: recordSchemaOf({
            canPost: bool,
            items: {
              type: 'array',
              items: recordSchemaOf({
                messageId: uuidSchema,
                authorName: text,
                isOwn: bool,
                body: text,
                sentAt: timestamp,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.messages(credential(request, reply), reportOf(request)),
  );
  app.post(
    '/api/v1/safety-alerts/:reportId/messages',
    {
      schema: {
        ...shared,
        operationId: 'replySafetyAlert',
        params: reportParams,
        body: recordSchemaOf({ body, idempotencyKey: idempotencyKeySchema }),
        response: { 200: recordSchemaOf({ messageId: uuidSchema }), ...errors },
      },
    },
    async (request, reply) =>
      service.reply(
        credential(request, reply),
        reportOf(request),
        request.body,
      ),
  );
  app.get(
    '/api/v1/organizations/:organizationId/safety-alert-setting',
    {
      schema: {
        ...shared,
        operationId: 'getSafetyAlertSetting',
        params: organizationParams,
        response: {
          200: recordSchemaOf({
            enabled: bool,
            ready: bool,
            reviewerName: { ...text, nullable: true },
            reviewerRole: { ...text, nullable: true },
            reviewedOn: { ...text, format: 'date', nullable: true },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.setting(credential(request, reply), organizationOf(request)),
  );
  app.put(
    '/api/v1/organizations/:organizationId/safety-alert-setting',
    {
      schema: {
        ...shared,
        operationId: 'setSafetyAlertSetting',
        params: organizationParams,
        body: reviewedSwitch,
        response: { 200: recordSchemaOf({ enabled: bool }), ...errors },
      },
    },
    async (request, reply) =>
      service.set(
        credential(request, reply),
        organizationOf(request),
        request.body,
      ),
  );
  app.get(
    '/api/v1/organizations/:organizationId/safety-reporting',
    {
      schema: {
        ...shared,
        operationId: 'listSafetyReporting',
        params: organizationParams,
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                operationId: uuidSchema,
                operationName: text,
                enabled: bool,
                teamSize: { type: 'integer', minimum: 0 },
                reviewerName: { ...text, nullable: true },
                reviewerRole: { ...text, nullable: true },
                reviewedOn: { ...text, format: 'date', nullable: true },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.reporting(credential(request, reply), organizationOf(request)),
  );
  app.put(
    '/api/v1/organizations/:organizationId/safety-reporting/:operationId',
    {
      schema: {
        ...shared,
        operationId: 'setSafetyReporting',
        params: recordSchemaOf({
          organizationId: uuidSchema,
          operationId: uuidSchema,
        }),
        body: reviewedSwitch,
        response: { 200: recordSchemaOf({ enabled: bool }), ...errors },
      },
    },
    async (request, reply) =>
      service.setReporting(
        credential(request, reply),
        organizationOf(request),
        request.params.operationId,
        request.body,
      ),
  );
}
