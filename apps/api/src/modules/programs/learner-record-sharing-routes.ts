import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  errorSchema,
  idempotencyKeySchema,
  uuidSchema,
} from '../../foundation/http.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { createLearnerRecordSharingService } from './learner-record-sharing-service.js';

const bearer = [{ bearerAuth: [] }] as const;
const instantSchema = { type: 'string', format: 'date-time' } as const;
const errors = {
  401: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;

export function registerLearnerRecordSharingRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createLearnerRecordSharingService(database);

  app.post(
    '/api/v1/class-enrollments/:classEnrollmentId/record-shares',
    {
      schema: {
        operationId: 'shareLearnerRecord',
        tags: ['Programs'],
        security: bearer,
        description:
          'The learner, or a guardian whose authority covers instruction, lets one of the class teachers read the learner record until validTo. Records an instruction consent scoped to the class.',
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classEnrollmentId'],
          properties: { classEnrollmentId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['granteeId', 'validTo', 'idempotencyKey'],
          properties: {
            granteeId: uuidSchema,
            validTo: instantSchema,
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: [
              'grantId',
              'consentId',
              'learnerId',
              'granteeId',
              'classId',
              'validFrom',
              'validTo',
            ],
            properties: {
              grantId: uuidSchema,
              consentId: uuidSchema,
              learnerId: uuidSchema,
              granteeId: uuidSchema,
              classId: uuidSchema,
              validFrom: instantSchema,
              validTo: instantSchema,
            },
          },
          ...errors,
        },
      },
    },
    async (request) =>
      service.share(
        bearerCredential(request.headers.authorization),
        request.params.classEnrollmentId,
        request.body,
      ),
  );

  app.post(
    '/api/v1/learner-record-shares/:grantId/revocation',
    {
      schema: {
        operationId: 'revokeLearnerRecordShare',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['grantId'],
          properties: { grantId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['grantId', 'revokedAt'],
            properties: { grantId: uuidSchema, revokedAt: instantSchema },
          },
          ...errors,
        },
      },
    },
    async (request) =>
      service.revoke(
        bearerCredential(request.headers.authorization),
        request.params.grantId,
      ),
  );

  app.get(
    '/api/v1/learners/:learnerId/record-shares',
    {
      schema: {
        operationId: 'listLearnerRecordShares',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['learnerId'],
          properties: { learnerId: uuidSchema },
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
                  required: [
                    'grantId',
                    'classId',
                    'classTitle',
                    'granteeId',
                    'granteeName',
                    'validFrom',
                    'validTo',
                    'revokedAt',
                    'state',
                  ],
                  properties: {
                    grantId: uuidSchema,
                    classId: uuidSchema,
                    classTitle: { type: 'string' },
                    granteeId: uuidSchema,
                    granteeName: { type: 'string' },
                    validFrom: instantSchema,
                    validTo: instantSchema,
                    revokedAt: { ...instantSchema, nullable: true },
                    state: {
                      type: 'string',
                      enum: ['active', 'expired', 'revoked'],
                    },
                  },
                },
              },
            },
          },
          ...errors,
        },
      },
    },
    async (request) =>
      service.list(
        bearerCredential(request.headers.authorization),
        request.params.learnerId,
      ),
  );

  app.get(
    '/api/v1/learners/:learnerId/record-share-options',
    {
      schema: {
        operationId: 'listLearnerRecordShareOptions',
        tags: ['Programs'],
        security: bearer,
        description:
          'The class teachers the learner record can be shared with now, for the learner or a guardian whose authority covers instruction. latestValidTo is the latest end a share with that teacher may have. Teachers it is already shared with are left out.',
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['learnerId'],
          properties: { learnerId: uuidSchema },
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
                  required: [
                    'classEnrollmentId',
                    'classId',
                    'classTitle',
                    'granteeId',
                    'granteeName',
                    'latestValidTo',
                  ],
                  properties: {
                    classEnrollmentId: uuidSchema,
                    classId: uuidSchema,
                    classTitle: { type: 'string' },
                    granteeId: uuidSchema,
                    granteeName: { type: 'string' },
                    latestValidTo: instantSchema,
                  },
                },
              },
            },
          },
          ...errors,
        },
      },
    },
    async (request) =>
      service.options(
        bearerCredential(request.headers.authorization),
        request.params.learnerId,
      ),
  );

  app.get(
    '/api/v1/classes/:classId/record-shares',
    {
      schema: {
        operationId: 'listMyClassRecordShares',
        tags: ['Programs'],
        security: bearer,
        description:
          'The learner records in this class that are shared with the caller now, and until when. Shares with other teachers are not included.',
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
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
                  required: ['grantId', 'learnerId', 'validFrom', 'validTo'],
                  properties: {
                    grantId: uuidSchema,
                    learnerId: uuidSchema,
                    validFrom: instantSchema,
                    validTo: instantSchema,
                  },
                },
              },
            },
          },
          ...errors,
          403: errorSchema,
        },
      },
    },
    async (request) =>
      service.mine(
        bearerCredential(request.headers.authorization),
        request.params.classId,
      ),
  );
}
