import type { FastifyInstance } from 'fastify';
import { readRequestSelection } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  idempotencyKeySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import { createFileUploadService } from './service.js';
import { createPrivateAwardArtifactService } from './private-award-artifact.js';
import type { FileScanner } from './quarantine.js';
import type { FileStorage } from './storage.js';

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
  app: FastifyInstance,
  database: Database,
  storage: FileStorage | undefined,
  scanner?: FileScanner,
): void {
  const service = createFileUploadService(database, storage, scanner);

  const awards = createPrivateAwardArtifactService(database);
  app.get<{
    Params: { issuerId: string; issuanceId: string };
  }>(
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
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['issuanceId', 'filename', 'contentType', 'sha256', 'contentBase64'],
            properties: {
              issuanceId: uuidSchema,
              filename: { type: 'string' },
              contentType: { type: 'string', enum: ['application/pdf', 'image/svg+xml'] },
              sha256: { type: 'string', pattern: '^[a-f0-9]{64}
  app.post<{
    Body: {
      operationId: string;
      contentType: string;
      size: number;
      sha256: string;
      idempotencyKey: string;
      recipientId?: string;
      assignmentRevisionId?: string;
    };
  }>(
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

  app.post<{
    Body: {
      operationId: string;
      files: {
        contentType: string;
        size: number;
        sha256: string;
        idempotencyKey: string;
        recipientId?: string;
        assignmentRevisionId?: string;
      }[];
    };
  }>(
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

  app.get<{ Params: { operationId: string; uploadId: string } }>(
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

  app.post<{ Params: { operationId: string; uploadId: string } }>(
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
  app.post<{ Params: { operationId: string; uploadId: string } }>(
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
  app.post<{
    Params: { operationId: string };
    Body: {
      uploadId: string;
      documentId?: string;
      title: string;
      expectedRevision: number;
      idempotencyKey: string;
    };
  }>(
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
  app.post<{ Params: { operationId: string; uploadId: string } }>(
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

  app.post<{ Params: { operationId: string; uploadId: string } }>(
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
  app.post<{
    Params: { classId: string; revisionId: string; assetId: string };
  }>(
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

  app.put<{
    Params: { classId: string; assignmentId: string };
    Body: {
      revisionId: string;
      expectedAssetIds: string[];
      uploadIds: string[];
    };
  }>(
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

  app.get<{ Params: { classId: string; assignmentId: string } }>(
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

  app.post<{
    Params: { classId: string; assignmentId: string; assetId: string };
  }>(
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

  app.post<{
    Params: { classId: string; activityId: string; assetId: string };
  }>(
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

  app.post<{ Params: { runId: string; assetId: string } }>(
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
}
 },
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
      );
    },
  );

  app.post<{
    Body: {
      operationId: string;
      contentType: string;
      size: number;
      sha256: string;
      idempotencyKey: string;
      recipientId?: string;
      assignmentRevisionId?: string;
    };
  }>(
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

  app.post<{
    Body: {
      operationId: string;
      files: {
        contentType: string;
        size: number;
        sha256: string;
        idempotencyKey: string;
        recipientId?: string;
        assignmentRevisionId?: string;
      }[];
    };
  }>(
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

  app.get<{ Params: { operationId: string; uploadId: string } }>(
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

  app.post<{ Params: { operationId: string; uploadId: string } }>(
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
  app.post<{ Params: { operationId: string; uploadId: string } }>(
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
  app.post<{
    Params: { operationId: string };
    Body: {
      uploadId: string;
      documentId?: string;
      title: string;
      expectedRevision: number;
      idempotencyKey: string;
    };
  }>(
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
  app.post<{ Params: { operationId: string; uploadId: string } }>(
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

  app.post<{ Params: { operationId: string; uploadId: string } }>(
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
  app.post<{
    Params: { classId: string; revisionId: string; assetId: string };
  }>(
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

  app.put<{
    Params: { classId: string; assignmentId: string };
    Body: {
      revisionId: string;
      expectedAssetIds: string[];
      uploadIds: string[];
    };
  }>(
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

  app.get<{ Params: { classId: string; assignmentId: string } }>(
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

  app.post<{
    Params: { classId: string; assignmentId: string; assetId: string };
  }>(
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

  app.post<{
    Params: { classId: string; activityId: string; assetId: string };
  }>(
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

  app.post<{ Params: { runId: string; assetId: string } }>(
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
}
