import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
  HookHandlerDoneFunction,
} from 'fastify';
import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import { errorSchema, uuidSchema } from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import { activityBatchSchema } from './contracts.js';
import { createProductActivityService } from './service.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  413: errorSchema,
  422: errorSchema,
  429: errorSchema,
  500: errorSchema,
  503: errorSchema,
} as const;

function preventCaching(
  _request: FastifyRequest,
  reply: FastifyReply,
  done: HookHandlerDoneFunction,
) {
  reply.header('Cache-Control', 'no-store');
  done();
}

function itemsSchema(item: object) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['items'],
    properties: { items: { type: 'array', items: item } },
  };
}

/** Personal activity ingestion and readback (migration 0104). Only governed
 * page and action identifiers in the actor's own self context. */
export function registerProductActivityRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createProductActivityService(database);
  app.post(
    '/api/v1/me/activity-events',
    {
      bodyLimit: 16384,
      onRequest: preventCaching,
      schema: {
        operationId: 'recordPersonalActivityBatch',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        body: activityBatchSchema,
        response: {
          200: itemsSchema({
            type: 'object',
            additionalProperties: false,
            required: ['eventId', 'id'],
            properties: { eventId: uuidSchema, id: uuidSchema },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      try {
        return await service.ingest(
          bearerCredential(request.headers.authorization),
          request.body,
        );
      } catch (error) {
        if (error instanceof ApiError && error.statusCode === 429) {
          reply.header('Retry-After', '60');
        }
        throw error;
      }
    },
  );
  app.get(
    '/api/v1/me/activity-events',
    {
      onRequest: preventCaching,
      schema: {
        operationId: 'listCurrentPersonalActivity',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { limit: { type: 'integer', minimum: 1, maximum: 99 } },
        },
        response: {
          200: itemsSchema({
            type: 'object',
            additionalProperties: false,
            required: ['id', 'kind', 'pageId', 'actionId', 'receivedAt'],
            properties: {
              id: uuidSchema,
              kind: { type: 'string', enum: ['page_view', 'action'] },
              pageId: { type: 'string' },
              actionId: { type: 'string', nullable: true },
              receivedAt: { type: 'string' },
            },
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      return service.listCurrent(
        bearerCredential(request.headers.authorization),
        request.query.limit,
      );
    },
  );
  app.get(
    '/api/v1/me/activity-events/export',
    {
      onRequest: preventCaching,
      schema: {
        operationId: 'exportMyPersonalActivity',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['exportedAt', 'retentionDays', 'events'],
            properties: {
              exportedAt: { type: 'string' },
              retentionDays: { type: 'integer' },
              events: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['id', 'sessionId', 'kind', 'pageId', 'receivedAt'],
                  properties: {
                    id: uuidSchema,
                    sessionId: uuidSchema,
                    kind: { type: 'string', enum: ['page_view', 'action'] },
                    pageId: { type: 'string' },
                    actionId: { type: 'string' },
                    receivedAt: { type: 'string' },
                  },
                },
              },
            },
          },
          ...errors,
        },
      },
    },
    (request) =>
      service.exportMine(bearerCredential(request.headers.authorization)),
  );
  app.delete(
    '/api/v1/me/activity-events',
    {
      onRequest: preventCaching,
      schema: {
        operationId: 'eraseMyPersonalActivity',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['erasedCount'],
            properties: { erasedCount: { type: 'integer', minimum: 0 } },
          },
          ...errors,
        },
      },
    },
    (request) =>
      service.eraseMine(bearerCredential(request.headers.authorization)),
  );
}
