import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  errorSchema,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { createLearningService } from './service.js';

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

const idempotency = {
  type: 'string',
  pattern: '^[A-Za-z0-9._:-]{8,128}$',
} as const;

export function registerLearningRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createLearningService(database);

  app.get(
    '/api/v1/classes/:classId/assignments',
    {
      schema: {
        operationId: 'listClassAssignments',
        tags: ['Learning'],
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
      return service.assignments(
        bearerCredential(request.headers.authorization),
        params.classId,
        request.query as { limit?: number; cursor?: string },
      );
    },
  );

  app.post(
    '/api/v1/assignments/:assignmentId/submissions',
    {
      schema: {
        operationId: 'createAssignmentSubmission',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['assignmentId'],
          properties: { assignmentId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['response', 'idempotencyKey'],
          properties: {
            response: { type: 'object', additionalProperties: true },
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: { type: 'object', additionalProperties: true },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const params = request.params as { assignmentId: string };
      const body = request.body as {
        response: Record<string, unknown>;
        idempotencyKey: string;
      };
      const result = await service.submit(
        bearerCredential(request.headers.authorization),
        params.assignmentId,
        body,
      );
      return reply.status(201).send(result);
    },
  );

  app.get(
    '/api/v1/classes/:classId/submissions',
    {
      schema: {
        operationId: 'listClassSubmissions',
        tags: ['Learning'],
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
      return service.submissions(
        bearerCredential(request.headers.authorization),
        params.classId,
        request.query as { limit?: number; cursor?: string },
      );
    },
  );

  app.post(
    '/api/v1/submissions/:submissionId/grades',
    {
      schema: {
        operationId: 'recordSubmissionGrade',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['submissionId'],
          properties: { submissionId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['points', 'feedback', 'expectedHead', 'idempotencyKey'],
          properties: {
            points: {
              type: 'string',
              pattern: '^(?:0|[1-9]\\d{0,11})(?:\\.\\d{1,6})?$',
            },
            feedback: { type: 'string', maxLength: 4000 },
            reason: { type: 'string', minLength: 1, maxLength: 1000 },
            expectedHead: { type: 'integer', minimum: 0 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: { type: 'object', additionalProperties: true },
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { submissionId: string };
      return service.grade(
        bearerCredential(request.headers.authorization),
        params.submissionId,
        request.body as {
          points: string;
          feedback: string;
          reason?: string;
          expectedHead: number;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/grade-revisions/:revisionId/release',
    {
      schema: {
        operationId: 'releaseGradeRevision',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['revisionId'],
          properties: { revisionId: uuidSchema },
        },
        response: {
          200: { type: 'object', additionalProperties: true },
          401: errorSchema,
          403: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { revisionId: string };
      return service.release(
        bearerCredential(request.headers.authorization),
        params.revisionId,
      );
    },
  );

  app.get(
    '/api/v1/classes/:classId/gradebook',
    {
      schema: {
        operationId: 'listClassGradebook',
        tags: ['Learning'],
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
      return service.gradebook(
        bearerCredential(request.headers.authorization),
        params.classId,
        request.query as { limit?: number; cursor?: string },
      );
    },
  );

  app.post(
    '/api/v1/assessment-administrations/:administrationId/attempts',
    {
      schema: {
        operationId: 'startFixedAssessment',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['administrationId'],
          properties: { administrationId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['enrollmentId', 'idempotencyKey'],
          properties: {
            enrollmentId: uuidSchema,
            grantId: uuidSchema,
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: {
            type: 'object',
            additionalProperties: false,
            required: ['attemptId'],
            properties: { attemptId: uuidSchema },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { administrationId } = request.params as {
        administrationId: string;
      };
      const result = await service.startAssessment(
        bearerCredential(request.headers.authorization),
        administrationId,
        request.body as {
          enrollmentId: string;
          grantId?: string;
          idempotencyKey: string;
        },
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/assessment-attempts/:attemptId/items/:itemId/responses',
    {
      schema: {
        operationId: 'saveAssessmentResponse',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['attemptId', 'itemId'],
          properties: { attemptId: uuidSchema, itemId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['expectedRevision', 'response', 'idempotencyKey'],
          properties: {
            expectedRevision: { type: 'integer', minimum: 0 },
            response: { type: 'object', additionalProperties: true },
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: {
            type: 'object',
            additionalProperties: false,
            required: ['responseId', 'attemptId', 'itemId'],
            properties: {
              responseId: uuidSchema,
              attemptId: uuidSchema,
              itemId: uuidSchema,
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { attemptId, itemId } = request.params as {
        attemptId: string;
        itemId: string;
      };
      const result = await service.saveAssessment(
        bearerCredential(request.headers.authorization),
        attemptId,
        itemId,
        request.body as {
          expectedRevision: number;
          response: Record<string, unknown>;
          idempotencyKey: string;
        },
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/assessment-attempts/:attemptId/submit',
    {
      schema: {
        operationId: 'submitFixedAssessment',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['attemptId'],
          properties: { attemptId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['attemptId', 'state'],
            properties: {
              attemptId: uuidSchema,
              state: { type: 'string', enum: ['submitted'] },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const { attemptId } = request.params as { attemptId: string };
      return service.submitAssessment(
        bearerCredential(request.headers.authorization),
        attemptId,
      );
    },
  );
}
