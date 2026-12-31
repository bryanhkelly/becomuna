import type { FastifyInstance } from 'fastify';
import {
  withCommandAttributionBoundary,
  withSessionSql,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
import { savedFileName } from '../../foundation/file-names.js';
import {
  errorSchema,
  idempotencyKeySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import {
  bearerCredential,
  deterministicId,
} from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import {
  clearUpload,
  privateDocumentMaxBytes,
  privateDocumentTypes,
  requireStorage,
  storedObject,
  uploadReceipt,
  type PrivateDocumentRow,
} from './private-document.js';
import type { FileScanner } from './quarantine.js';
import type { FileStorage } from './storage.js';

/** The private evidence behind a request to count earlier learning. */

interface FileRow extends PrivateDocumentRow {
  file_name: string;
  scanned_at: Date | null;
  uploaded_by_actor: boolean;
}

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;
const fileErrors = { ...errors, 503: errorSchema } as const;
const security = [{ bearerAuth: [] }];
const tags = ['Programs'];
const text = { type: 'string' } as const;
const fileParams = recordSchemaOf({
  recognitionId: uuidSchema,
  fileId: uuidSchema,
});

export function registerRecognitionFileRoutes(
  server: FastifyInstance,
  database: Database,
  storage: FileStorage | undefined,
  scanner: FileScanner | undefined,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const files = '/api/v1/requirement-recognitions/:recognitionId/files';
  const readFile = (
    authorization: string | undefined,
    params: { recognitionId: string; fileId: string },
  ) =>
    withSessionSql(
      database,
      bearerCredential(authorization),
      true,
      async (sql) =>
        requireVisibleResult(
          (
            await sql.query<FileRow>(
              'SELECT * FROM becomuna_auth.read_recognition_file($1,$2)',
              [params.recognitionId, params.fileId],
            )
          ).rows,
        ),
    );
  const command = <Row extends object>(
    authorization: string | undefined,
    query: string,
    values: (actorId: string) => unknown[],
  ) =>
    withCommandAttributionBoundary(
      database,
      bearerCredential(authorization),
      false,
      async (sql, principal) =>
        requireVisibleResult(
          (
            await sql.query<Row>(query, [
              principal.sessionId,
              principal.digest,
              ...values(principal.actorPersonId),
            ])
          ).rows,
        ),
    );

  app.post(
    `${files}/uploads`,
    {
      schema: {
        operationId: 'reserveRecognitionFile',
        tags,
        description:
          'Starts one evidence file for a request that waits for a decision, up to 10 files.',
        security,
        params: recordSchemaOf({ recognitionId: uuidSchema }),
        body: recordSchemaOf({
          idempotencyKey: idempotencyKeySchema,
          fileName: { type: 'string', minLength: 1, maxLength: 255 },
          contentType: { type: 'string', enum: [...privateDocumentTypes] },
          size: {
            type: 'integer',
            minimum: 1,
            maximum: privateDocumentMaxBytes,
          },
          sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
        }),
        response: {
          200: recordSchemaOf({
            uploadId: uuidSchema,
            state: {
              type: 'string',
              enum: ['pending', 'verified', 'cancelled', 'expired'],
            },
            upload: {
              ...recordSchemaOf({
                url: text,
                headers: {
                  type: 'object',
                  additionalProperties: { type: 'string' },
                },
                expiresInSeconds: { type: 'integer', minimum: 1, maximum: 180 },
              }),
              nullable: true,
            },
          }),
          ...fileErrors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const provider = requireStorage(storage);
      const { recognitionId } = request.params;
      const { body } = request;
      const row = await command<PrivateDocumentRow>(
        request.headers.authorization,
        `SELECT id AS upload_id, organization_id, content_type, byte_size, sha256, state, expires_at
         FROM becomuna_auth.reserve_recognition_file($1,$2,$3,$4,$5,$6,$7,$8)`,
        (actorId) => [
          recognitionId,
          deterministicId([
            'recognition-file',
            actorId,
            recognitionId.toLowerCase(),
            body.idempotencyKey,
          ]),
          body.fileName,
          body.contentType,
          body.size,
          body.sha256,
        ],
      );
      return uploadReceipt(provider, row);
    },
  );

  app.post(
    `${files}/:fileId/finish`,
    {
      schema: {
        operationId: 'finishRecognitionFile',
        tags,
        description:
          'Checks the uploaded bytes and scans them. The file counts after this.',
        security,
        params: fileParams,
        response: {
          200: recordSchemaOf({ fileId: uuidSchema, name: text }),
          ...fileErrors,
        },
      },
    },
    async (request) => {
      const { authorization } = request.headers;
      const { recognitionId, fileId } = request.params;
      const row = await readFile(authorization, request.params);
      if (!row.uploaded_by_actor)
        throw new ApiError(404, 'not_found', 'The resource was not found.');
      if (!row.scanned_at) {
        const clearance = await clearUpload(storage, scanner, row);
        await command(
          authorization,
          'SELECT * FROM becomuna_auth.finish_recognition_file($1,$2,$3,$4,$5,$6,$7)',
          () => [
            recognitionId,
            fileId,
            clearance.provider,
            clearance.reference,
            clearance.sha256,
          ],
        );
      }
      return { fileId: row.upload_id, name: row.file_name };
    },
  );

  app.get(
    `${files}/:fileId/file`,
    {
      schema: {
        operationId: 'downloadRecognitionFile',
        tags,
        description:
          'A short-lived link to one evidence file, for the learner, whoever enrolls for them, and staff who manage enrollment.',
        security,
        params: fileParams,
        response: {
          200: recordSchemaOf({
            name: text,
            contentType: text,
            url: text,
            expiresInSeconds: { type: 'integer', minimum: 1 },
          }),
          ...fileErrors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const row = await readFile(request.headers.authorization, request.params);
      const provider = requireStorage(storage);
      if (!row.scanned_at)
        throw new ApiError(404, 'not_found', 'The resource was not found.');
      return {
        name: row.file_name,
        contentType: row.content_type,
        url: provider.createDownload(
          storedObject(row),
          60,
          savedFileName(row.content_type, row.file_name),
        ),
        expiresInSeconds: 60,
      };
    },
  );

  app.post(
    `${files}/:fileId/removal`,
    {
      schema: {
        operationId: 'removeRecognitionFile',
        tags,
        description:
          'Takes a file away while the request waits for a decision. For whoever added it, the learner and whoever enrolls for them.',
        security,
        params: fileParams,
        response: { 200: recordSchemaOf({ fileId: uuidSchema }), ...errors },
      },
    },
    async (request) => {
      const row = await command<{ upload_id: string }>(
        request.headers.authorization,
        'SELECT * FROM becomuna_auth.remove_recognition_file($1,$2,$3,$4)',
        () => [request.params.recognitionId, request.params.fileId],
      );
      return { fileId: row.upload_id };
    },
  );
}
