import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  assertIdempotencyKey,
  errorSchema,
  pageQuerySchema,
  selectedOrganization,
  uuidSchema,
} from '../../foundation/http.js';
import { createOrganizationService } from './service.js';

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

const readErrors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
} as const;

const writeErrors = {
  ...readErrors,
  409: errorSchema,
  422: errorSchema,
} as const;

const organizationParams = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId'],
  properties: { organizationId: uuidSchema },
} as const;

function credential(request: FastifyRequest): string {
  return bearerCredential(request.headers.authorization);
}

function organizationId(request: FastifyRequest): string {
  return (request.params as { organizationId: string }).organizationId;
}

export function registerOrganizationRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createOrganizationService(database);

  app.get(
    '/api/v1/organizations',
    {
      schema: {
        operationId: 'listOrganizations',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: { 200: collection, ...readErrors },
      },
    },
    async (request) =>
      service.listOrganizations(
        credential(request),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/organizations',
    {
      schema: {
        operationId: 'createOrganization',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'name'],
          properties: {
            id: uuidSchema,
            name: { type: 'string', minLength: 1, maxLength: 200 },
            legalName: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
        response: {
          201: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        id: string;
        name: string;
        legalName?: string;
      };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.createOrganization(
            credential(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId',
    {
      schema: {
        operationId: 'getOrganization',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        response: {
          200: { type: 'object', additionalProperties: true },
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.getOrganization(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/operations',
    {
      schema: {
        operationId: 'createOperation',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'name', 'kind'],
          properties: {
            id: uuidSchema,
            name: { type: 'string', minLength: 1, maxLength: 200 },
            kind: { type: 'string', minLength: 1, maxLength: 40 },
          },
        },
        response: {
          201: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as { id: string; name: string; kind: string };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.createOperation(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/operations',
    {
      schema: {
        operationId: 'listOperations',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: pageQuerySchema,
        response: { 200: collection, ...readErrors },
      },
    },
    async (request) =>
      service.listOperations(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/sites',
    {
      schema: {
        operationId: 'createSite',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'operationId', 'name', 'kind', 'timezone'],
          properties: {
            id: uuidSchema,
            operationId: uuidSchema,
            name: { type: 'string', minLength: 1, maxLength: 200 },
            kind: { type: 'string', minLength: 1, maxLength: 40 },
            timezone: { type: 'string', minLength: 1, maxLength: 80 },
          },
        },
        response: {
          201: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        id: string;
        operationId: string;
        name: string;
        kind: string;
        timezone: string;
      };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.createSite(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/sites',
    {
      schema: {
        operationId: 'listSites',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: pageQuerySchema,
        response: { 200: collection, ...readErrors },
      },
    },
    async (request) =>
      service.listSites(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/spaces',
    {
      schema: {
        operationId: 'createSpace',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'siteId', 'name', 'kind'],
          properties: {
            id: uuidSchema,
            siteId: uuidSchema,
            name: { type: 'string', minLength: 1, maxLength: 200 },
            kind: { type: 'string', minLength: 1, maxLength: 40 },
            capacity: { type: 'integer', minimum: 0, maximum: 100000 },
          },
        },
        response: {
          201: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        id: string;
        siteId: string;
        name: string;
        kind: string;
        capacity?: number;
      };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.createSpace(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/invitations',
    {
      schema: {
        operationId: 'createStaffInvitation',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'assignmentId',
            'personId',
            'accountId',
            'grantId',
            'contactId',
            'givenName',
            'familyName',
            'email',
            'roleCode',
            'scopeKind',
            'scopeId',
          ],
          properties: {
            assignmentId: uuidSchema,
            personId: uuidSchema,
            accountId: uuidSchema,
            grantId: uuidSchema,
            contactId: uuidSchema,
            givenName: { type: 'string', minLength: 1, maxLength: 80 },
            familyName: { type: 'string', minLength: 1, maxLength: 80 },
            email: { type: 'string', minLength: 3, maxLength: 200 },
            roleCode: { type: 'string', enum: ['teacher', 'registrar'] },
            scopeKind: {
              type: 'string',
              enum: ['organization', 'operation', 'site'],
            },
            scopeId: uuidSchema,
          },
        },
        response: {
          201: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        assignmentId: string;
        personId: string;
        accountId: string;
        grantId: string;
        contactId: string;
        givenName: string;
        familyName: string;
        email: string;
        roleCode: string;
        scopeKind: string;
        scopeId: string;
      };
      assertIdempotencyKey(request, body.assignmentId);
      return reply
        .status(201)
        .send(
          await service.invite(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/identity-bindings',
    {
      schema: {
        operationId: 'bindStaffIdentity',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'personId', 'issuer', 'subject'],
          properties: {
            id: uuidSchema,
            personId: uuidSchema,
            issuer: { type: 'string', minLength: 8, maxLength: 300 },
            subject: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
        response: {
          201: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        id: string;
        personId: string;
        issuer: string;
        subject: string;
      };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.bindIdentity(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.post(
    '/api/v1/role-assignments/:assignmentId/acceptance',
    {
      schema: {
        operationId: 'acceptRoleAssignment',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['assignmentId'],
          properties: { assignmentId: uuidSchema },
        },
        response: {
          200: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as { assignmentId: string };
      return service.acceptRole(credential(request), params.assignmentId);
    },
  );

  app.post(
    '/api/v1/role-assignments/:assignmentId/revocation',
    {
      schema: {
        operationId: 'revokeRoleAssignment',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['assignmentId'],
          properties: { assignmentId: uuidSchema },
        },
        response: {
          200: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as { assignmentId: string };
      return service.revokeRole(
        credential(request),
        params.assignmentId,
        selectedOrganization(request),
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/role-assignments',
    {
      schema: {
        operationId: 'assignRole',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'assignmentId',
            'personId',
            'roleCode',
            'scopeKind',
            'scopeId',
          ],
          properties: {
            assignmentId: uuidSchema,
            personId: uuidSchema,
            roleCode: {
              type: 'string',
              enum: ['teacher', 'registrar', 'organization_administrator'],
            },
            scopeKind: {
              type: 'string',
              enum: ['organization', 'operation', 'site'],
            },
            scopeId: uuidSchema,
          },
        },
        response: {
          201: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        assignmentId: string;
        personId: string;
        roleCode: string;
        scopeKind: string;
        scopeId: string;
      };
      assertIdempotencyKey(request, body.assignmentId);
      return reply
        .status(201)
        .send(
          await service.assignRole(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/people',
    {
      schema: {
        operationId: 'listOrganizationPeople',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: pageQuerySchema,
        response: { 200: collection, ...readErrors },
      },
    },
    async (request) =>
      service.listPeople(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/role-assignments',
    {
      schema: {
        operationId: 'listRoleAssignments',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: pageQuerySchema,
        response: { 200: collection, ...readErrors },
      },
    },
    async (request) =>
      service.listRoleAssignments(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/networks',
    {
      schema: {
        operationId: 'createNetwork',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'name'],
          properties: {
            id: uuidSchema,
            name: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
        response: {
          201: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as { id: string; name: string };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.createNetwork(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.post(
    '/api/v1/affiliations',
    {
      schema: {
        operationId: 'proposeAffiliation',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'id',
            'typeCode',
            'sourceOrganizationId',
            'targetKind',
            'targetId',
          ],
          properties: {
            id: uuidSchema,
            typeCode: {
              type: 'string',
              enum: ['member_of', 'affiliated_with'],
            },
            sourceOrganizationId: uuidSchema,
            targetKind: { type: 'string', enum: ['organization', 'network'] },
            targetId: uuidSchema,
          },
        },
        response: {
          201: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        id: string;
        typeCode: string;
        sourceOrganizationId: string;
        targetKind: string;
        targetId: string;
      };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.proposeAffiliation(
            credential(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.post(
    '/api/v1/affiliations/:relationshipId/acceptance',
    {
      schema: {
        operationId: 'acceptAffiliation',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['relationshipId'],
          properties: { relationshipId: uuidSchema },
        },
        response: {
          200: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as { relationshipId: string };
      return service.acceptAffiliation(
        credential(request),
        params.relationshipId,
      );
    },
  );

  app.post(
    '/api/v1/affiliations/:relationshipId/revocation',
    {
      schema: {
        operationId: 'revokeAffiliation',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['relationshipId'],
          properties: { relationshipId: uuidSchema },
        },
        response: {
          200: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as { relationshipId: string };
      return service.revokeAffiliation(
        credential(request),
        params.relationshipId,
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/affiliations',
    {
      schema: {
        operationId: 'listAffiliations',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: pageQuerySchema,
        response: { 200: collection, ...readErrors },
      },
    },
    async (request) =>
      service.listAffiliations(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/tags',
    {
      schema: {
        operationId: 'createTag',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'label'],
          properties: {
            id: uuidSchema,
            label: { type: 'string', minLength: 1, maxLength: 80 },
          },
        },
        response: {
          201: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as { id: string; label: string };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.createTag(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/tag-assignments',
    {
      schema: {
        operationId: 'assignTag',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'tagId', 'kind', 'entityId'],
          properties: {
            id: uuidSchema,
            tagId: uuidSchema,
            kind: {
              type: 'string',
              enum: ['organization', 'operation', 'site', 'network'],
            },
            entityId: uuidSchema,
          },
        },
        response: {
          201: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        id: string;
        tagId: string;
        kind: string;
        entityId: string;
      };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.assignTag(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.delete(
    '/api/v1/organizations/:organizationId/tag-assignments/:entityTagId',
    {
      schema: {
        operationId: 'removeTagAssignment',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'entityTagId'],
          properties: { organizationId: uuidSchema, entityTagId: uuidSchema },
        },
        response: {
          200: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        entityTagId: string;
      };
      return service.removeTag(
        credential(request),
        params.organizationId,
        params.entityTagId,
        selectedOrganization(request),
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/records',
    {
      schema: {
        operationId: 'listOrganizationRecords',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 99 },
            cursor: { type: 'string', minLength: 1, maxLength: 200 },
            tagId: uuidSchema,
          },
        },
        response: { 200: collection, ...readErrors },
      },
    },
    async (request) =>
      service.listRecords(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as { limit?: number; cursor?: string; tagId?: string },
      ),
  );

  app.put(
    '/api/v1/me/channel-choices',
    {
      schema: {
        operationId: 'setChannelChoice',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'channel', 'purpose', 'state'],
          properties: {
            id: uuidSchema,
            channel: { type: 'string', enum: ['email', 'phone', 'mail'] },
            purpose: { type: 'string', minLength: 1, maxLength: 80 },
            state: { type: 'string', enum: ['opted_in', 'opted_out'] },
          },
        },
        response: {
          200: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const body = request.body as {
        id: string;
        channel: string;
        purpose: string;
        state: string;
      };
      assertIdempotencyKey(request, body.id);
      return service.setChannelChoice(credential(request), body);
    },
  );

  app.get(
    '/api/v1/me/channel-choices',
    {
      schema: {
        operationId: 'listChannelChoices',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: { 200: collection, ...readErrors },
      },
    },
    async (request) =>
      service.listChannelChoices(
        credential(request),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/accounts/:personId',
    {
      schema: {
        operationId: 'getOrganizationAccount',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'personId'],
          properties: { organizationId: uuidSchema, personId: uuidSchema },
        },
        response: {
          200: { type: 'object', additionalProperties: true },
          ...readErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        personId: string;
      };
      return service.account(
        credential(request),
        params.organizationId,
        params.personId,
        selectedOrganization(request),
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/accounts/:personId/disable',
    {
      schema: {
        operationId: 'disableOrganizationAccount',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'personId'],
          properties: { organizationId: uuidSchema, personId: uuidSchema },
        },
        response: {
          200: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        personId: string;
      };
      return service.setAccountStatus(
        credential(request),
        params.organizationId,
        params.personId,
        selectedOrganization(request),
        'disabled',
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/accounts/:personId/enable',
    {
      schema: {
        operationId: 'enableOrganizationAccount',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'personId'],
          properties: { organizationId: uuidSchema, personId: uuidSchema },
        },
        response: {
          200: { type: 'object', additionalProperties: true },
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        personId: string;
      };
      return service.setAccountStatus(
        credential(request),
        params.organizationId,
        params.personId,
        selectedOrganization(request),
        'active',
      );
    },
  );
}
