import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { createOpenBadgeService } from './open-badge-service.js';
import type { BadgeSigning } from './open-badge.js';

/**
 * What a signed badge points to, for anyone checking it: the key that signed
 * it, who issued it, and whether it was withdrawn.
 */
export function registerOpenBadgeRoutes(
  server: FastifyInstance,
  database: Database,
  signing: BadgeSigning | undefined,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createOpenBadgeService(database, signing);
  const shared = { tags: ['Files'], security: [] };
  const key = recordSchemaOf({
    kty: { type: 'string' },
    n: { type: 'string' },
    e: { type: 'string' },
    alg: { type: 'string' },
    use: { type: 'string' },
    kid: { type: 'string' },
  });

  app.get(
    '/.well-known/jwks.json',
    {
      schema: {
        ...shared,
        operationId: 'listOpenBadgeKeys',
        summary: 'Every public key that signed badges',
        response: {
          200: recordSchemaOf({ keys: { type: 'array', items: key } }),
        },
      },
    },
    (_request, reply) => {
      reply.header('Cache-Control', 'public, max-age=300');
      return { keys: service.keys() };
    },
  );

  app.get(
    '/api/v1/open-badges/keys/:keyId',
    {
      schema: {
        ...shared,
        operationId: 'getOpenBadgeKey',
        summary: 'The public key that signed a badge',
        params: recordSchemaOf({
          keyId: { type: 'string', pattern: '^[\\w-]{43}$' },
        }),
        response: { 200: key, 400: errorSchema, 404: errorSchema },
      },
    },
    (request, reply) => {
      const found = service.key(request.params.keyId);
      reply.header('Cache-Control', 'public, max-age=300');
      return found;
    },
  );

  app.get(
    '/api/v1/open-badges/issuers/:organizationId',
    {
      schema: {
        ...shared,
        operationId: 'getOpenBadgeIssuer',
        summary: 'Who issued a badge',
        description:
          'The name of an organization that has issued a badge. Any other organization is not found.',
        params: recordSchemaOf({ organizationId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            id: { type: 'string' },
            type: { type: 'array', items: { type: 'string' } },
            name: { type: 'string' },
          }),
          400: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const profile = await service.issuer(request.params.organizationId);
      reply.header('Cache-Control', 'public, max-age=300');
      return profile;
    },
  );

  app.get(
    '/api/v1/open-badges/status/:code',
    {
      schema: {
        ...shared,
        operationId: 'getOpenBadgeStatus',
        summary: 'Whether a badge was withdrawn',
        description:
          'A signed W3C Bitstring Status List whose first entry is this badge.',
        produces: ['application/vc+jwt'],
        params: recordSchemaOf({
          code: { type: 'string', pattern: '^[\\w-]{1,100}$' },
        }),
        response: {
          200: { type: 'string' },
          400: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const list = await service.status(request.params.code);
      reply.header('Cache-Control', 'public, max-age=60');
      reply.type('application/vc+jwt');
      return list;
    },
  );
}
