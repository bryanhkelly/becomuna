import type { FastifyInstance } from 'fastify';
import { withCommandAttributionBoundary } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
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
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { logoImage } from './logo-image.js';
import {
  clearUpload,
  requireStorage,
  storedObject,
  uploadReceipt,
  type PrivateDocumentRow,
} from './private-document.js';
import type { FileScanner } from './quarantine.js';
import { retrieveObject } from './retrieve-object.js';
import type { FileStorage } from './storage.js';

/**
 * The logo an organization puts on the certificates it issues. The bytes go
 * straight to private storage, and the logo is used only after they are
 * verified, cleared by the scanner and read as a picture that can be printed.
 */

const logoTypes = ['image/png', 'image/jpeg'] as const;
const logoMaxBytes = 1_048_576;

interface LogoRow extends PrivateDocumentRow {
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

export function createOrganizationLogoService(
  database: Database,
  storage: FileStorage | undefined,
  scanner: FileScanner | undefined,
) {
  async function read(
    credential: string,
    organizationId: string,
    uploadId: string | null,
  ) {
    return withCommandAttributionBoundary(
      database,
      credential,
      true,
      async (sql) =>
        (
          await sql.query<LogoRow>(
            'SELECT * FROM becomuna_auth.read_organization_logo($1,$2)',
            [organizationId, uploadId],
          )
        ).rows,
      organizationId,
    );
  }

  async function current(credential: string, organizationId: string) {
    const [row] = await read(credential, organizationId, null);
    return {
      logo: row
        ? {
            uploadId: row.upload_id,
            name: row.file_name,
            url: storage?.createDownload(storedObject(row), 60) ?? null,
          }
        : null,
    };
  }

  return {
    current,

    async reserve(
      credential: string,
      organizationId: string,
      body: ReserveBody,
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
                 FROM becomuna_auth.reserve_organization_logo($1,$2,$3,$4,$5,$6,$7,$8)`,
                [
                  principal.sessionId,
                  principal.digest,
                  organizationId,
                  deterministicId([
                    'organization-logo',
                    principal.actorPersonId,
                    organizationId.toLowerCase(),
                    body.idempotencyKey,
                  ]),
                  body.fileName,
                  body.contentType,
                  body.size,
                  body.sha256,
                ],
              )
            ).rows,
          ),
        organizationId,
      );
      return uploadReceipt(provider, row);
    },

    async finish(credential: string, organizationId: string, uploadId: string) {
      const row = requireVisibleResult(
        await read(credential, organizationId, uploadId),
      );
      if (!row.scanned_at) {
        const decision = await clearUpload(storage, scanner, row);
        const bytes = await retrieveObject(
          requireStorage(storage),
          storedObject(row),
          logoMaxBytes,
        ).catch(() => {
          throw new ApiError(
            503,
            'unavailable',
            'The uploaded logo could not be read. Try again.',
          );
        });
        if (logoImage(bytes)?.type !== row.content_type) {
          throw new ApiError(
            422,
            'invalid_precondition',
            'Choose a PNG or JPEG picture no more than 4,000 pixels wide or tall.',
          );
        }
        await withCommandAttributionBoundary(
          database,
          credential,
          false,
          (sql, principal) =>
            sql.query(
              'SELECT becomuna_auth.finish_organization_logo($1,$2,$3,$4,$5,$6,$7)',
              [
                principal.sessionId,
                principal.digest,
                organizationId,
                uploadId,
                decision.provider,
                decision.reference,
                decision.sha256,
              ],
            ),
          organizationId,
        );
      }
      return current(credential, organizationId);
    },

    async remove(credential: string, organizationId: string) {
      await withCommandAttributionBoundary(
        database,
        credential,
        false,
        (sql, principal) =>
          sql.query('SELECT becomuna_auth.remove_organization_logo($1,$2,$3)', [
            principal.sessionId,
            principal.digest,
            organizationId,
          ]),
        organizationId,
      );
      return { logo: null };
    },
  };
}

export function registerOrganizationLogoRoutes(
  server: FastifyInstance,
  database: Database,
  storage: FileStorage | undefined,
  scanner: FileScanner | undefined,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createOrganizationLogoService(database, storage, scanner);
  const base = '/api/v1/organizations/:organizationId/logo';
  const params = recordSchemaOf({ organizationId: uuidSchema });
  const shared = {
    tags: ['Organization'],
    security: [{ bearerAuth: [] }],
  };
  const errors = {
    400: errorSchema,
    401: errorSchema,
    403: errorSchema,
    404: errorSchema,
    409: errorSchema,
    422: errorSchema,
    503: errorSchema,
  } as const;
  const logo = recordSchemaOf({
    logo: {
      ...recordSchemaOf({
        uploadId: uuidSchema,
        name: { type: 'string' },
        url: {
          type: 'string',
          nullable: true,
          description: 'A link to the picture that lasts one minute.',
        },
      }),
      nullable: true,
    },
  });

  app.get(
    base,
    {
      schema: {
        ...shared,
        operationId: 'getOrganizationLogo',
        summary: 'The logo on certificates the organization issues',
        params,
        response: { 200: logo, ...errors },
      },
    },
    (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      assertOrganization(selectedOrganization(request), organizationId);
      return service.current(
        bearerCredential(request.headers.authorization),
        organizationId,
      );
    },
  );

  app.post(
    `${base}/uploads`,
    {
      schema: {
        ...shared,
        operationId: 'reserveOrganizationLogo',
        params,
        body: recordSchemaOf({
          idempotencyKey: idempotencyKeySchema,
          fileName: { type: 'string', minLength: 1, maxLength: 255 },
          contentType: { type: 'string', enum: [...logoTypes] },
          size: { type: 'integer', minimum: 1, maximum: logoMaxBytes },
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
    (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      assertOrganization(selectedOrganization(request), organizationId);
      return service.reserve(
        bearerCredential(request.headers.authorization),
        organizationId,
        request.body,
      );
    },
  );

  app.post(
    `${base}/uploads/:uploadId/finish`,
    {
      schema: {
        ...shared,
        operationId: 'finishOrganizationLogo',
        summary: 'Check an uploaded logo and use it on new awards',
        params: recordSchemaOf({
          organizationId: uuidSchema,
          uploadId: uuidSchema,
        }),
        response: { 200: logo, ...errors },
      },
    },
    (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, uploadId } = request.params;
      assertOrganization(selectedOrganization(request), organizationId);
      return service.finish(
        bearerCredential(request.headers.authorization),
        organizationId,
        uploadId,
      );
    },
  );

  app.delete(
    base,
    {
      schema: {
        ...shared,
        operationId: 'removeOrganizationLogo',
        summary: 'Leave the logo off new awards',
        params,
        response: { 200: logo, ...errors },
      },
    },
    (request) => {
      const { organizationId } = request.params;
      assertOrganization(selectedOrganization(request), organizationId);
      return service.remove(
        bearerCredential(request.headers.authorization),
        organizationId,
      );
    },
  );
}
