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
