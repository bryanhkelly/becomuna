import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  errorSchema,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { calendarFeedTokenPattern } from './calendar-feed.js';
import {
  calendarBusyProjection,
  calendarEventLinkProjection,
  calendarEventSeriesProjection,
  calendarFeedProjection,
  calendarGuestsProjection,
  calendarRelationKind,
  calendarRelationsProjection,
  calendarSeriesCancellationProjection,
  calendarSeriesChangeProjection,
  createdCalendarSeriesProjection,
  createdCalendarFeedProjection,
  guestInvitationProjection,
  highlightProjection,
  invitedCalendarGuestProjection,
  personalCalendarEventProjection,
  personalCalendarProjection,
  personalEventProjection,
  personalParticipationProjection,
  workspaceCalendarProjection,
  workspaceProjection,
} from './contracts.js';
import { createWorkspaceService, type AppointmentRelation } from './service.js';

const guestTokenParams = {
  type: 'object',
  additionalProperties: false,
  required: ['token'],
  properties: { token: uuidSchema },
} as const;

const guestReadErrors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
} as const;

const appointmentOperation = {
  ...uuidSchema,
  deprecated: true,
  description:
    'Places the appointment on the person’s calendar in one operation. Leave it out: an appointment belongs to the person.',
} as const;

const appointmentRelation = {
  type: 'object',
  nullable: true,
  additionalProperties: false,
  required: ['kind', 'id'],
  description:
    'The organization, program or class the appointment is about, from the list of relations. Optional.',
  properties: { kind: calendarRelationKind, id: uuidSchema },
} as const;

