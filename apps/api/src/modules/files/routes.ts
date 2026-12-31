import type { FastifyInstance } from 'fastify';
import { readRequestSelection } from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  idempotencyKeySchema,
  uuidSchema,
  learnerIdSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import { registerClassroomRehearsalRoutes } from './classroom-rehearsal-routes.js';
import { registerIssuedRecordDocumentRoutes } from './issued-record-document.js';
import { createFileUploadService } from './service.js';
import type { BadgeSigning } from './open-badge.js';
import { createPrivateAwardArtifactService } from './private-award-artifact.js';
import type { FileScanner } from './quarantine.js';
import type { FileStorage } from './storage.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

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

const receipt = {
  type: 'object',
  additionalProperties: false,
  required: ['uploadId', 'operationId', 'state', 'expiresAt', 'assetId'],
  properties: {
    uploadId: uuidSchema,
    operationId: uuidSchema,
    state: {
      type: 'string',
      enum: ['pending', 'verified', 'cancelled', 'expired'],
    },
    expiresAt: { type: 'string', format: 'date-time' },
    assetId: { ...uuidSchema, nullable: true },
  },
} as const;

const upload = {
  type: 'object',
  nullable: true,
  additionalProperties: false,
  required: ['url', 'headers', 'expiresInSeconds'],
  properties: {
    url: { type: 'string' },
    headers: {
      type: 'object',
      additionalProperties: { type: 'string' },
    },
    expiresInSeconds: { type: 'integer', minimum: 1, maximum: 180 },
  },
} as const;

const fileProperties = {
  contentType: { type: 'string', maxLength: 127 },
  size: { type: 'integer', minimum: 1, maximum: 104857600 },
  sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
  idempotencyKey: idempotencyKeySchema,
  recipientId: uuidSchema,
  assignmentRevisionId: uuidSchema,
} as const;

const fileRequired = [
  'contentType',
  'size',
  'sha256',
  'idempotencyKey',
] as const;

const uploadReceipt = {
  ...receipt,
  required: [...receipt.required, 'upload'],
  properties: { ...receipt.properties, upload },
} as const;

const params = {
  type: 'object',
  additionalProperties: false,
  required: ['operationId', 'uploadId'],
  properties: { operationId: uuidSchema, uploadId: uuidSchema },
} as const;

