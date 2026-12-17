import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  errorSchema,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import {
  highlightProjection,
  personalCalendarEventProjection,
  personalCalendarProjection,
  personalEventProjection,
  personalParticipationProjection,
  workspaceProjection,
} from './contracts.js';
import { createWorkspaceService } from './service.js';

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
            'operationId',
            'title',
            'startsAt',
            'endsAt',
            'timezone',
            'inviteePersonIds',
          ],
          properties: {
            operationId: uuidSchema,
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
          operationId: string;
          title: string;
          startsAt: string;
          endsAt: string;
          timezone: string;
          inviteePersonIds: string[];
        },
      ),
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
          'People the actor may invite to a personal appointment in the operation, by name. Returns display names only, never the actor, and nothing for queries shorter than two characters.',
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'query'],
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
        request.query as { operationId: string; query: string },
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
}
