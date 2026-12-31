import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  idempotencyKeySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { createMessageTemplateService } from './message-template-service.js';

const text = { type: 'string' } as const;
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
const wording = {
  name: { type: 'string', minLength: 1, maxLength: 80 },
  title: { type: 'string', minLength: 1, maxLength: 120 },
  body: { type: 'string', minLength: 1, maxLength: 4000 },
  /** For everyone on staff, or only for whoever keeps it. */
  shared: { type: 'boolean' },
} as const;
const organizationParams = recordSchemaOf({ organizationId: uuidSchema });
const templateParams = recordSchemaOf({
  organizationId: uuidSchema,
  templateId: uuidSchema,
});
const templateReceipt = {
  200: recordSchemaOf({ templateId: uuidSchema }),
  ...errors,
} as const;

/** Reusable message text. Using one never changes who a message goes to. */
export function registerMessageTemplateRoutes(
  server: FastifyInstance,
  database: Database,
) {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createMessageTemplateService(database);

  app.get(
    '/api/v1/organizations/:organizationId/message-templates',
    {
      schema: {
        ...shared,
        operationId: 'listMessageTemplates',
        params: organizationParams,
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                templateId: uuidSchema,
                name: text,
                title: text,
                body: text,
                shared: { type: 'boolean' },
                canChange: { type: 'boolean' },
                updatedAt: { type: 'string', format: 'date-time' },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.list(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/message-templates',
    {
      schema: {
        ...shared,
        operationId: 'createMessageTemplate',
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'title', 'body', 'shared', 'idempotencyKey'],
          properties: { ...wording, idempotencyKey: idempotencyKeySchema },
        },
        response: templateReceipt,
      },
    },
    async (request) =>
      service.create(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.body,
      ),
  );

  app.put(
    '/api/v1/organizations/:organizationId/message-templates/:templateId',
    {
      schema: {
        ...shared,
        operationId: 'updateMessageTemplate',
        params: templateParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'title', 'body', 'shared'],
          properties: wording,
        },
        response: templateReceipt,
      },
    },
    async (request) =>
      service.update(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.templateId,
        request.body,
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/message-templates/:templateId/remove',
    {
      schema: {
        ...shared,
        operationId: 'removeMessageTemplate',
        params: templateParams,
        response: templateReceipt,
      },
    },
    async (request) =>
      service.remove(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.templateId,
      ),
  );
}