export function registerFileUploadRoutes(
  server: FastifyInstance,
  database: Database,
  storage: FileStorage | undefined,
  scanner?: FileScanner,
  publicOrigin?: string,
  signing?: BadgeSigning,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createFileUploadService(database, storage, scanner);

  registerIssuedRecordDocumentRoutes(app, database);

  const awards = createPrivateAwardArtifactService(
    database,
    storage,
    scanner,
    publicOrigin,
    signing,
  );
  app.get(
    '/api/v1/issuers/:issuerId/credentials/:issuanceId/artifact',
    {
      schema: {
        operationId: 'downloadMyCredentialArtifact',
        tags: ['Files'],
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['issuerId', 'issuanceId'],
          properties: { issuerId: uuidSchema, issuanceId: uuidSchema },
        },
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            operationId: uuidSchema,
            learnerId: learnerIdSchema,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: [
              'issuanceId',
              'filename',
              'contentType',
              'sha256',
              'contentBase64',
            ],
            properties: {
              issuanceId: uuidSchema,
              filename: { type: 'string' },
              contentType: {
                type: 'string',
                enum: ['application/pdf', 'image/svg+xml'],
              },
              sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
              contentBase64: { type: 'string' },
            },
          },
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { issuerId, issuanceId } = request.params;
      return awards.download(
        bearerCredential(request.headers.authorization),
        issuerId,
        issuanceId,
        request.query.operationId,
        request.query.learnerId,
      );
    },
  );

  app.post(
    '/api/v1/files/uploads',
    {
      schema: {
        operationId: 'beginFileUpload',
        tags: ['Files'],
        security,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', ...fileRequired],
          properties: { operationId: uuidSchema, ...fileProperties },
        },
        response: {
          200: uploadReceipt,
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.begin(
        bearerCredential(request.headers.authorization),
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/files/uploads/batch',
    {
      schema: {
        operationId: 'beginFileUploads',
        tags: ['Files'],
        security,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'files'],
          properties: {
            operationId: uuidSchema,
            files: {
              type: 'array',
              minItems: 1,
              maxItems: 20,
              items: {
                type: 'object',
                additionalProperties: false,
                required: fileRequired,
                properties: fileProperties,
              },
            },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items'],
            properties: {
              items: { type: 'array', items: uploadReceipt },
            },
          },
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const items = await service.beginMany(
        bearerCredential(request.headers.authorization),
        request.body.operationId,
        request.body.files,
      );
      return { items };
    },
  );

  app.get(
    '/api/v1/operations/:operationId/files/uploads/:uploadId',
    {
      schema: {
        operationId: 'getFileUpload',
        tags: ['Files'],
        security,
        params,
        response: { 200: receipt, ...errors },
      },
    },
    async (request) =>
      service.status(
        bearerCredential(request.headers.authorization),
        request.params.operationId,
        request.params.uploadId,
      ),
  );

  app.post(
    '/api/v1/operations/:operationId/files/uploads/:uploadId/complete',
    {
      schema: {
        operationId: 'completeFileUpload',
        tags: ['Files'],
        security,
        params,
        response: { 200: receipt, ...errors },
      },
    },
    async (request) =>
      service.complete(
        bearerCredential(request.headers.authorization),
        request.params.operationId,
        request.params.uploadId,
      ),
  );
  app.post(
    '/api/v1/operations/:operationId/files/uploads/:uploadId/cancel',
    {
      schema: {
        operationId: 'cancelFileUpload',
        tags: ['Files'],
        security,
        params,
        response: { 200: receipt, ...errors },
      },
    },
    async (request) =>
      service.cancel(
        bearerCredential(request.headers.authorization),
        request.params.operationId,
        request.params.uploadId,
      ),
  );
  app.get(
    '/api/v1/operations/:operationId/files/documents/versions/:versionId',
    {
      schema: {
        operationId: 'getOwnUploadedDocument',
        tags: ['Files'],
        description:
          'The document a version belongs to and its latest revision, for the person who first uploaded it and may add a version. Not found for anyone else.',
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'versionId'],
          properties: { operationId: uuidSchema, versionId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['documentId', 'title', 'revision'],
            properties: {
              documentId: uuidSchema,
              title: { type: 'string' },
              revision: { type: 'integer', minimum: 1 },
            },
          },
          ...errors,
        },
      },
    },
    async (request) =>
      service.ownUploadedDocument(
        bearerCredential(request.headers.authorization),
        request.params.operationId,
        request.params.versionId,
      ),
  );

  app.post(
    '/api/v1/operations/:operationId/files/documents/versions',
    {
      schema: {
        operationId: 'createUploadedDocumentVersion',
        tags: ['Files'],
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId'],
          properties: { operationId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['uploadId', 'title', 'expectedRevision', 'idempotencyKey'],
          properties: {
            uploadId: uuidSchema,
            documentId: uuidSchema,
            title: { type: 'string', minLength: 1, maxLength: 200 },
            expectedRevision: {
              type: 'integer',
              minimum: 0,
              maximum: 2147483646,
            },
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['documentId', 'versionId', 'revision'],
            properties: {
              documentId: uuidSchema,
              versionId: uuidSchema,
              revision: { type: 'integer', minimum: 1 },
            },
          },
          ...errors,
        },
      },
    },
    async (request) =>
      service.createDocumentVersion(
        bearerCredential(request.headers.authorization),
        request.params.operationId,
        request.body,
      ),
  );
  app.post(
    '/api/v1/operations/:operationId/files/uploads/:uploadId/activate',
    {
      schema: {
        operationId: 'activateFileUpload',
        tags: ['Files'],
        security,
        params,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['assetId'],
            properties: { assetId: uuidSchema },
          },
          ...errors,
        },
      },
    },
    async (request) =>
      service.activate(
        bearerCredential(request.headers.authorization),
        request.params.operationId,
        request.params.uploadId,
      ),
  );

  app.post(
    '/api/v1/operations/:operationId/files/uploads/:uploadId/download',
    {
      schema: {
        operationId: 'createOwnedUploadDownload',
        tags: ['Files'],
        security,
        params,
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
      return service.download(
        bearerCredential(request.headers.authorization),
        request.params.operationId,
        request.params.uploadId,
      );
    },
  );
  app.post(
    '/api/v1/classes/:classId/submission-revisions/:revisionId/files/:assetId/download',
    {
      schema: {
        operationId: 'createTeacherSubmissionFileDownload',
        tags: ['Files'],
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId', 'revisionId', 'assetId'],
          properties: {
            classId: uuidSchema,
            revisionId: uuidSchema,
            assetId: uuidSchema,
          },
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
      const { classId, revisionId, assetId } = request.params;
      return service.downloadSubmissionFile(
        bearerCredential(request.headers.authorization),
        classId,
        revisionId,
        assetId,
      );
    },
  );
  const assignmentParams = {
    type: 'object',
    additionalProperties: false,
    required: ['classId', 'assignmentId'],
    properties: { classId: uuidSchema, assignmentId: uuidSchema },
  } as const;
  const assignmentAssetIds = {
    type: 'array',
    maxItems: 20,
    uniqueItems: true,
    items: uuidSchema,
  } as const;
  const assignmentFile = {
    type: 'object',
    additionalProperties: false,
    required: ['assetId', 'position'],
    properties: {
      assetId: uuidSchema,
      position: { type: 'integer', minimum: 1, maximum: 20 },
    },
  } as const;

  app.put(
    '/api/v1/classes/:classId/assignments/:assignmentId/files',
    {
      schema: {
        operationId: 'setAssignmentFiles',
        tags: ['Files'],
        security,
        params: assignmentParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['revisionId', 'expectedAssetIds', 'uploadIds'],
          properties: {
            revisionId: uuidSchema,
            expectedAssetIds: assignmentAssetIds,
            uploadIds: assignmentAssetIds,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items'],
            properties: {
              items: { type: 'array', items: assignmentFile },
            },
          },
          ...errors,
        },
      },
    },
    async (request) => {
      const { classId, assignmentId } = request.params;
      return service.setAssignmentFiles(
        bearerCredential(request.headers.authorization),
        classId,
        assignmentId,
        request.body,
      );
    },
  );

  app.get(
    '/api/v1/classes/:classId/assignments/:assignmentId/files',
    {
      schema: {
        operationId: 'listLearnerAssignmentFiles',
        tags: ['Files'],
        security,
        params: assignmentParams,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items'],
            properties: {
              items: {
                type: 'array',
                items: {
                  ...assignmentFile,
                  required: [...assignmentFile.required, 'contentType', 'size'],
                  properties: {
                    ...assignmentFile.properties,
                    contentType: { type: 'string' },
                    size: { type: 'integer' },
                  },
                },
              },
            },
          },
          ...errors,
        },
      },
    },
    async (request) => {
      const { classId, assignmentId } = request.params;
      return service.learnerAssignmentFiles(
        bearerCredential(request.headers.authorization),
        classId,
        assignmentId,
      );
    },
  );

  app.post(
    '/api/v1/classes/:classId/assignments/:assignmentId/files/:assetId/download',
    {
      schema: {
        operationId: 'createLearnerAssignmentFileDownload',
        tags: ['Files'],
        security,
        params: {
          ...assignmentParams,
          required: [...assignmentParams.required, 'assetId'],
          properties: { ...assignmentParams.properties, assetId: uuidSchema },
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
      const { classId, assignmentId, assetId } = request.params;
      return service.learnerAssignmentFiles(
        bearerCredential(request.headers.authorization),
        classId,
        assignmentId,
        assetId,
      );
    },
  );

  app.post(
    '/api/v1/curriculum/plan-imports/:importId/content/:assetKey/download',
    {
      schema: {
        operationId: 'createCurriculumPlanFileDownload',
        tags: ['Files'],
        summary: 'Open a loaded file of an imported curriculum plan',
        description:
          'A short-lived link to the file loaded for a planned content item, for anyone with organization catalog authority in an organization-wide workspace. An item that is not loaded, or whose rights have lapsed, is not found.',
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['importId', 'assetKey'],
          properties: {
            importId: uuidSchema,
            assetKey: {
              type: 'string',
              pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$',
            },
          },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId'],
          properties: { operationId: uuidSchema },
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
      const selection = readRequestSelection(request.headers);
      if (selection.operationId || selection.siteId) {
        throw new ApiError(
          403,
          'context_required',
          'Choose an organization-wide workspace for this action.',
        );
      }
      return service.downloadCurriculumPlanFile(
        bearerCredential(request.headers.authorization),
        {
          operationId: request.body.operationId,
          importId: request.params.importId.toLowerCase(),
          assetKey: request.params.assetKey,
        },
      );
    },
  );

  app.post(
    '/api/v1/curriculum/lessons/:lessonId/staff-files/:assetId/download',
    {
      schema: {
        operationId: 'createCourseStaffFileDownload',
        tags: ['Files'],
        summary: 'Open a staff file of a lesson',
        description:
          'A short-lived link to a file a lesson has for its staff, for the authors of its course and for current staff of a class that uses the published course. For anyone else, and when the rights, license or course are no longer current, it is not found.',
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['lessonId', 'assetId'],
          properties: { lessonId: uuidSchema, assetId: uuidSchema },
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
      return service.downloadCourseStaffFile(
        bearerCredential(request.headers.authorization),
        request.params.lessonId,
        request.params.assetId,
      );
    },
  );

  app.post(
    '/api/v1/classes/:classId/curriculum/activities/:activityId/files/:assetId/download',
    {
      schema: {
        operationId: 'createLearnerCurriculumFileDownload',
        tags: ['Files'],
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId', 'activityId', 'assetId'],
          properties: {
            classId: uuidSchema,
            activityId: uuidSchema,
            assetId: uuidSchema,
          },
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
      const { classId, activityId, assetId } = request.params;
      return service.downloadCurriculumFile(
        bearerCredential(request.headers.authorization),
        classId,
        activityId,
        assetId,
        readRequestSelection(request.headers),
      );
    },
  );

  app.post(
    '/api/v1/class-runs/:runId/media/:assetId/download',
    {
      schema: {
        operationId: 'createClassroomMediaDownload',
        tags: ['Files'],
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['runId', 'assetId'],
          properties: { runId: uuidSchema, assetId: uuidSchema },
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
      return service.downloadClassroomMedia(
        bearerCredential(request.headers.authorization),
        request.params.runId,
        request.params.assetId,
      );
    },
  );

  registerClassroomRehearsalRoutes(app, service);

  app.post(
    '/api/v1/class-runs/:runId/presentation/media/:assetId/download',
    {
      schema: {
        operationId: 'createClassroomPresentationMediaDownload',
        tags: ['Files'],
        security: [],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['runId', 'assetId'],
          properties: { runId: uuidSchema, assetId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['pairingToken'],
          properties: {
            pairingToken: { type: 'string', minLength: 16, maxLength: 1024 },
          },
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
      const body = request.body;
      return service.downloadClassroomPresentationMedia(
        request.params.runId,
        request.params.assetId,
        body.pairingToken,
      );
    },
  );

  app.get(
    '/api/v1/class-runs/:runId/media/:assetId/captions',
    {
      schema: {
        operationId: 'getClassroomMediaCaptions',
        tags: ['Files'],
        description:
          'The WebVTT captions of the video a class is watching, for whoever may play it. Null when it has none.',
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['runId', 'assetId'],
          properties: { runId: uuidSchema, assetId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['captions'],
            properties: { captions: { type: 'string', nullable: true } },
          },
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.classroomCaptions(
        bearerCredential(request.headers.authorization),
        request.params.runId,
        request.params.assetId,
      );
    },
  );

  app.post(
    '/api/v1/class-runs/:runId/presentation/media/:assetId/captions',
    {
      schema: {
        operationId: 'getClassroomPresentationCaptions',
        tags: ['Files'],
        description:
          'The WebVTT captions of the video on a paired classroom display. Null when it has none.',
        security: [],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['runId', 'assetId'],
          properties: { runId: uuidSchema, assetId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['pairingToken'],
          properties: {
            pairingToken: { type: 'string', minLength: 16, maxLength: 1024 },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['captions'],
            properties: { captions: { type: 'string', nullable: true } },
          },
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.presentationCaptions(
        request.params.runId,
        request.params.assetId,
        request.body.pairingToken,
      );
    },
  );
}
