import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  withCommandAttributionBoundary,
  withSessionSql,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import { isBrowserPushEndpoint } from './web-push.js';
import {
  errorSchema,
  idempotencyKeySchema,
  instant,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import {
  bearerCredential,
  deterministicId,
} from '../../foundation/identity.js';

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
} as const;
const shared = {
  tags: ['Communications'],
  security: [{ bearerAuth: [] }],
};
const endpointSchema = {
  type: 'string',
  minLength: 9,
  maxLength: 2048,
  pattern: '^https://\\S+$',
} as const;
const subscriptionsSchema = recordSchemaOf({
  /** VAPID application server key for PushManager.subscribe; null when push is off. */
  publicKey: { type: ['string', 'null'] },
  items: {
    type: 'array',
    items: recordSchemaOf({
      subscriptionId: uuidSchema,
      endpoint: { type: 'string' },
      userAgent: { type: ['string', 'null'] },
      createdAt: { type: 'string', format: 'date-time' },
      lastSuccessAt: { type: ['string', 'null'], format: 'date-time' },
    }),
  },
});

interface SaveInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  userAgent?: string;
  idempotencyKey: string;
}

function noStore(
  _request: FastifyRequest,
  reply: FastifyReply,
  done: () => void,
) {
  reply.header('cache-control', 'no-store');
  done();
}

/**
 * A person's browsers for web push. The browser subscribes with the
 * server's VAPID public key and registers the subscription here; push
 * choices per category use the channel choices with channel `push`.
 */
export function registerPushRoutes(
  app: FastifyInstance,
  database: Database,
  publicKey: string | null,
) {
  const path = '/api/v1/me/push-subscriptions';

  app.get(
    path,
    {
      onRequest: noStore,
      schema: {
        ...shared,
        operationId: 'listMyPushSubscriptions',
        response: { 200: subscriptionsSchema, ...errors },
      },
    },
    async (request) =>
      withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => ({
          publicKey,
          items: (
            await sql.query<{
              subscription_id: string;
              endpoint: string;
              user_agent: string | null;
              created_at: Date;
              last_success_at: Date | null;
            }>(
              `SELECT subscription_id, endpoint, user_agent, created_at, last_success_at
                 FROM becomuna_auth.my_push_subscriptions()`,
            )
          ).rows.map((row) => ({
            subscriptionId: row.subscription_id,
            endpoint: row.endpoint,
            userAgent: row.user_agent,
            createdAt: instant(row.created_at),
            lastSuccessAt: row.last_success_at
              ? instant(row.last_success_at)
              : null,
          })),
        }),
      ),
  );

  app.put(
    path,
    {
      onRequest: noStore,
      schema: {
        ...shared,
        operationId: 'saveMyPushSubscription',
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['endpoint', 'keys', 'idempotencyKey'],
          properties: {
            endpoint: endpointSchema,
            keys: {
              type: 'object',
              additionalProperties: false,
              required: ['p256dh', 'auth'],
              properties: {
                p256dh: {
                  type: 'string',
                  pattern: '^[A-Za-z0-9_-]{80,100}={0,2}$',
                },
                auth: {
                  type: 'string',
                  pattern: '^[A-Za-z0-9_-]{16,32}={0,2}$',
                },
              },
            },
            userAgent: { type: 'string', maxLength: 300 },
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: {
          200: recordSchemaOf({ subscriptionId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request) => {
      if (!publicKey) {
        throw new ApiError(
          503,
          'unavailable',
          'Push notifications are not available.',
        );
      }
      const body = request.body as SaveInput;
      if (!isBrowserPushEndpoint(body.endpoint)) {
        throw new ApiError(
          400,
          'invalid_request',
          'The push endpoint is not a browser push service.',
        );
      }
      return withCommandAttributionBoundary(
        database,
        bearerCredential(request.headers.authorization),
        false,
        async (sql, principal) => {
          const subscriptionId = deterministicId([
            'push-subscription',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const saved = await sql.query<{ id: string | null }>(
            'SELECT becomuna_auth.save_my_push_subscription($1,$2,$3,$4,$5,$6,$7) AS id',
            [
              principal.sessionId,
              principal.digest,
              subscriptionId,
              body.endpoint,
              body.keys.p256dh,
              body.keys.auth,
              body.userAgent ?? null,
            ],
          );
          // A replay of this browser returns its existing subscription.
          const id = saved.rows[0]?.id;
          if (!id) {
            throw new ApiError(
              503,
              'unavailable',
              'The push subscription could not be verified.',
            );
          }
          return { subscriptionId: id };
        },
      );
    },
  );

  app.post(
    `${path}/removal`,
    {
      onRequest: noStore,
      schema: {
        ...shared,
        operationId: 'removeMyPushSubscription',
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['endpoint'],
          properties: { endpoint: endpointSchema },
        },
        response: {
          200: recordSchemaOf({ removed: { type: 'boolean' } }),
          ...errors,
        },
      },
    },
    async (request) =>
      withCommandAttributionBoundary(
        database,
        bearerCredential(request.headers.authorization),
        false,
        async (sql, principal) => {
          const removed = await sql.query<{ removed: boolean }>(
            'SELECT becomuna_auth.remove_my_push_subscription($1,$2,$3) AS removed',
            [
              principal.sessionId,
              principal.digest,
              (request.body as { endpoint: string }).endpoint,
            ],
          );
          return { removed: removed.rows[0]?.removed === true };
        },
      ),
  );
}
