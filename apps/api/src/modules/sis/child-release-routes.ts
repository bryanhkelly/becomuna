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
import type { SchemaTypes } from '../../foundation/schema-types.js';
import {
  createChildReleaseService,
  releaseBases,
} from './child-release-service.js';

const text = { type: 'string' } as const;
const bool = { type: 'boolean' } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;
const nullableTimestamp = { ...timestamp, nullable: true } as const;
const name = { type: 'string', minLength: 1, maxLength: 100 } as const;
const account = { type: 'string', minLength: 15, maxLength: 2000 } as const;
const basis = { type: 'string', enum: releaseBases } as const;
const shared = { tags: ['SIS'], security: [{ bearerAuth: [] }] };
const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;

/** Reads and answers are never cached outside the page showing them. */
function credential(request: FastifyRequest, reply: FastifyReply) {
  reply.header('Cache-Control', 'private, no-store');
  return bearerCredential(request.headers.authorization);
}

export function registerChildReleaseRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createChildReleaseService(database);
  app.get(
    '/api/v1/me/pickup-collectors',
    {
      schema: {
        ...shared,
        operationId: 'listMyPickupCollectors',
        querystring: recordSchemaOf({ learnerId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            mayAuthorize: bool,
            onHold: bool,
            items: {
              type: 'array',
              items: recordSchemaOf({
                authorizationId: uuidSchema,
                givenName: text,
                familyName: text,
                relationship: { ...text, nullable: true },
                isSelf: bool,
                validFrom: timestamp,
                validTo: nullableTimestamp,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.collectors(credential(request, reply), request.query.learnerId),
  );
  app.post(
    '/api/v1/me/pickup-collectors',
    {
      schema: {
        ...shared,
        operationId: 'addMyPickupCollector',
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['learnerId', 'self', 'idempotencyKey'],
          properties: {
            learnerId: uuidSchema,
            /** The guardian themself; the names are then not needed. */
            self: bool,
            givenName: name,
            familyName: name,
            relationship: { ...name, maxLength: 60 },
            validTo: timestamp,
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: {
          200: recordSchemaOf({ authorizationId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.addCollector(credential(request, reply), request.body),
  );
  app.post(
    '/api/v1/me/pickup-collectors/:authorizationId/revocation',
    {
      schema: {
        ...shared,
        operationId: 'revokeMyPickupCollector',
        params: recordSchemaOf({ authorizationId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            authorizationId: uuidSchema,
            revokedAt: timestamp,
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.stopCollector(
        credential(request, reply),
        request.params.authorizationId,
      ),
  );
  app.get(
    '/api/v1/student-custody-holds',
    {
      schema: {
        ...shared,
        operationId: 'listStudentCustodyHolds',
        querystring: {
          ...pageQuerySchema,
          required: ['operationId'],
          properties: {
            ...pageQuerySchema.properties,
            operationId: uuidSchema,
          },
        },
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              custodyHoldId: uuidSchema,
              personId: uuidSchema,
              givenName: text,
              familyName: text,
              reason: text,
              recordedByName: text,
              validFrom: timestamp,
              validTo: nullableTimestamp,
              /** The open request to lift it, if someone has asked. */
              release: {
                ...recordSchemaOf({
                  releaseId: uuidSchema,
                  basis,
                  evidence: text,
                  requestedByName: text,
                  requestedAt: timestamp,
                  requestedByMe: bool,
                }),
                nullable: true,
              },
            }),
          ),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.holds(credential(request, reply), request.query),
  );
  app.post(
    '/api/v1/student-custody-holds/:custodyHoldId/releases',
    {
      schema: {
        ...shared,
        operationId: 'requestStudentCustodyHoldRelease',
        params: recordSchemaOf({ custodyHoldId: uuidSchema }),
        body: recordSchemaOf({
          operationId: uuidSchema,
          basis,
          evidence: account,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: recordSchemaOf({
            releaseId: uuidSchema,
            state: { type: 'string', enum: ['requested'] },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.requestRelease(
        credential(request, reply),
        request.params.custodyHoldId,
        request.body,
      ),
  );
  app.post(
    '/api/v1/student-custody-holds/:custodyHoldId/releases/:releaseId/decision',
    {
      schema: {
        ...shared,
        operationId: 'decideStudentCustodyHoldRelease',
        params: recordSchemaOf({
          custodyHoldId: uuidSchema,
          releaseId: uuidSchema,
        }),
        body: recordSchemaOf({
          operationId: uuidSchema,
          decision: { type: 'string', enum: ['approved', 'declined'] },
          note: account,
        }),
        response: {
          200: recordSchemaOf({
            releaseId: uuidSchema,
            state: { type: 'string', enum: ['approved', 'declined'] },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.decideRelease(
        credential(request, reply),
        request.params.custodyHoldId,
        request.params.releaseId,
        request.body,
      ),
  );
}
