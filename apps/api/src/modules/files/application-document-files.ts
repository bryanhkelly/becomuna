import type { FastifyInstance } from 'fastify';
import {
  withCommandAttributionBoundary,
  withSessionSql,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
import {
  errorSchema,
  idempotencyKeySchema,
  instant,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import {
  bearerCredential,
  deterministicId,
} from '../../foundation/identity.js';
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

/** The private documents a family adds to an application, and their review. */

interface DocumentRow extends PrivateDocumentRow {
  file_name: string;
  scanned_at: Date | null;
  uploaded_by_actor: boolean;
}

const documentKinds = [
  'proof_of_age',
  'proof_of_address',
  'guardianship',
  'prior_records',
  'other',
] as const;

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
const nullableText = { type: 'string', nullable: true } as const;
const text = { type: 'string' } as const;

const applicationParams = recordSchemaOf({ applicationId: uuidSchema });
const documentParams = recordSchemaOf({
  applicationId: uuidSchema,
  documentId: uuidSchema,
});

function createApplicationDocumentService(
  database: Database,
  storage: FileStorage | undefined,
  scanner: FileScanner | undefined,
) {
  const readDocument = (
    credential: string,
    applicationId: string,
    documentId: string,
  ) =>
    withSessionSql(database, credential, true, async (sql) =>
      requireVisibleResult(
        (
          await sql.query<DocumentRow>(
            'SELECT * FROM becomuna_auth.read_application_document($1,$2)',
            [applicationId, documentId],
          )
        ).rows,
      ),
    );

  /** One command that answers with a single row. */
  const command = <T extends object>(
    credential: string,
    query: string,
    values: unknown[],
  ) =>
    withCommandAttributionBoundary(
      database,
      credential,
      false,
      async (sql, principal) =>
        requireVisibleResult(
          (
            await sql.query<T>(query, [
              principal.sessionId,
              principal.digest,
              ...values,
            ])
          ).rows,
        ),
    );

  return {
    documents(credential: string, applicationId: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        // Distinguishes no documents from an application the caller may not see.
        requireVisibleResult(
          (
            await sql.query(
              'SELECT application_id FROM becomuna_auth.application_details_readback($1)',
              [applicationId],
            )
          ).rows,
        );
        const { rows } = await sql.query<{
          document_id: string;
          kind: string;
          file_name: string;
          content_type: string;
          byte_size: number;
          added_at: Date;
          review_state: string;
          review_note: string | null;
          reviewed_at: Date | null;
          removable: boolean;
        }>('SELECT * FROM becomuna_auth.application_documents_readback($1)', [
          applicationId,
        ]);
        return {
          items: rows.map((row) => ({
            documentId: row.document_id,
            kind: row.kind,
            name: row.file_name,
            contentType: row.content_type,
            size: row.byte_size,
            addedAt: instant(row.added_at),
            reviewState: row.review_state,
            reviewNote: row.review_note,
            reviewedAt: instant(row.reviewed_at),
            removable: row.removable,
          })),
        };
      });
    },

    async reserveDocument(
      credential: string,
      applicationId: string,
      body: {
        idempotencyKey: string;
        kind: string;
        fileName: string;
        contentType: string;
        size: number;
        sha256: string;
      },
    ) {
      const provider = requireStorage(storage);
      const row = await withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) =>
          requireVisibleResult(
            (
              await sql.query<PrivateDocumentRow>(
                `SELECT id AS upload_id, organization_id, content_type, byte_size,
                   sha256, state, expires_at
                 FROM becomuna_auth.reserve_application_document($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
                [
                  principal.sessionId,
                  principal.digest,
                  applicationId,
                  deterministicId([
                    'application-document',
                    principal.actorPersonId,
                    applicationId.toLowerCase(),
                    body.idempotencyKey,
                  ]),
                  body.kind,
                  body.fileName,
                  body.contentType,
                  body.size,
                  body.sha256,
                ],
              )
            ).rows,
          ),
      );
      return uploadReceipt(provider, row);
    },

    async finishDocument(
      credential: string,
      applicationId: string,
      documentId: string,
    ) {
      const row = await readDocument(credential, applicationId, documentId);
      if (!row.uploaded_by_actor) {
        throw new ApiError(404, 'not_found', 'The resource was not found.');
      }
      if (!row.scanned_at) {
        const clearance = await clearUpload(storage, scanner, row);
        await command(
          credential,
          'SELECT * FROM becomuna_auth.finish_application_document($1,$2,$3,$4,$5,$6,$7)',
          [
            applicationId,
            documentId,
            clearance.provider,
            clearance.reference,
            clearance.sha256,
          ],
        );
      }
      return { documentId: row.upload_id, name: row.file_name };
    },

    async downloadDocument(
      credential: string,
      applicationId: string,
      documentId: string,
    ) {
      const provider = requireStorage(storage);
      const row = await readDocument(credential, applicationId, documentId);
      if (!row.scanned_at) {
        throw new ApiError(404, 'not_found', 'The resource was not found.');
      }
      return {
        name: row.file_name,
        contentType: row.content_type,
        url: provider.createDownload(storedObject(row), 60),
        expiresInSeconds: 60,
      };
    },

    async removeDocument(
      credential: string,
      applicationId: string,
      documentId: string,
    ) {
      const row = await command<{ document_id: string }>(
        credential,
        'SELECT * FROM becomuna_auth.remove_application_document($1,$2,$3,$4)',
        [applicationId, documentId],
      );
      return { documentId: row.document_id };
    },

    async reviewDocument(
      credential: string,
      applicationId: string,
      documentId: string,
      body: { state: string; note: string | null },
    ) {
      const row = await command<{
        document_id: string;
        review_state: string;
        reviewed_at: Date;
      }>(
        credential,
        'SELECT * FROM becomuna_auth.review_application_document($1,$2,$3,$4,$5,$6)',
        [applicationId, documentId, body.state, body.note],
      );
      return {
        documentId: row.document_id,
        reviewState: row.review_state,
        reviewedAt: instant(row.reviewed_at),
      };
    },
  };
}

export function registerApplicationDocumentRoutes(
  app: FastifyInstance,
  database: Database,
  storage: FileStorage | undefined,
  scanner: FileScanner | undefined,
): void {
  const service = createApplicationDocumentService(database, storage, scanner);
  const documents = '/api/v1/applications/:applicationId/documents';

  app.get<{ Params: { applicationId: string } }>(
    documents,
    {
      schema: {
        operationId: 'listApplicationDocuments',
        tags: ['Programs'],
        security,
        params: applicationParams,
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                documentId: uuidSchema,
                kind: { type: 'string', enum: [...documentKinds] },
                name: text,
                contentType: text,
                size: { type: 'integer' },
                addedAt: { type: 'string', format: 'date-time' },
                reviewState: {
                  type: 'string',
                  enum: ['pending', 'accepted', 'rejected'],
                },
                reviewNote: nullableText,
                reviewedAt: { ...nullableText, format: 'date-time' },
                removable: { type: 'boolean' },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.documents(
        bearerCredential(request.headers.authorization),
        request.params.applicationId,
      ),
  );

  app.post<{
    Params: { applicationId: string };
    Body: Parameters<typeof service.reserveDocument>[2];
  }>(
    `${documents}/uploads`,
    {
      schema: {
        operationId: 'reserveApplicationDocument',
        tags: ['Programs'],
        security,
        params: applicationParams,
        body: recordSchemaOf({
          idempotencyKey: idempotencyKeySchema,
          kind: { type: 'string', enum: [...documentKinds] },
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
      return service.reserveDocument(
        bearerCredential(request.headers.authorization),
        request.params.applicationId,
        request.body,
      );
    },
  );

  app.post<{ Params: { applicationId: string; documentId: string } }>(
    `${documents}/:documentId/finish`,
    {
      schema: {
        operationId: 'finishApplicationDocument',
        tags: ['Programs'],
        security,
        params: documentParams,
        response: {
          200: recordSchemaOf({ documentId: uuidSchema, name: text }),
          ...fileErrors,
        },
      },
    },
    async (request) =>
      service.finishDocument(
        bearerCredential(request.headers.authorization),
        request.params.applicationId,
        request.params.documentId,
      ),
  );

  app.get<{ Params: { applicationId: string; documentId: string } }>(
    `${documents}/:documentId/file`,
    {
      schema: {
        operationId: 'downloadApplicationDocument',
        tags: ['Programs'],
        security,
        params: documentParams,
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
      return service.downloadDocument(
        bearerCredential(request.headers.authorization),
        request.params.applicationId,
        request.params.documentId,
      );
    },
  );

  app.post<{ Params: { applicationId: string; documentId: string } }>(
    `${documents}/:documentId/removal`,
    {
      schema: {
        operationId: 'removeApplicationDocument',
        tags: ['Programs'],
        security,
        params: documentParams,
        response: {
          200: recordSchemaOf({ documentId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.removeDocument(
        bearerCredential(request.headers.authorization),
        request.params.applicationId,
        request.params.documentId,
      ),
  );

  app.put<{
    Params: { applicationId: string; documentId: string };
    Body: { state: string; note: string | null };
  }>(
    `${documents}/:documentId/review`,
    {
      schema: {
        operationId: 'reviewApplicationDocument',
        description:
          'Enrollment staff accept a document, or reject it with a note the applicant reads.',
        tags: ['Programs'],
        security,
        params: documentParams,
        body: recordSchemaOf({
          state: { type: 'string', enum: ['accepted', 'rejected'] },
          note: { type: 'string', maxLength: 2000, nullable: true },
        }),
        response: {
          200: recordSchemaOf({
            documentId: uuidSchema,
            reviewState: text,
            reviewedAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.reviewDocument(
        bearerCredential(request.headers.authorization),
        request.params.applicationId,
        request.params.documentId,
        request.body,
      ),
  );
}
