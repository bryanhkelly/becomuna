import type {
  FastifyInstance,
  FastifyRequest,
  FastifyReply,
  HookHandlerDoneFunction,
} from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  collectionSchemaOf,
  errorSchema,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import { createSessionAdministrationService } from './session-administration-service.js';

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  500: errorSchema,
  503: errorSchema,
} as const;

function noStore(
  _request: FastifyRequest,
  reply: FastifyReply,
  done: HookHandlerDoneFunction,
) {
  reply.header('Cache-Control', 'no-store');
  done();
}

const idleStateSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['lastRecordedActivityAt', 'idleTimeoutMinutes', 'idleExpiresAt'],
  properties: {
    lastRecordedActivityAt: { type: 'string' },
    idleTimeoutMinutes: { type: ['integer', 'null'], minimum: 1 },
    idleExpiresAt: { type: ['string', 'null'] },
  },
} as const;

/** Registered on the session-management branch ahead of migration
 * allocation: the routes need the account-session administration SQL. */
export function registerSessionAdministrationRoutes(
  app: FastifyInstance,
  database: Database,
) {
  const service = createSessionAdministrationService(database);
  app.get(
    '/api/v1/auth/sessions',
    {
      onRequest: noStore,
      schema: {
        operationId: 'listAccountSessions',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf({
            type: 'object',
            additionalProperties: false,
            required: [
              'id',
              'authenticationMethod',
              'authenticatedAt',
              'lastRecordedActivityAt',
              'expiresAt',
              'current',
              'managedDevice',
              'sharedDevice',
            ],
            properties: {
              id: uuidSchema,
              authenticationMethod: { type: 'string' },
              authenticatedAt: { type: 'string' },
              lastRecordedActivityAt: { type: 'string' },
              expiresAt: { type: 'string' },
              current: { type: 'boolean' },
              managedDevice: { type: 'boolean' },
              sharedDevice: { type: 'boolean' },
            },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.list(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );
  app.get(
    '/api/v1/auth/sessions/:sessionId/activity',
    {
      onRequest: noStore,
      schema: {
        operationId: 'listAccountSessionActivity',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['sessionId'],
          properties: { sessionId: uuidSchema },
        },
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['data'],
            properties: {
              data: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['id', 'kind', 'pageId', 'receivedAt'],
                  properties: {
                    id: uuidSchema,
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
      service.sessionActivity(
        bearerCredential(request.headers.authorization),
        (request.params as { sessionId: string }).sessionId,
        (request.query as { limit?: number }).limit ?? 10,
      ),
  );
  app.get(
    '/api/v1/auth/sessions/current/idle',
    {
      onRequest: noStore,
      schema: {
        operationId: 'getCurrentSessionIdleState',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        response: { 200: idleStateSchema, ...errors },
      },
    },
    (request) =>
      service.idleState(bearerCredential(request.headers.authorization), false),
  );
  app.post(
    '/api/v1/auth/sessions/current/activity',
    {
      onRequest: noStore,
      schema: {
        operationId: 'recordCurrentSessionActivity',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        response: { 200: idleStateSchema, ...errors },
      },
    },
    (request) =>
      service.idleState(bearerCredential(request.headers.authorization), true),
  );
  app.delete(
    '/api/v1/auth/sessions/others',
    {
      onRequest: noStore,
      schema: {
        operationId: 'revokeAllOtherAccountSessions',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['revokedCount'],
            properties: { revokedCount: { type: 'integer', minimum: 0 } },
          },
          ...errors,
        },
      },
    },
    (request) =>
      service.revokeAllOther(bearerCredential(request.headers.authorization)),
  );
  app.delete<{ Params: { sessionId: string } }>(
    '/api/v1/auth/sessions/:sessionId',
    {
      onRequest: noStore,
      schema: {
        operationId: 'revokeOtherAccountSession',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['sessionId'],
          properties: { sessionId: uuidSchema },
        },
        response: { 204: { type: 'null' }, ...errors },
      },
    },
    async (request, reply) => {
      await service.revokeOther(
        bearerCredential(request.headers.authorization),
        request.params.sessionId,
      );
      return reply.status(204).send();
    },
  );

  const deviceParams = {
    type: 'object',
    additionalProperties: false,
    required: ['deviceId'],
    properties: { deviceId: uuidSchema },
  } as const;
  const revokedSchema = {
    type: 'object',
    additionalProperties: false,
    required: ['revokedCount'],
    properties: { revokedCount: { type: 'integer', minimum: 0 } },
  } as const;
  app.get(
    '/api/v1/auth/devices',
    {
      onRequest: noStore,
      schema: {
        operationId: 'listSignInDevices',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['data'],
            properties: {
              data: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: [
                    'id',
                    'label',
                    'firstSeenAt',
                    'lastSeenAt',
                    'current',
                    'activeSessions',
                  ],
                  properties: {
                    id: uuidSchema,
                    label: { type: ['string', 'null'] },
                    firstSeenAt: { type: 'string' },
                    lastSeenAt: { type: 'string' },
                    current: { type: 'boolean' },
                    activeSessions: { type: 'integer', minimum: 0 },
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
      service.devices(bearerCredential(request.headers.authorization)),
  );
  app.patch<{ Params: { deviceId: string }; Body: { label: string | null } }>(
    '/api/v1/auth/devices/:deviceId',
    {
      onRequest: noStore,
      schema: {
        operationId: 'renameSignInDevice',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        params: deviceParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['label'],
          properties: {
            label: { type: ['string', 'null'], maxLength: 60 },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'label'],
            properties: {
              id: uuidSchema,
              label: { type: ['string', 'null'] },
            },
          },
          ...errors,
        },
      },
    },
    (request) =>
      service.renameDevice(
        bearerCredential(request.headers.authorization),
        request.params.deviceId,
        request.body.label,
      ),
  );
  app.delete<{ Params: { deviceId: string } }>(
    '/api/v1/auth/devices/:deviceId',
    {
      onRequest: noStore,
      schema: {
        operationId: 'forgetSignInDevice',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        params: deviceParams,
        response: { 200: revokedSchema, ...errors },
      },
    },
    (request) =>
      service.forgetDevice(
        bearerCredential(request.headers.authorization),
        request.params.deviceId,
      ),
  );
  app.post<{ Params: { sessionId: string } }>(
    '/api/v1/auth/sessions/:sessionId/report-unrecognized',
    {
      onRequest: noStore,
      schema: {
        operationId: 'reportUnrecognizedSignIn',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['sessionId'],
          properties: { sessionId: uuidSchema },
        },
        response: { 200: revokedSchema, ...errors },
      },
    },
    (request) =>
      service.reportUnrecognized(
        bearerCredential(request.headers.authorization),
        request.params.sessionId,
      ),
  );
}
