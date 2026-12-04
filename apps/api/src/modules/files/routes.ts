import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  idempotencyKeySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import { createFileUploadService } from './service.js';
import type { createR2Storage } from './storage.js';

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
  required: ['uploadId', 'operationId', 'state', 'expiresAt'],
  properties: {
    uploadId: uuidSchema,
    operationId: uuidSchema,
    state: {
      type: 'string',
      enum: ['pending', 'verified', 'cancelled', 'expired'],
    },
    expiresAt: { type: 'string', format: 'date-time' },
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

const params = {
  type: 'object',
  additionalProperties: false,
  required: ['operationId', 'uploadId'],
  properties: { operationId: uuidSchema, uploadId: uuidSchema },
} as const;

export function registerFileUploadRoutes(
  app: FastifyInstance,
  database: Database,
  storage: ReturnType<typeof createR2Storage>,
): void {
  const service = createFileUploadService(database, storage);

  app.post<{
    Body: {
      operationId: string;
      contentType: string;
      size: number;
      sha256: string;
      idempotencyKey: string;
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
          required: [
            'operationId',
            'contentType',
            'size',
            'sha256',
            'idempotencyKey',
          ],
          properties: {
            operationId: uuidSchema,
            contentType: { type: 'string', maxLength: 127 },
            size: { type: 'integer', minimum: 1, maximum: 104857600 },
            sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: {
          200: {
            ...receipt,
            required: [...receipt.required, 'upload'],
            properties: { ...receipt.properties, upload },
          },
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
}
