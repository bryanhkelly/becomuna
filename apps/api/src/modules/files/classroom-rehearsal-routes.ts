import type { FastifyInstance } from 'fastify';
import { errorSchema, uuidSchema } from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { createFileUploadService } from './service.js';

const security = [{ bearerAuth: [] }] as const;
const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
} as const;

/** Register with the canonical files module when the coordinated migration is promoted. */
export function registerClassroomRehearsalRoutes(
  app: FastifyInstance,
  service: ReturnType<typeof createFileUploadService>,
): void {
  app.get<{ Params: { occurrenceId: string } }>(
    '/api/v1/class-sessions/:occurrenceId/rehearsal/media',
    {
      schema: {
        operationId: 'listClassroomRehearsalMedia',
        tags: ['Files'],
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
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
                  additionalProperties: false,
                  required: ['assetId', 'activityId', 'title', 'contentType'],
                  properties: {
                    assetId: uuidSchema,
                    activityId: uuidSchema,
                    title: { type: 'string' },
                    contentType: { type: 'string' },
                  },
                },
              },
            },
          },
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.listClassroomRehearsalMedia(
        bearerCredential(request.headers.authorization),
        request.params.occurrenceId,
      );
    },
  );

  app.post<{ Params: { occurrenceId: string; assetId: string } }>(
    '/api/v1/class-sessions/:occurrenceId/rehearsal/media/:assetId/download',
    {
      schema: {
        operationId: 'createClassroomRehearsalMediaDownload',
        tags: ['Files'],
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId', 'assetId'],
          properties: { occurrenceId: uuidSchema, assetId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['assetId', 'url', 'expiresInSeconds'],
            properties: {
              assetId: uuidSchema,
              url: { type: 'string' },
              expiresInSeconds: { type: 'integer', const: 60 },
            },
          },
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.downloadClassroomRehearsalMedia(
        bearerCredential(request.headers.authorization),
        request.params.occurrenceId,
        request.params.assetId,
      );
    },
  );
}
