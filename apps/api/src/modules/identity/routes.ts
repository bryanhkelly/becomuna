import type { FastifyInstance, FastifyRequest } from 'fastify';
import { readOrganizationHeader } from '../../foundation/context.js';
import {
  actorSchema,
  collectionSchemaOf,
  contextGrantSchema,
  errorSchema,
  guardianAuthorityScopeSchema,
  organizationSchema,
  recordSchemaOf,
  representationSchema,
  uuidSchema,
  workspaceSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { IdentityService } from './service.js';

const sessionSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'accountId',
    'personId',
    'givenName',
    'familyName',
    'sessionId',
    'expiresAt',
    'authenticationMethod',
    'context',
    'actor',
    'representation',
    'workspace',
    'organizations',
  ],
  properties: {
    credential: { type: 'string' },
    accountId: uuidSchema,
    personId: uuidSchema,
    givenName: { type: 'string' },
    familyName: { type: 'string' },
    sessionId: uuidSchema,
    expiresAt: { type: 'string' },
    authenticationMethod: { type: 'string' },
    context: contextGrantSchema,
    actor: actorSchema,
    representation: representationSchema,
    workspace: workspaceSchema,
    organizations: {
      type: 'array',
      items: organizationSchema,
    },
  },
} as const;

function selectedOrganization(request: FastifyRequest): string | undefined {
  return readOrganizationHeader(request.headers['x-becomuna-organization']);
}

export function registerIdentityRoutes(
  app: FastifyInstance,
  service: IdentityService,
): void {
  app.post(
    '/api/v1/auth/sessions',
    {
      schema: {
        operationId: 'createAuthSession',
        tags: ['Identity'],
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            idToken: { type: 'string', minLength: 20, maxLength: 8192 },
            email: { type: 'string', format: 'email', maxLength: 320 },
            accessCode: { type: 'string', minLength: 12, maxLength: 256 },
          },
          oneOf: [
            { required: ['idToken'] },
            { required: ['email', 'accessCode'] },
          ],
        },
        response: {
          201: sessionSchema,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          429: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as
        { idToken: string } | { email: string; accessCode: string };
      return reply
        .status(201)
        .send(
          await service.authenticate(
            body,
            request.ip,
            selectedOrganization(request),
          ),
        );
    },
  );

  app.post(
    '/api/v1/auth/registrations',
    {
      schema: {
        operationId: 'acceptAccessInvitation',
        tags: ['Identity'],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['email', 'invitationCode', 'accessCode'],
          properties: {
            email: { type: 'string', format: 'email', maxLength: 320 },
            invitationCode: { type: 'string', minLength: 24, maxLength: 128 },
            accessCode: { type: 'string', minLength: 12, maxLength: 256 },
          },
        },
        response: {
          201: sessionSchema,
          400: errorSchema,
          401: errorSchema,
          429: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        email: string;
        invitationCode: string;
        accessCode: string;
      };
      return reply
        .status(201)
        .send(await service.acceptInvitation(body, request.ip));
    },
  );

  app.get(
    '/api/v1/auth/sessions/current',
    {
      schema: {
        operationId: 'getCurrentSession',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        response: { 200: sessionSchema, 401: errorSchema },
      },
    },
    async (request) =>
      service.current(
        bearerCredential(request.headers.authorization),
        selectedOrganization(request),
      ),
  );

  app.get(
    '/api/v1/auth/contexts',
    {
      schema: {
        operationId: 'listAuthContexts',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items', 'nextCursor'],
            properties: {
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: [
                    'grantId',
                    'personId',
                    'givenName',
                    'familyName',
                    'grantKind',
                    'selected',
                  ],
                  properties: {
                    grantId: uuidSchema,
                    personId: uuidSchema,
                    givenName: { type: 'string' },
                    familyName: { type: 'string' },
                    grantKind: { type: 'string' },
                    purpose: { type: 'string', nullable: true },
                    validTo: { type: 'string', nullable: true },
                    selected: { type: 'boolean' },
                  },
                },
              },
              nextCursor: { type: 'string', nullable: true },
            },
          },
          401: errorSchema,
        },
      },
    },
    async (request) =>
      service.contexts(bearerCredential(request.headers.authorization)),
  );

  app.post(
    '/api/v1/auth/context',
    {
      schema: {
        operationId: 'selectAuthContext',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['grantId'],
          properties: { grantId: uuidSchema },
        },
        response: { 200: sessionSchema, 401: errorSchema, 404: errorSchema },
      },
    },
    async (request) => {
      const body = request.body as { grantId: string };
      return service.select(
        bearerCredential(request.headers.authorization),
        body.grantId,
        selectedOrganization(request),
      );
    },
  );

  app.delete(
    '/api/v1/auth/sessions/current',
    {
      schema: {
        operationId: 'deleteCurrentSession',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        response: { 204: { type: 'null' }, 401: errorSchema },
      },
    },
    async (request, reply) => {
      await service.revoke(bearerCredential(request.headers.authorization));
      return reply.status(204).send();
    },
  );

  app.get(
    '/api/v1/guardian-authorities',
    {
      schema: {
        operationId: 'listGuardianAuthorities',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 99 },
            cursor: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              authorityId: uuidSchema,
              personId: uuidSchema,
              givenName: { type: 'string' },
              familyName: { type: 'string' },
              scope: guardianAuthorityScopeSchema,
              verifiedBy: uuidSchema,
              validFrom: { type: 'string', nullable: true },
              validTo: { type: 'string', nullable: true },
            }),
          ),
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
        },
      },
    },
    async (request) =>
      service.dependents(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/guardian-authorities/:authorityId/revocation',
    {
      schema: {
        operationId: 'revokeGuardianAuthority',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['authorityId'],
          properties: { authorityId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['authorityId', 'revokedAt'],
            properties: {
              authorityId: uuidSchema,
              revokedAt: { type: 'string' },
            },
          },
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { authorityId: string };
      return service.revokeGuardian(
        bearerCredential(request.headers.authorization),
        params.authorityId,
      );
    },
  );
}
