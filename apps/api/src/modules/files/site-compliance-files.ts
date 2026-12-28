import type { FastifyInstance } from 'fastify';
import { withCommandAttributionBoundary } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { requireVisibleResult } from '../../foundation/errors.js';
import {
  assertOrganization,
  errorSchema,
  idempotencyKeySchema,
  recordSchemaOf,
  selectedOrganization,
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

/**
 * A copy of a site compliance document's file (a scanned certificate). The
 * upload is bound to the site, the bytes go straight to private storage, and
 * it is finished only after the stored bytes are verified and the scanner
 * clears them. A copy never becomes a shared asset.
 */

export const complianceDocumentFileTypes = privateDocumentTypes;
export const complianceDocumentFileMaxBytes = privateDocumentMaxBytes;

export const complianceDocumentFile = recordSchemaOf({
  uploadId: uuidSchema,
  name: { type: 'string', minLength: 1, maxLength: 255 },
  contentType: { type: 'string', enum: [...complianceDocumentFileTypes] },
  size: {
    type: 'integer',
    minimum: 1,
    maximum: complianceDocumentFileMaxBytes,
  },
});

interface UploadRow extends PrivateDocumentRow {
  file_name: string;
  scanned_at: Date | null;
}

interface ReserveBody {
  idempotencyKey: string;
  fileName: string;
  contentType: string;
  size: number;
  sha256: string;
}

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
} as const;

const siteParams = recordSchemaOf({
  organizationId: uuidSchema,
  siteId: uuidSchema,
});

