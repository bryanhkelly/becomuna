import type { FastifyInstance } from 'fastify';
import { bearerCredential } from '../../foundation/identity.js';
import {
  errorSchema,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { createInstructionService } from './service.js';
import type { Database } from '../../foundation/database.js';

const collection = {
  type: 'object',
  additionalProperties: false,
  required: ['items', 'nextCursor'],
  properties: {
    items: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
    },
    nextCursor: { type: 'string', nullable: true },
  },
} as const;

export function registerInstructionRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createInstructionService(database);
  app.get(
    '/api/v1/teaching-classes',
    {
      schema: {
        operationId: 'listTeachingClasses',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: {
          200: collection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
        },
      },
    },
    async (request) =>
      service.teaching(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );
  app.get(
    '/api/v1/learning-classes',
    {
      schema: {
        operationId: 'listLearningClasses',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: { 200: collection, 400: errorSchema, 401: errorSchema },
      },
    },
    async (request) =>
      service.learning(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );
  app.get(
    '/api/v1/classes/:classId/roster',
    {
      schema: {
        operationId: 'getClassRoster',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: collection,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { classId: string };
      return service.roster(
        bearerCredential(request.headers.authorization),
        params.classId,
        request.query as { limit?: number; cursor?: string },
      );
    },
  );
  app.get(
    '/api/v1/classes/:classId/schedule',
    {
      schema: {
        operationId: 'getClassSchedule',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        response: {
          200: collection,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { classId: string };
      return service.schedule(
        bearerCredential(request.headers.authorization),
        params.classId,
      );
    },
  );
}
