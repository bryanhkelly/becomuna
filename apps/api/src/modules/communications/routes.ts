import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
  HookHandlerDoneFunction,
} from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  collectionSchemaOf,
  errorSchema,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import {
  createCommunicationsService,
  type DigestScheduleInput,
} from './service.js';

const notificationSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'kind', 'state', 'payload', 'createdAt'],
  properties: {
    id: uuidSchema,
    kind: { type: 'string' },
    state: { type: 'string', enum: ['unread', 'read', 'archived'] },
    payload: { type: 'object', additionalProperties: true },
    createdAt: { type: 'string', format: 'date-time' },
  },
} as const;

const collectionSchema = collectionSchemaOf(notificationSchema);
const feedQuerySchema = {
  ...pageQuerySchema,
  properties: {
    ...pageQuerySchema.properties,
    state: { type: 'string', enum: ['unread'] },
  },
} as const;
const summarySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['unread'],
  properties: { unread: { type: 'integer', minimum: 0 } },
} as const;
const outcomeSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['notificationId', 'state'],
  properties: {
    notificationId: uuidSchema,
    state: { type: 'string', enum: ['unread', 'read', 'archived'] },
  },
} as const;
const clockTime = {
  type: 'string',
  pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$',
} as const;
const quietHoursSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['quietHours'],
  properties: {
    quietHours: {
      type: 'object',
      nullable: true,
      additionalProperties: false,
      required: ['startsAt', 'endsAt', 'timeZone', 'updatedAt'],
      properties: {
        startsAt: clockTime,
        endsAt: clockTime,
        timeZone: { type: 'string' },
        updatedAt: { type: 'string', format: 'date-time' },
      },
    },
  },
} as const;
const digestSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['digest'],
  properties: {
    digest: {
      type: 'object',
      nullable: true,
      additionalProperties: false,
      required: ['cadence', 'sendAt', 'weekday', 'timeZone', 'updatedAt'],
      properties: {
        cadence: { type: 'string', enum: ['daily', 'weekly'] },
        sendAt: clockTime,
        weekday: { type: 'integer', minimum: 1, maximum: 7, nullable: true },
        timeZone: { type: 'string' },
        updatedAt: { type: 'string', format: 'date-time' },
      },
    },
  },
} as const;
const params = {
  type: 'object',
  additionalProperties: false,
  required: ['notificationId'],
  properties: { notificationId: uuidSchema },
} as const;
const errors = {
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
} as const;

const campaignSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'organizationId',
    'senderId',
    'title',
    'state',
    'scheduledAt',
    'createdAt',
  ],
  properties: {
    id: uuidSchema,
    organizationId: uuidSchema,
    senderId: uuidSchema,
    title: { type: 'string' },
    state: {
      type: 'string',
      enum: ['draft', 'scheduled', 'sending', 'completed', 'cancelled'],
    },
    scheduledAt: { type: 'string', format: 'date-time', nullable: true },
    createdAt: { type: 'string', format: 'date-time' },
  },
} as const;
const campaignCollectionSchema = collectionSchemaOf(campaignSchema);
const campaignMessageFields = {
  id: uuidSchema,
  revision: { type: 'integer', minimum: 1, maximum: 2147483647 },
  subject: { type: 'string', minLength: 1, maxLength: 200 },
  bodyText: { type: 'string', minLength: 1, maxLength: 20000 },
} as const;
const campaignMessageSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'revision', 'subject', 'bodyText', 'publishedAt'],
  properties: {
    ...campaignMessageFields,
    publishedAt: { type: 'string', format: 'date-time', nullable: true },
  },
} as const;
const campaignOutcomeSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['campaignId', 'state'],
  properties: {
    campaignId: uuidSchema,
    state: {
      type: 'string',
      enum: ['draft', 'scheduled', 'sending', 'completed', 'cancelled'],
    },
  },
} as const;

const campaignScheduleOutcomeSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['campaignId', 'state', 'recipientCount'],
  properties: {
    campaignId: uuidSchema,
    state: { type: 'string', enum: ['scheduled'] },
    recipientCount: { type: 'integer', minimum: 1, maximum: 1000 },
  },
} as const;

const deliveryDecisionSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['deliveryId', 'state', 'providerAccepted'],
  properties: {
    deliveryId: uuidSchema,
    state: { type: 'string', enum: ['queued', 'suppressed'] },
    providerAccepted: { type: 'boolean', enum: [false] },
  },
} as const;

const organizationParams = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId'],
  properties: { organizationId: uuidSchema },
} as const;
const campaignParams = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId', 'campaignId'],
  properties: {
    organizationId: uuidSchema,
    campaignId: uuidSchema,
  },
} as const;

/** Personal notification and preference responses are never cached. */
function noStore(
  _request: FastifyRequest,
  reply: FastifyReply,
  done: HookHandlerDoneFunction,
) {
  reply.header('Cache-Control', 'private, no-store');
  done();
}

export function registerCommunicationsRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createCommunicationsService(database);
  app.get(
    '/api/v1/me/notifications',
    {
      onRequest: noStore,
      schema: {
        operationId: 'listMyNotifications',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        querystring: feedQuerySchema,
        response: { 200: collectionSchema, ...errors },
      },
    },
    async (request) =>
      service.list(
        bearerCredential(request.headers.authorization),
        request.query as {
          limit?: number;
          cursor?: string;
          state?: 'unread';
        },
      ),
  );

  app.get(
    '/api/v1/me/notifications/summary',
    {
      onRequest: noStore,
      schema: {
        operationId: 'getMyNotificationSummary',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        response: { 200: summarySchema, ...errors },
      },
    },
    async (request) =>
      service.summary(bearerCredential(request.headers.authorization)),
  );

  app.post(
    '/api/v1/me/notifications/:notificationId/read',
    {
      onRequest: noStore,
      schema: {
        operationId: 'markMyNotificationRead',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        params,
        response: { 200: outcomeSchema, ...errors },
      },
    },
    async (request) =>
      service.markRead(
        bearerCredential(request.headers.authorization),
        (request.params as { notificationId: string }).notificationId,
      ),
  );

  for (const [action, operationId, state] of [
    ['unread', 'markMyNotificationUnread', 'unread'],
    ['dismiss', 'dismissMyNotification', 'archived'],
  ] as const) {
    app.post(
      `/api/v1/me/notifications/:notificationId/${action}`,
      {
        onRequest: noStore,
        schema: {
          operationId,
          tags: ['Communications'],
          security: [{ bearerAuth: [] }],
          params,
          response: { 200: outcomeSchema, ...errors },
        },
      },
      async (request) =>
        service.setState(
          bearerCredential(request.headers.authorization),
          (request.params as { notificationId: string }).notificationId,
          state,
        ),
    );
  }

  app.post(
    '/api/v1/me/notifications/read-all',
    {
      onRequest: noStore,
      schema: {
        operationId: 'markAllMyNotificationsRead',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          properties: { through: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['read'],
            properties: { read: { type: 'integer', minimum: 0 } },
          },
          ...errors,
        },
      },
    },
    async (request) =>
      service.markAllRead(
        bearerCredential(request.headers.authorization),
        request.body ?? {},
      ),
  );

  // Quiet hours hold notification email (not security or emergency email)
  // during one daily period in the person's own time zone.
  const quietHoursPath = '/api/v1/me/notification-quiet-hours';
  app.get(
    quietHoursPath,
    {
      onRequest: noStore,
      schema: {
        operationId: 'getMyNotificationQuietHours',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        response: { 200: quietHoursSchema, ...errors },
      },
    },
    async (request) =>
      service.quietHours(bearerCredential(request.headers.authorization)),
  );
  app.put(
    quietHoursPath,
    {
      onRequest: noStore,
      schema: {
        operationId: 'setMyNotificationQuietHours',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['startsAt', 'endsAt', 'timeZone'],
          properties: {
            startsAt: clockTime,
            endsAt: clockTime,
            timeZone: { type: 'string', minLength: 1, maxLength: 64 },
          },
        },
        response: { 200: quietHoursSchema, 400: errorSchema, ...errors },
      },
    },
    async (request) =>
      service.setQuietHours(
        bearerCredential(request.headers.authorization),
        request.body as { startsAt: string; endsAt: string; timeZone: string },
      ),
  );
  app.delete(
    quietHoursPath,
    {
      onRequest: noStore,
      schema: {
        operationId: 'clearMyNotificationQuietHours',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        response: { 200: quietHoursSchema, ...errors },
      },
    },
    async (request) =>
      service.clearQuietHours(bearerCredential(request.headers.authorization)),
  );

  // A summary replaces one-at-a-time activity email (grades, feedback and
  // messages) with one daily or weekly email. Other classes are unaffected.
  const digestPath = '/api/v1/me/notification-digest';
  app.get(
    digestPath,
    {
      onRequest: noStore,
      schema: {
        operationId: 'getMyNotificationDigest',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        response: { 200: digestSchema, ...errors },
      },
    },
    async (request) =>
      service.digestSchedule(bearerCredential(request.headers.authorization)),
  );
  app.put(
    digestPath,
    {
      onRequest: noStore,
      schema: {
        operationId: 'setMyNotificationDigest',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['cadence', 'sendAt', 'timeZone'],
          properties: {
            cadence: { type: 'string', enum: ['daily', 'weekly'] },
            sendAt: clockTime,
            // ISO weekday, Monday is 1; required for a weekly summary only.
            weekday: { type: 'integer', minimum: 1, maximum: 7 },
            timeZone: { type: 'string', minLength: 1, maxLength: 64 },
          },
        },
        response: { 200: digestSchema, 400: errorSchema, ...errors },
      },
    },
    async (request) =>
      service.setDigestSchedule(
        bearerCredential(request.headers.authorization),
        request.body as DigestScheduleInput,
      ),
  );
  app.delete(
    digestPath,
    {
      onRequest: noStore,
      schema: {
        operationId: 'clearMyNotificationDigest',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        response: { 200: digestSchema, ...errors },
      },
    },
    async (request) =>
      service.clearDigestSchedule(
        bearerCredential(request.headers.authorization),
      ),
  );

  // Public unsubscribe, the token in the path being the only authority. Mail
  // providers send one-click unsubscribe (RFC 8058) as a form POST with the
  // body "List-Unsubscribe=One-Click", so form bodies are accepted and ignored
  // here only; elsewhere the API stays JSON.
  app.register((scope, _options, done) => {
    for (const type of [
      'application/x-www-form-urlencoded',
      'multipart/form-data',
    ]) {
      scope.addContentTypeParser(
        type,
        { parseAs: 'string', bodyLimit: 4096 },
        (_request, _body, next) => next(null, undefined),
      );
    }
    scope.post(
      '/api/v1/public/campaign-unsubscribes/:token',
      {
        schema: {
          operationId: 'unsubscribeFromCampaignEmail',
          tags: ['Communications'],
          security: [],
          params: {
            type: 'object',
            additionalProperties: false,
            required: ['token'],
            properties: { token: uuidSchema },
          },
          response: {
            200: {
              type: 'object',
              additionalProperties: false,
              required: ['organizationName'],
              properties: { organizationName: { type: 'string' } },
            },
            ...errors,
          },
        },
      },
      async (request) =>
        service.unsubscribe((request.params as { token: string }).token),
    );

    scope.post(
      '/api/v1/public/notification-unsubscribes/:token',
      {
        schema: {
          operationId: 'unsubscribeFromNotificationEmail',
          tags: ['Communications'],
          security: [],
          params: {
            type: 'object',
            additionalProperties: false,
            required: ['token'],
            properties: { token: uuidSchema },
          },
          response: {
            200: {
              type: 'object',
              additionalProperties: false,
              required: ['choice'],
              properties: {
                choice: {
                  type: 'string',
                  enum: [
                    'alerts',
                    'learning',
                    'communications',
                    'purchases',
                    'schedule',
                    'summary',
                  ],
                },
              },
            },
            ...errors,
          },
        },
      },
      async (request) =>
        service.unsubscribeNotificationEmail(
          (request.params as { token: string }).token,
        ),
    );

    scope.post(
      '/api/v1/public/event-invitation-email-stops/:token',
      {
        schema: {
          operationId: 'stopEventInvitationEmail',
          tags: ['Communications'],
          security: [],
          description:
            'Stops calendar invitation email from every organizer to the address that received this link. Repeating it changes nothing.',
          params: {
            type: 'object',
            additionalProperties: false,
            required: ['token'],
            properties: { token: uuidSchema },
          },
          response: { 204: { type: 'null' }, ...errors },
        },
      },
      async (request, reply) => {
        await service.stopEventInvitationEmail(
          (request.params as { token: string }).token,
        );
        return reply.status(204).send();
      },
    );
    done();
  });

  app.get(
    '/api/v1/organizations/:organizationId/campaigns',
    {
      schema: {
        operationId: 'listOrganizationCampaigns',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: pageQuerySchema,
        response: { 200: campaignCollectionSchema, ...errors },
      },
    },
    async (request) =>
      service.listCampaigns(
        bearerCredential(request.headers.authorization),
        (request.params as { organizationId: string }).organizationId,
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/campaigns/:campaignId',
    {
      schema: {
        operationId: 'getOrganizationCampaign',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        params: campaignParams,
        response: { 200: campaignSchema, ...errors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        campaignId: string;
      };
      return service.getCampaign(
        bearerCredential(request.headers.authorization),
        params.organizationId,
        params.campaignId,
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/campaigns',
    {
      schema: {
        operationId: 'createDraftCampaign',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'senderId', 'title'],
          properties: {
            id: uuidSchema,
            senderId: uuidSchema,
            title: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
        response: { 201: campaignOutcomeSchema, ...errors },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        id: string;
        senderId: string;
        title: string;
      };
      const result = await service.createCampaign(
        bearerCredential(request.headers.authorization),
        (request.params as { organizationId: string }).organizationId,
        body,
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/campaigns/:campaignId/message',
    {
      schema: {
        operationId: 'appendCampaignMessageVersion',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        params: campaignParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'revision', 'subject', 'bodyText'],
          properties: campaignMessageFields,
        },
        response: { 200: campaignMessageSchema, ...errors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        campaignId: string;
      };
      return service.appendCampaignMessage(
        bearerCredential(request.headers.authorization),
        params.organizationId,
        params.campaignId,
        request.body as {
          id: string;
          revision: number;
          subject: string;
          bodyText: string;
        },
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/campaigns/:campaignId/message',
    {
      schema: {
        operationId: 'getCampaignMessageVersion',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        params: campaignParams,
        response: { 200: campaignMessageSchema, ...errors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        campaignId: string;
      };
      return service.readCampaignMessage(
        bearerCredential(request.headers.authorization),
        params.organizationId,
        params.campaignId,
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/campaigns/:campaignId/schedule',
    {
      schema: {
        operationId: 'scheduleOrganizationCampaign',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        params: campaignParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['listId', 'scheduledAt'],
          properties: {
            listId: uuidSchema,
            scheduledAt: { type: 'string', format: 'date-time' },
          },
        },
        response: { 200: campaignScheduleOutcomeSchema, ...errors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        campaignId: string;
      };
      return service.scheduleCampaign(
        bearerCredential(request.headers.authorization),
        params.organizationId,
        params.campaignId,
        request.body as { listId: string; scheduledAt: string },
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/campaigns/:campaignId/cancellation',
    {
      schema: {
        operationId: 'cancelOrganizationCampaign',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        params: campaignParams,
        response: { 200: campaignOutcomeSchema, ...errors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        campaignId: string;
      };
      return service.cancelCampaign(
        bearerCredential(request.headers.authorization),
        params.organizationId,
        params.campaignId,
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/campaigns/:campaignId/delivery-intents',
    {
      schema: {
        operationId: 'prepareCampaignDeliveryIntent',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        params: campaignParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['recipientId', 'deliveryId'],
          properties: {
            recipientId: uuidSchema,
            deliveryId: uuidSchema,
          },
        },
        response: { 200: deliveryDecisionSchema, ...errors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        campaignId: string;
      };
      return service.prepareDelivery(
        bearerCredential(request.headers.authorization),
        params.organizationId,
        params.campaignId,
        request.body as { recipientId: string; deliveryId: string },
      );
    },
  );
}
