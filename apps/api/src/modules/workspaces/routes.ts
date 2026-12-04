import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import { errorSchema, uuidSchema } from '../../foundation/http.js';
import { createWorkspaceService } from './service.js';

export function registerWorkspaceRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createWorkspaceService(database);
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
          200: { type: 'object', additionalProperties: true },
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
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items'],
            properties: {
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: true,
                },
              },
            },
          },
          401: errorSchema,
        },
      },
    },
    async (request) =>
      service.highlights(bearerCredential(request.headers.authorization)),
  );
}