export function createSiteComplianceFileService(
  database: Database,
  storage: FileStorage | undefined,
  scanner: FileScanner | undefined,
) {
  /** Reads one stored document the caller may see and signs a one-minute link. */
  async function signed(
    credential: string,
    query: string,
    values: string[],
    organizationId?: string,
  ) {
    const provider = requireStorage(storage);
    const row = await withCommandAttributionBoundary(
      database,
      credential,
      true,
      async (sql) =>
        requireVisibleResult((await sql.query<UploadRow>(query, values)).rows),
      organizationId,
    );
    return {
      name: row.file_name,
      contentType: row.content_type,
      url: provider.createDownload(storedObject(row), 60),
      expiresInSeconds: 60,
    };
  }

  function readUpload(
    credential: string,
    organizationId: string,
    siteId: string,
    uploadId: string,
  ) {
    return withCommandAttributionBoundary(
      database,
      credential,
      true,
      async (sql) =>
        requireVisibleResult(
          (
            await sql.query<UploadRow>(
              'SELECT * FROM becomuna_auth.read_site_compliance_upload($1,$2,$3)',
              [organizationId, siteId, uploadId],
            )
          ).rows,
        ),
      organizationId,
    );
  }

  return {
    async reserve(
      credential: string,
      organizationId: string,
      siteId: string,
      body: ReserveBody,
    ) {
      const provider = requireStorage(storage);
      const row = await withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const uploadId = deterministicId([
            'site-compliance-upload',
            principal.actorPersonId,
            siteId.toLowerCase(),
            body.idempotencyKey,
          ]);
          return requireVisibleResult(
            (
              await sql.query<UploadRow & { id: string }>(
                `SELECT id AS upload_id, organization_id, content_type, byte_size,
                   sha256, state, expires_at
                 FROM becomuna_auth.reserve_site_compliance_upload($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
                [
                  principal.sessionId,
                  principal.digest,
                  organizationId,
                  siteId,
                  uploadId,
                  body.fileName,
                  body.contentType,
                  body.size,
                  body.sha256,
                ],
              )
            ).rows,
          );
        },
        organizationId,
      );
      return uploadReceipt(provider, row);
    },

    async finish(
      credential: string,
      organizationId: string,
      siteId: string,
      uploadId: string,
    ) {
      const row = await readUpload(
        credential,
        organizationId,
        siteId,
        uploadId,
      );
      if (!row.scanned_at) {
        const decision = await clearUpload(storage, scanner, row);
        return withCommandAttributionBoundary(
          database,
          credential,
          false,
          async (sql, principal) =>
            requireVisibleResult(
              (
                await sql.query<{ file: Record<string, unknown> }>(
                  'SELECT becomuna_auth.finish_site_compliance_upload($1,$2,$3,$4,$5,$6,$7,$8) AS file',
                  [
                    principal.sessionId,
                    principal.digest,
                    organizationId,
                    siteId,
                    uploadId,
                    decision.provider,
                    decision.reference,
                    decision.sha256,
                  ],
                )
              ).rows,
            ).file,
          organizationId,
        );
      }
      return {
        uploadId: row.upload_id,
        name: row.file_name,
        contentType: row.content_type,
        size: row.byte_size,
      };
    },

    /** A one-minute link to a site's document, for the people who run the site. */
    download(
      credential: string,
      organizationId: string,
      siteId: string,
      documentId: string,
    ) {
      return signed(
        credential,
        'SELECT * FROM becomuna_auth.read_site_compliance_document_file($1,$2,$3)',
        [organizationId, siteId, documentId],
        organizationId,
      );
    },

    /** The same link, for the person who decides the site's launch approval. */
    downloadForApproval(
      credential: string,
      applicationId: string,
      documentId: string,
    ) {
      return signed(
        credential,
        'SELECT * FROM becomuna_auth.read_launch_approval_document_file($1,$2)',
        [applicationId, documentId],
      );
    },
  };
}

export function registerSiteComplianceFileRoutes(
  app: FastifyInstance,
  database: Database,
  storage: FileStorage | undefined,
  scanner: FileScanner | undefined,
): void {
  const service = createSiteComplianceFileService(database, storage, scanner);
  const base =
    '/api/v1/organizations/:organizationId/sites/:siteId/compliance-documents';
  const signedDocument = recordSchemaOf({
    name: { type: 'string' },
    contentType: { type: 'string' },
    url: { type: 'string' },
    expiresInSeconds: { type: 'integer', minimum: 1 },
  });

  app.post(
    `${base}/uploads`,
    {
      schema: {
        operationId: 'reserveSiteComplianceUpload',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: siteParams,
        body: recordSchemaOf({
          idempotencyKey: idempotencyKeySchema,
          fileName: { type: 'string', minLength: 1, maxLength: 255 },
          contentType: {
            type: 'string',
            enum: [...complianceDocumentFileTypes],
          },
          size: {
            type: 'integer',
            minimum: 1,
            maximum: complianceDocumentFileMaxBytes,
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
                url: { type: 'string' },
                headers: {
                  type: 'object',
                  additionalProperties: { type: 'string' },
                },
                expiresInSeconds: { type: 'integer', minimum: 1, maximum: 180 },
              }),
              nullable: true,
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const params = request.params as {
        organizationId: string;
        siteId: string;
      };
      assertOrganization(selectedOrganization(request), params.organizationId);
      return service.reserve(
        bearerCredential(request.headers.authorization),
        params.organizationId,
        params.siteId,
        request.body as ReserveBody,
      );
    },
  );

  app.post(
    `${base}/uploads/:uploadId/finish`,
    {
      schema: {
        operationId: 'finishSiteComplianceUpload',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          siteId: uuidSchema,
          uploadId: uuidSchema,
        }),
        response: { 200: complianceDocumentFile, ...errors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        siteId: string;
        uploadId: string;
      };
      assertOrganization(selectedOrganization(request), params.organizationId);
      return service.finish(
        bearerCredential(request.headers.authorization),
        params.organizationId,
        params.siteId,
        params.uploadId,
      );
    },
  );

  app.get(
    `${base}/:documentId/file`,
    {
      schema: {
        operationId: 'downloadSiteComplianceDocumentFile',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          siteId: uuidSchema,
          documentId: uuidSchema,
        }),
        response: {
          200: signedDocument,
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const params = request.params as {
        organizationId: string;
        siteId: string;
        documentId: string;
      };
      assertOrganization(selectedOrganization(request), params.organizationId);
      return service.download(
        bearerCredential(request.headers.authorization),
        params.organizationId,
        params.siteId,
        params.documentId,
      );
    },
  );

  app.get(
    '/api/v1/platform/launch-approvals/:applicationId/documents/:documentId/file',
    {
      schema: {
        operationId: 'getLaunchApprovalDocumentFile',
        tags: ['Launch'],
        security: [{ bearerAuth: [] }],
        description:
          'A one-minute link to a document of a site that asked for launch approval, for the people who decide it.',
        params: recordSchemaOf({
          applicationId: uuidSchema,
          documentId: uuidSchema,
        }),
        response: { 200: signedDocument, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const params = request.params as {
        applicationId: string;
        documentId: string;
      };
      return service.downloadForApproval(
        bearerCredential(request.headers.authorization),
        params.applicationId,
        params.documentId,
      );
    },
  );
}
