import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ApiError } from '../../foundation/errors.js';
import { errorSchema, uuidPattern, uuidSchema } from '../../foundation/http.js';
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
    context: { type: 'object', additionalProperties: true },
    actor: { type: 'object', additionalProperties: true },
    representation: { type: 'object', additionalProperties: true },
    workspace: { type: 'object', additionalProperties: true },
    organizations: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
    },
  },
} as const;

function selectedOrganization(request: FastifyRequest): string | undefined {
  const header = request.headers['x-becomuna-organization'];
  if (header === undefined) {
    return undefined;
  }
  const value = Array.isArray(header) ? header[0] : header;
  if (!value || !uuidPattern.test(value)) {
    throw new ApiError(
      400,
      'invalid_request',
      'The organization selection is invalid.',
      {
        fields: { 'X-Becomuna-Organization': ['uuid'] },
      },
    );
  }
  return value;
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
          required: ['idToken'],
          properties: {
            idToken: { type: 'string', minLength: 20, maxLength: 8192 },
          },
        },
        response: {
          201: sessionSchema,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as { idToken: string };
      return reply
        .status(201)
        .send(await service.open(body.idToken, selectedOrganization(request)));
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
                items: { type: 'object', additionalProperties: true },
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
}
