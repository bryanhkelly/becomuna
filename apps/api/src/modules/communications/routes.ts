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
import { createCommunicationsService } from './service.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const notificationSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'kind',
    'state',
    'payload',
    'createdAt',
    'snoozedUntil',
    'muted',
  ],
  properties: {
    id: uuidSchema,
    kind: { type: 'string' },
    state: { type: 'string', enum: ['unread', 'read', 'archived'] },
    payload: { type: 'object', additionalProperties: true },
    context: {
      type: 'object',
      additionalProperties: false,
      description:
        'Current names of what the notification is about, limited to what the reader can open. Empty when nothing can be named.',
      properties: {
        personName: { type: 'string' },
        className: { type: 'string' },
        title: { type: 'string' },
        learnerName: { type: 'string' },
        preview: { type: 'string' },
        day: { type: 'string', format: 'date' },
        startsAt: { type: 'string', format: 'date-time' },
        endsAt: { type: 'string', format: 'date-time' },
        learnerId: {
          ...uuidSchema,
          description: 'The one learner whose page this opens.',
        },
        classId: {
          ...uuidSchema,
          description: 'The class this is read in, when it names none itself.',
        },
        calendarRowId: {
          ...uuidSchema,
          description: "The session in a guardian's own calendar.",
        },
      },
    },
    createdAt: { type: 'string', format: 'date-time' },
    snoozedUntil: {
      type: 'string',
      format: 'date-time',
      nullable: true,
      description:
        'When the notification comes back, or came back, after being put off.',
    },
    muted: {
      type: 'boolean',
      description: 'Its conversation or class is muted by this person.',
    },
  },
} as const;

const muteKind = { type: 'string', enum: ['conversation', 'class'] } as const;
const muteFields = { kind: muteKind, subjectId: uuidSchema } as const;
const muteParams = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'subjectId'],
  properties: muteFields,
} as const;
const mutesSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'subjectId', 'title', 'mutedAt'],
        properties: {
          ...muteFields,
          title: { type: 'string', nullable: true },
          mutedAt: { type: 'string', format: 'date-time' },
        },
      },
    },
  },
} as const;
const muteOutcomeSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'subjectId', 'muted'],
  properties: { ...muteFields, muted: { type: 'boolean' } },
} as const;

const collectionSchema = collectionSchemaOf(notificationSchema);
const feedQuerySchema = {
  ...pageQuerySchema,
  properties: {
    ...pageQuerySchema.properties,
    state: { type: 'string', enum: ['unread', 'snoozed'] },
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
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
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
        request.query,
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
        request.params.notificationId,
      ),
  );

  app.get(
    '/api/v1/me/notifications/:notificationId',
    {
      onRequest: noStore,
      schema: {
        operationId: 'getMyNotification',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        params,
        response: { 200: notificationSchema, ...errors },
      },
    },
    async (request) =>
      service.get(
        bearerCredential(request.headers.authorization),
        request.params.notificationId,
      ),
  );

  app.post(
    '/api/v1/me/notifications/:notificationId/snooze',
    {
      onRequest: noStore,
      schema: {
        operationId: 'snoozeMyNotification',
        tags: ['Communications'],
        description:
          'Hides a notification until a moment within 31 days, or shows it again now when `until` is null.',
        security: [{ bearerAuth: [] }],
        params,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['until'],
          properties: {
            until: { type: 'string', format: 'date-time', nullable: true },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['notificationId', 'snoozedUntil'],
            properties: {
              notificationId: uuidSchema,
              snoozedUntil: {
                type: 'string',
                format: 'date-time',
                nullable: true,
              },
            },
          },
          ...errors,
        },
      },
    },
    async (request) =>
      service.snooze(
        bearerCredential(request.headers.authorization),
        request.params.notificationId,
        request.body.until,
      ),
  );

  // A muted conversation or class still lists its updates, already read. Only
  // updates go quiet: what needs an answer is never muted.
  app.get(
    '/api/v1/me/notification-mutes',
    {
      onRequest: noStore,
      schema: {
        operationId: 'listMyNotificationMutes',
        tags: ['Communications'],
        security: [{ bearerAuth: [] }],
        response: { 200: mutesSchema, ...errors },
      },
    },
    async (request) =>
      service.mutes(bearerCredential(request.headers.authorization)),
  );
  for (const [method, operationId, muted] of [
    ['put', 'muteMyNotifications', true],
    ['delete', 'unmuteMyNotifications', false],
  ] as const) {
    app[method](
      '/api/v1/me/notification-mutes/:kind/:subjectId',
      {
        onRequest: noStore,
        schema: {
          operationId,
          tags: ['Communications'],
          security: [{ bearerAuth: [] }],
          params: muteParams,
          response: { 200: muteOutcomeSchema, ...errors },
        },
      },
      async (request) =>
        service.setMute(
          bearerCredential(request.headers.authorization),
          request.params.kind,
          request.params.subjectId,
          muted,
        ),
    );
  }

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
          request.params.notificationId,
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
        request.body,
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
        request.body,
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
  app.register((publicRoutes, _options, done) => {
    const scope = publicRoutes.withTypeProvider<SchemaTypes>();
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
      async (request) => service.unsubscribe(request.params.token),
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
        service.unsubscribeNotificationEmail(request.params.token),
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
        await service.stopEventInvitationEmail(request.params.token);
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
        request.params.organizationId,
        request.query,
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
      const params = request.params;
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
      const body = request.body;
      const result = await service.createCampaign(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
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
      const params = request.params;
      return service.appendCampaignMessage(
        bearerCredential(request.headers.authorization),
        params.organizationId,
        params.campaignId,
        request.body,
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
      const params = request.params;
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
      const params = request.params;
      return service.scheduleCampaign(
        bearerCredential(request.headers.authorization),
        params.organizationId,
        params.campaignId,
        request.body,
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
      const params = request.params;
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
      const params = request.params;
      return service.prepareDelivery(
        bearerCredential(request.headers.authorization),
        params.organizationId,
        params.campaignId,
        request.body,
      );
    },
  );
}
