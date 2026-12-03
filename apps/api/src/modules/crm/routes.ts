import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  errorSchema,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { createCrmService } from './service.js';

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
} as const;
const organizationParams = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId'],
  properties: { organizationId: uuidSchema },
} as const;
const listParams = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId', 'listId'],
  properties: { organizationId: uuidSchema, listId: uuidSchema },
} as const;
const prospectSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'organizationId',
    'personId',
    'contactKind',
    'contactValue',
    'status',
    'createdAt',
  ],
  properties: {
    id: uuidSchema,
    organizationId: uuidSchema,
    personId: { ...uuidSchema, nullable: true },
    contactKind: { type: 'string' },
    contactValue: { type: 'string' },
    status: { type: 'string' },
    createdAt: { type: 'string', format: 'date-time' },
  },
} as const;

export function registerCrmRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createCrmService(database);

  app.get(
    '/api/v1/organizations/:organizationId/prospects',
    {
      schema: {
        operationId: 'listOrganizationProspects',
        tags: ['CRM'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: pageQuerySchema,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items', 'nextCursor'],
            properties: {
              items: { type: 'array', items: prospectSchema },
              nextCursor: { type: 'string', nullable: true },
            },
          },
          ...errors,
        },
      },
    },
    async (request) =>
      service.listProspects(
        bearerCredential(request.headers.authorization),
        (request.params as { organizationId: string }).organizationId,
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/prospects',
    {
      schema: {
        operationId: 'createConsentedProspect',
        tags: ['CRM'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'personId', 'contactKind', 'contactValue'],
          properties: {
            id: uuidSchema,
            personId: uuidSchema,
            contactKind: { type: 'string', enum: ['email'] },
            contactValue: { type: 'string', minLength: 3, maxLength: 254 },
          },
        },
        response: {
          201: {
            type: 'object',
            additionalProperties: false,
            required: ['prospectId', 'status'],
            properties: {
              prospectId: uuidSchema,
              status: { type: 'string' },
            },
          },
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const result = await service.createProspect(
        bearerCredential(request.headers.authorization),
        (request.params as { organizationId: string }).organizationId,
        request.body as {
          id: string;
          personId: string;
          contactKind: 'email';
          contactValue: string;
        },
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/recruitment-lists',
    {
      schema: {
        operationId: 'createRecruitmentList',
        tags: ['CRM'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'name'],
          properties: {
            id: uuidSchema,
            name: { type: 'string', minLength: 1, maxLength: 120 },
          },
        },
        response: {
          201: {
            type: 'object',
            additionalProperties: false,
            required: ['listId', 'name'],
            properties: {
              listId: uuidSchema,
              name: { type: 'string' },
            },
          },
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const result = await service.createList(
        bearerCredential(request.headers.authorization),
        (request.params as { organizationId: string }).organizationId,
        request.body as { id: string; name: string },
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/recruitment-lists/:listId/members',
    {
      schema: {
        operationId: 'addRecruitmentListMember',
        tags: ['CRM'],
        security: [{ bearerAuth: [] }],
        params: listParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'prospectId'],
          properties: { id: uuidSchema, prospectId: uuidSchema },
        },
        response: {
          201: {
            type: 'object',
            additionalProperties: false,
            required: ['membershipId', 'state'],
            properties: {
              membershipId: uuidSchema,
              state: { type: 'string', enum: ['member'] },
            },
          },
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const params = request.params as {
        organizationId: string;
        listId: string;
      };
      const result = await service.addListMember(
        bearerCredential(request.headers.authorization),
        params.organizationId,
        params.listId,
        request.body as { id: string; prospectId: string },
      );
      return reply.status(201).send(result);
    },
  );
}