export function registerWorkspaceRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createWorkspaceService(database);
  app.get(
    '/api/v1/me/participation',
    {
      schema: {
        operationId: 'listMyParticipation',
        tags: ['Workspaces'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: {
          200: personalParticipationProjection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
        },
      },
    },
    async (request) =>
      service.personalParticipation(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );
  app.get(
    '/api/v1/me/events',
    {
      schema: {
        operationId: 'listMyEvents',
        tags: ['Workspaces'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: {
          200: personalEventProjection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      return service.personalEvents(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      );
    },
  );
  app.get(
    '/api/v1/me/calendar/events/:eventId',
    {
      schema: {
        operationId: 'getMyCalendarEvent',
        tags: ['Workspaces'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['eventId'],
          properties: { eventId: uuidSchema },
        },
        response: {
          200: personalCalendarEventProjection,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      return service.personalCalendarEvent(
        bearerCredential(request.headers.authorization),
        (request.params as { eventId: string }).eventId,
      );
    },
  );
  app.put(
    '/api/v1/me/calendar/events/:eventId',
    {
      schema: {
        operationId: 'createMyCalendarEvent',
        tags: ['Workspaces'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['eventId'],
          properties: { eventId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'title',
            'startsAt',
            'endsAt',
            'timezone',
            'inviteePersonIds',
          ],
          properties: {
            operationId: appointmentOperation,
            relatedTo: appointmentRelation,
            title: { type: 'string', minLength: 1, maxLength: 200 },
            startsAt: { type: 'string', format: 'date-time' },
            endsAt: { type: 'string', format: 'date-time' },
            timezone: { type: 'string', minLength: 1, maxLength: 100 },
            inviteePersonIds: {
              type: 'array',
              items: uuidSchema,
              maxItems: 25,
              uniqueItems: true,
            },
          },
        },
        response: {
          200: personalCalendarEventProjection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.createPersonalCalendarEvent(
        bearerCredential(request.headers.authorization),
        (request.params as { eventId: string }).eventId,
        request.body as {
          operationId?: string;
          relatedTo?: AppointmentRelation | null;
          title: string;
          startsAt: string;
          endsAt: string;
          timezone: string;
          inviteePersonIds: string[];
        },
      ),
  );
  app.get(
    '/api/v1/me/calendar/relations',
    {
      schema: {
        operationId: 'listMyCalendarRelations',
        tags: ['Workspaces'],
        summary: 'What the person may relate an appointment to',
        description:
          'The organizations, programs and classes the person takes part in, optionally filtered by name. A relation is a label for the participants of the appointment and gives nobody else access to it.',
        security: [{ bearerAuth: [] }],
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { query: { type: 'string', maxLength: 100 } },
        },
        response: {
          200: calendarRelationsProjection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      return service.personalCalendarRelations(
        bearerCredential(request.headers.authorization),
        request.query as { query?: string },
      );
    },
  );
  const personalEventParams = {
    type: 'object',
    additionalProperties: false,
    required: ['eventId'],
    properties: { eventId: uuidSchema },
  } as const;
  const personalEventCommandResponses = {
    200: personalCalendarEventProjection,
    400: errorSchema,
    401: errorSchema,
    403: errorSchema,
    404: errorSchema,
    409: errorSchema,
    422: errorSchema,
  } as const;
  app.get(
    '/api/v1/me/calendar/invitees',
    {
      schema: {
        operationId: 'searchMyCalendarInvitees',
        tags: ['Workspaces'],
        security: [{ bearerAuth: [] }],
        description:
          'People the actor may invite to a personal appointment, by name: people they share an operation with or whose directory they read, or the people in one operation when it is given. Returns display names only, never the actor, and nothing for queries shorter than two characters.',
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['query'],
          properties: {
            operationId: uuidSchema,
            query: { type: 'string', minLength: 2, maxLength: 100 },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items'],
            properties: {
              items: {
                type: 'array',
                maxItems: 25,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['personId', 'displayName'],
                  properties: {
                    personId: uuidSchema,
                    displayName: { type: 'string' },
                  },
                },
              },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) =>
      service.searchPersonalCalendarInvitees(
        bearerCredential(request.headers.authorization),
        request.query as { operationId?: string; query: string },
      ),
  );
  app.post(
    '/api/v1/me/calendar/events/:eventId/change',
    {
      schema: {
        operationId: 'changeMyCalendarEvent',
        tags: ['Workspaces'],
        security: [{ bearerAuth: [] }],
        params: personalEventParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'expectedStartsAt',
            'expectedEndsAt',
            'title',
            'startsAt',
            'endsAt',
          ],
          properties: {
            expectedStartsAt: { type: 'string', format: 'date-time' },
            expectedEndsAt: { type: 'string', format: 'date-time' },
            title: { type: 'string', minLength: 1, maxLength: 200 },
            startsAt: { type: 'string', format: 'date-time' },
            endsAt: { type: 'string', format: 'date-time' },
          },
        },
        response: personalEventCommandResponses,
      },
    },
    async (request) =>
      service.changePersonalCalendarEvent(
        bearerCredential(request.headers.authorization),
        (request.params as { eventId: string }).eventId,
        request.body as {
          expectedStartsAt: string;
          expectedEndsAt: string;
          title: string;
          startsAt: string;
          endsAt: string;
        },
      ),
  );
  app.post(
    '/api/v1/me/calendar/events/:eventId/invitees',
    {
      schema: {
        operationId: 'inviteMyCalendarEventPerson',
        tags: ['Workspaces'],
        summary: 'Add one invitee to a personal appointment',
        security: [{ bearerAuth: [] }],
        params: personalEventParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['personId'],
          properties: { personId: uuidSchema },
        },
        response: personalEventCommandResponses,
      },
    },
    async (request) =>
      service.invitePersonalCalendarEventPerson(
        bearerCredential(request.headers.authorization),
        (request.params as { eventId: string }).eventId,
        (request.body as { personId: string }).personId,
      ),
  );
  app.post(
    '/api/v1/me/calendar/events/:eventId/invitees/:personId/removal',
    {
      schema: {
        operationId: 'removeMyCalendarEventInvitee',
        tags: ['Workspaces'],
        summary: 'Remove one invitee from a personal appointment',
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['eventId', 'personId'],
          properties: { eventId: uuidSchema, personId: uuidSchema },
        },
        response: personalEventCommandResponses,
      },
    },
    async (request) =>
      service.removePersonalCalendarEventInvitee(
        bearerCredential(request.headers.authorization),
        (request.params as { eventId: string; personId: string }).eventId,
        (request.params as { eventId: string; personId: string }).personId,
      ),
  );
  app.get(
    '/api/v1/calendar-events/:eventId/guests',
    {
      schema: {
        operationId: 'listCalendarEventGuests',
        tags: ['Workspaces'],
        summary: 'List the outside guests of an event you organize',
        description:
          'Guests invited by email address to a personal appointment or an organization event. Organizers only.',
        security: [{ bearerAuth: [] }],
        params: personalEventParams,
        response: { 200: calendarGuestsProjection, ...guestReadErrors },
      },
    },
    async (request) =>
      service.calendarGuests(
        bearerCredential(request.headers.authorization),
        (request.params as { eventId: string }).eventId,
      ),
  );
  app.post(
    '/api/v1/calendar-events/:eventId/guests',
    {
      schema: {
        operationId: 'inviteCalendarEventGuest',
        tags: ['Workspaces'],
        summary: 'Invite an email address to an event you organize',
        description:
          'An address that belongs to someone you could invite by name invites that person. Any other address becomes a guest of this event only and is not added to People. Repeating it changes nothing.',
        security: [{ bearerAuth: [] }],
        params: personalEventParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['email'],
          properties: {
            email: { type: 'string', minLength: 3, maxLength: 254 },
          },
        },
        response: {
          200: invitedCalendarGuestProjection,
          ...guestReadErrors,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.inviteCalendarGuest(
        bearerCredential(request.headers.authorization),
        (request.params as { eventId: string }).eventId,
        (request.body as { email: string }).email,
      ),
  );
  app.delete(
    '/api/v1/calendar-events/:eventId/guests/:guestId',
    {
      schema: {
        operationId: 'removeCalendarEventGuest',
        tags: ['Workspaces'],
        summary: 'Withdraw an outside guest’s invitation',
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['eventId', 'guestId'],
          properties: { eventId: uuidSchema, guestId: uuidSchema },
        },
        response: { 200: calendarGuestsProjection, ...guestReadErrors },
      },
    },
    async (request) => {
      const params = request.params as { eventId: string; guestId: string };
      return service.removeCalendarGuest(
        bearerCredential(request.headers.authorization),
        params.eventId,
        params.guestId,
      );
    },
  );
  app.get(
    '/api/v1/public/event-invitations/:token',
    {
      schema: {
        operationId: 'getPublicEventInvitation',
        tags: ['Workspaces'],
        summary: 'Read an emailed event invitation',
        security: [],
        params: guestTokenParams,
        response: {
          200: guestInvitationProjection,
          400: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      return service.guestInvitation(
        (request.params as { token: string }).token,
      );
    },
  );
  app.put(
    '/api/v1/public/event-invitations/:token/response',
    {
      schema: {
        operationId: 'answerPublicEventInvitation',
        tags: ['Workspaces'],
        summary: 'Accept or decline an emailed event invitation',
        security: [],
        params: guestTokenParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['response'],
          properties: {
            response: {
              type: 'string',
              enum: ['accepted', 'declined', 'tentative'],
            },
          },
        },
        response: {
          200: guestInvitationProjection,
          400: errorSchema,
          404: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      return service.answerGuestInvitation(
        (request.params as { token: string }).token,
        (request.body as { response: 'accepted' | 'declined' | 'tentative' })
          .response,
      );
    },
  );
  app.post(
    '/api/v1/me/calendar/events/:eventId/cancellation',
    {
      schema: {
        operationId: 'cancelMyCalendarEvent',
        tags: ['Workspaces'],
        security: [{ bearerAuth: [] }],
        params: personalEventParams,
        response: personalEventCommandResponses,
      },
    },
    async (request) =>
      service.cancelPersonalCalendarEvent(
        bearerCredential(request.headers.authorization),
        (request.params as { eventId: string }).eventId,
      ),
  );
  app.put(
    '/api/v1/me/calendar/events/:eventId/response',
    {
      schema: {
        operationId: 'respondMyCalendarInvitation',
        tags: ['Workspaces'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['eventId'],
          properties: { eventId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['response'],
          properties: {
            response: {
              type: 'string',
              enum: ['accepted', 'declined', 'tentative'],
            },
          },
        },
        response: {
          200: personalCalendarEventProjection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.respondPersonalCalendarInvitation(
        bearerCredential(request.headers.authorization),
        (request.params as { eventId: string }).eventId,
        (request.body as { response: 'accepted' | 'declined' | 'tentative' })
          .response,
      ),
  );
  app.get(
    '/api/v1/me/calendar',
    {
      schema: {
        operationId: 'listMyCalendar',
        tags: ['Workspaces'],
        security: [{ bearerAuth: [] }],
        querystring: {
          ...pageQuerySchema,
          required: ['startsAt', 'endsAt'],
          properties: {
            ...pageQuerySchema.properties,
            startsAt: { type: 'string', format: 'date-time' },
            endsAt: { type: 'string', format: 'date-time' },
          },
        },
        response: {
          200: personalCalendarProjection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      return service.personalCalendar(
        bearerCredential(request.headers.authorization),
        request.query as {
          startsAt: string;
          endsAt: string;
          limit?: number;
          cursor?: string;
        },
      );
    },
  );
  const feedErrors = {
    400: errorSchema,
    401: errorSchema,
    403: errorSchema,
  };
  app.get(
    '/api/v1/me/calendar/feed',
    {
      schema: {
        operationId: 'getMyCalendarFeed',
        tags: ['Workspaces'],
        summary: 'Whether the person has an active calendar subscription feed',
        security: [{ bearerAuth: [] }],
        response: { 200: calendarFeedProjection, ...feedErrors },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      return service.myCalendarFeed(
        bearerCredential(request.headers.authorization),
      );
    },
  );
  app.post(
    '/api/v1/me/calendar/feed',
    {
      schema: {
        operationId: 'createMyCalendarFeed',
        tags: ['Workspaces'],
        summary:
          'Create a calendar subscription feed, replacing any earlier one',
        description:
          'Returns the secret feed path once. Any earlier feed stops working.',
        security: [{ bearerAuth: [] }],
        response: { 200: createdCalendarFeedProjection, ...feedErrors },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      return service.replaceMyCalendarFeed(
        bearerCredential(request.headers.authorization),
      );
    },
  );
  app.delete(
    '/api/v1/me/calendar/feed',
    {
      schema: {
        operationId: 'revokeMyCalendarFeed',
        tags: ['Workspaces'],
        summary: 'Turn off the calendar subscription feed',
        security: [{ bearerAuth: [] }],
        response: { 200: calendarFeedProjection, ...feedErrors },
      },
    },
    async (request) =>
      service.revokeMyCalendarFeed(
        bearerCredential(request.headers.authorization),
      ),
  );
  app.get(
    '/api/v1/public/calendar-feeds/:token',
    {
      schema: {
        operationId: 'readCalendarFeed',
        tags: ['Workspaces'],
        summary: 'Calendar subscription feed (iCalendar)',
        description:
          "The person's calendar from 30 days back to 180 days ahead: titles, times, state and organization names only. Unknown, replaced and revoked feeds are not found.",
        security: [],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['token'],
          properties: {
            token: { type: 'string', pattern: calendarFeedTokenPattern },
          },
        },
        response: {
          200: {
            description: 'iCalendar document',
            content: { 'text/calendar': { schema: { type: 'string' } } },
          },
          400: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const body = await service.calendarFeed(
        (request.params as { token: string }).token,
      );
      reply
        .header('cache-control', 'private, max-age=300')
        .header('referrer-policy', 'no-referrer')
        .type('text/calendar; charset=utf-8');
      return body;
    },
  );
  app.get(
    '/api/v1/workspaces/me',
    {
      schema: {
        operationId: 'getMyWorkspace',
        tags: ['Workspaces'],
        security: [{ bearerAuth: [] }],
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { operationId: { ...uuidSchema, nullable: true } },
        },
        response: {
          200: workspaceProjection,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const query = request.query as { operationId?: string };
      return service.workspace(
        bearerCredential(request.headers.authorization),
        query.operationId,
      );
    },
  );

  app.get(
    '/api/v1/dashboard-highlights',
    {
      schema: {
        operationId: 'listDashboardHighlights',
        tags: ['Workspaces'],
        security: [{ bearerAuth: [] }],
        response: {
          200: highlightProjection,
          401: errorSchema,
        },
      },
    },
    async (request) =>
      service.highlights(bearerCredential(request.headers.authorization)),
  );
  app.put(
    '/api/v1/me/calendar/series/:seriesId',
    {
      schema: {
        operationId: 'createMyCalendarSeries',
        tags: ['Workspaces'],
        summary: 'Create a repeating personal appointment as dated occurrences',
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['seriesId'],
          properties: { seriesId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'title',
            'startsAt',
            'endsAt',
            'timezone',
            'inviteePersonIds',
            'frequency',
            'interval',
            'count',
          ],
          properties: {
            operationId: appointmentOperation,
            relatedTo: appointmentRelation,
            title: { type: 'string', minLength: 1, maxLength: 200 },
            startsAt: { type: 'string', format: 'date-time' },
            endsAt: { type: 'string', format: 'date-time' },
            timezone: { type: 'string', minLength: 1, maxLength: 100 },
            inviteePersonIds: {
              type: 'array',
              items: uuidSchema,
              maxItems: 25,
              uniqueItems: true,
            },
            frequency: { type: 'string', enum: ['daily', 'weekly', 'monthly'] },
            interval: { type: 'integer', minimum: 1, maximum: 12 },
            count: { type: 'integer', minimum: 2, maximum: 52 },
          },
        },
        response: {
          200: createdCalendarSeriesProjection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.createPersonalCalendarSeries(
        bearerCredential(request.headers.authorization),
        (request.params as { seriesId: string }).seriesId,
        request.body as {
          operationId?: string;
          relatedTo?: AppointmentRelation | null;
          title: string;
          startsAt: string;
          endsAt: string;
          timezone: string;
          inviteePersonIds: string[];
          frequency: 'daily' | 'weekly' | 'monthly';
          interval: number;
          count: number;
        },
      ),
  );
  app.get(
    '/api/v1/me/calendar/events/:eventId/series',
    {
      schema: {
        operationId: 'getMyCalendarEventSeries',
        tags: ['Workspaces'],
        summary: 'The repeating series an appointment belongs to',
        security: [{ bearerAuth: [] }],
        params: personalEventParams,
        response: {
          200: calendarEventSeriesProjection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      return service.personalCalendarEventSeries(
        bearerCredential(request.headers.authorization),
        (request.params as { eventId: string }).eventId,
      );
    },
  );
  app.post(
    '/api/v1/me/calendar/events/:eventId/series-change',
    {
      schema: {
        operationId: 'changeMyCalendarSeriesFrom',
        tags: ['Workspaces'],
        summary:
          'Change the title, time and length of this appointment and every later one in its series',
        security: [{ bearerAuth: [] }],
        params: personalEventParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'startsAt', 'endsAt'],
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 200 },
            startsAt: { type: 'string', format: 'date-time' },
            endsAt: { type: 'string', format: 'date-time' },
          },
        },
        response: {
          200: calendarSeriesChangeProjection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.changePersonalCalendarSeriesFrom(
        bearerCredential(request.headers.authorization),
        (request.params as { eventId: string }).eventId,
        request.body as { title: string; startsAt: string; endsAt: string },
      ),
  );
  app.post(
    '/api/v1/me/calendar/events/:eventId/series-cancellation',
    {
      schema: {
        operationId: 'cancelMyCalendarSeriesFrom',
        tags: ['Workspaces'],
        summary: 'Cancel this appointment and every later one in its series',
        security: [{ bearerAuth: [] }],
        params: personalEventParams,
        response: {
          200: calendarSeriesCancellationProjection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
        },
      },
    },
    async (request) =>
      service.cancelPersonalCalendarSeriesFrom(
        bearerCredential(request.headers.authorization),
        (request.params as { eventId: string }).eventId,
      ),
  );
  app.get(
    '/api/v1/me/calendar/busy',
    {
      schema: {
        operationId: 'listMyCalendarBusy',
        tags: ['Workspaces'],
        summary:
          'Which of these people already have something scheduled at a time',
        security: [{ bearerAuth: [] }],
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['personIds', 'startsAt', 'endsAt'],
          properties: {
            operationId: uuidSchema,
            personIds: {
              type: 'string',
              description: 'Up to 25 person ids, separated by commas',
              pattern: '^[0-9a-fA-F-]{36}(,[0-9a-fA-F-]{36}){0,24}$',
            },
            startsAt: { type: 'string', format: 'date-time' },
            endsAt: { type: 'string', format: 'date-time' },
          },
        },
        response: {
          200: calendarBusyProjection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      return service.personalCalendarBusy(
        bearerCredential(request.headers.authorization),
        request.query as {
          operationId: string;
          personIds: string;
          startsAt: string;
          endsAt: string;
        },
      );
    },
  );
  app.get(
    '/api/v1/me/calendar/events/:eventId/meeting-link',
    {
      schema: {
        operationId: 'getMyCalendarMeetingLink',
        tags: ['Workspaces'],
        summary: 'The meeting link of an appointment or event',
        security: [{ bearerAuth: [] }],
        params: personalEventParams,
        response: {
          200: calendarEventLinkProjection,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      return service.calendarEventLink(
        bearerCredential(request.headers.authorization),
        (request.params as { eventId: string }).eventId,
      );
    },
  );
  app.put(
    '/api/v1/me/calendar/events/:eventId/meeting-link',
    {
      schema: {
        operationId: 'setMyCalendarMeetingLink',
        tags: ['Workspaces'],
        summary: 'Set or remove the meeting link of an event you organize',
        security: [{ bearerAuth: [] }],
        params: personalEventParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['url'],
          properties: {
            url: {
              type: 'string',
              nullable: true,
              maxLength: 500,
              pattern: '^https://\\S+$',
            },
          },
        },
        response: {
          200: calendarEventLinkProjection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.setCalendarEventLink(
        bearerCredential(request.headers.authorization),
        (request.params as { eventId: string }).eventId,
        request.body as { url: string | null },
      ),
  );
  app.get(
    '/api/v1/workspaces/calendar',
    {
      schema: {
        operationId: 'listWorkspaceCalendar',
        tags: ['Workspaces'],
        summary: 'The actor’s schedule in one operation for a date range',
        security: [{ bearerAuth: [] }],
        querystring: {
          ...pageQuerySchema,
          required: ['operationId', 'startsAt', 'endsAt'],
          properties: {
            ...pageQuerySchema.properties,
            operationId: uuidSchema,
            startsAt: { type: 'string', format: 'date-time' },
            endsAt: { type: 'string', format: 'date-time' },
          },
        },
        response: {
          200: workspaceCalendarProjection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      return service.workspaceCalendar(
        bearerCredential(request.headers.authorization),
        request.query as {
          operationId: string;
          startsAt: string;
          endsAt: string;
          limit?: number;
          cursor?: string;
        },
      );
    },
  );
}
