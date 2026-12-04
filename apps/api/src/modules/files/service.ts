import type { QueryResultRow } from 'pg';
import {
  requireCommandAttribution,
  requireOperationWorkspace,
  withPrincipal,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import { requireCleanObject, type FileScanner } from './quarantine.js';
import type { createR2Storage, StoredObject } from './storage.js';

interface IntentRow extends QueryResultRow {
  id: string;
  organization_id: string;
  operation_id: string;
  content_type: string;
  byte_size: number;
  sha256: string;
  state: 'pending' | 'verified' | 'cancelled';
  expires_at: Date;
}

interface BeginUpload {
  operationId: string;
  contentType: string;
  size: number;
  sha256: string;
  idempotencyKey: string;
}

type Storage = ReturnType<typeof createR2Storage>;

function object(row: IntentRow): StoredObject {
  return {
    organizationId: row.organization_id,
    assetId: row.id,
    contentType: row.content_type,
    size: row.byte_size,
    sha256: row.sha256,
  };
}

function receipt(row: IntentRow) {
  return {
    uploadId: row.id,
    operationId: row.operation_id,
    state:
      row.state === 'pending' && row.expires_at.getTime() <= Date.now()
        ? 'expired'
        : row.state,
    expiresAt: row.expires_at.toISOString(),
  };
}

/**
 * Initial curriculum consumer. No asset becomes available for distribution
 * until a separate authorized quarantine decision activates the verified bytes.
 * Storage calls deliberately run outside database transactions.
 */
export function createFileUploadService(
  database: Database,
  storage: Storage,
  scanner?: FileScanner,
) {
  function inspect(credential: string, operationId: string, uploadId: string) {
    return withPrincipal(database, credential, true, async (sql, principal) => {
      requireCommandAttribution(principal);
      requireOperationWorkspace(principal, operationId.toLowerCase());
      const result = await sql.query<IntentRow>(
        'SELECT * FROM becomuna_auth.read_file_upload($1,$2,$3,$4)',
        [principal.sessionId, principal.digest, operationId, uploadId],
      );
      return requireVisibleResult(result.rows);
    });
  }

  return {
    async begin(credential: string, input: BeginUpload) {
      const operationId = input.operationId.toLowerCase();
      if (!/^[A-Za-z0-9._:-]{8,128}$/.test(input.idempotencyKey)) {
        throw new ApiError(400, 'invalid_request', 'Invalid upload key.');
      }
      const row = await withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireOperationWorkspace(principal, operationId.toLowerCase());
          const organizationId = principal.workspace.organizationId;
          if (!organizationId) {
            throw new ApiError(
              404,
              'not_found',
              'The resource was not found.',
            );
          }
          const uploadId = deterministicId([
            'file-upload',
            principal.actorPersonId,
            operationId,
            input.idempotencyKey,
          ]);
          try {
            storage.key({
              organizationId,
              assetId: uploadId,
              contentType: input.contentType,
              size: input.size,
              sha256: input.sha256,
            });
          } catch {
            throw new ApiError(
              400,
              'invalid_request',
              'Invalid file declaration.',
            );
          }
          const result = await sql.query<IntentRow>(
            'SELECT * FROM becomuna_auth.begin_file_upload($1,$2,$3,$4,$5,$6,$7)',
            [
              principal.sessionId,
              principal.digest,
              operationId,
              uploadId,
              input.contentType,
              input.size,
              input.sha256,
            ],
          );
          return requireVisibleResult(result.rows);
        },
      );
      if (row.state !== 'pending') {
        return { ...receipt(row), upload: null };
      }
      const remaining = Math.floor(
        (row.expires_at.getTime() - Date.now()) / 1000,
      );
      if (remaining < 1) {
        return { ...receipt(row), state: 'expired' as const, upload: null };
      }
      return {
        ...receipt(row),
        upload: storage.createUpload(object(row), Math.min(180, remaining)),
      };
    },

    async complete(credential: string, operationId: string, uploadId: string) {
      const row = await inspect(credential, operationId, uploadId);
      if (row.state === 'verified') return receipt(row);
      if (row.state === 'cancelled') {
        throw new ApiError(
          422,
          'invalid_precondition',
          'The upload has been cancelled.',
        );
      }
      if (row.expires_at.getTime() <= Date.now()) {
        throw new ApiError(
          422,
          'invalid_precondition',
          'The upload has expired.',
        );
      }
      try {
        await storage.verifyUpload(object(row));
      } catch {
        throw new ApiError(
          422,
          'invalid_precondition',
          'The uploaded object could not be verified.',
        );
      }
      // Reauthorize after the external read. The database checks expiry and
      // serializes concurrent completion, never relying on stale session state.
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireOperationWorkspace(principal, operationId.toLowerCase());
          const result = await sql.query<IntentRow>(
            'SELECT * FROM becomuna_auth.verify_file_upload($1,$2,$3,$4)',
            [principal.sessionId, principal.digest, operationId, uploadId],
          );
          return receipt(requireVisibleResult(result.rows));
        },
      );
    },

    async cancel(credential: string, operationId: string, uploadId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireOperationWorkspace(principal, operationId.toLowerCase());
          const result = await sql.query<IntentRow>(
            'SELECT * FROM becomuna_auth.cancel_file_upload($1,$2,$3,$4)',
            [principal.sessionId, principal.digest, operationId, uploadId],
          );
          return receipt(requireVisibleResult(result.rows));
        },
      );
    },

    // Not exposed as a route until the scanner and immutable storage policy
    // are configured. The client never supplies a scan receipt.
    async activate(credential: string, operationId: string, uploadId: string) {
      const row = await inspect(credential, operationId, uploadId);
      if (row.state !== 'verified') {
        throw new ApiError(
          422,
          'invalid_precondition',
          'The upload has not been verified.',
        );
      }
      if (!scanner) {
        throw new ApiError(503, 'unavailable', 'File scanning is unavailable.');
      }
      const declared = object(row);
      const decision = await requireCleanObject(scanner, declared).catch(() => {
        throw new ApiError(
          422,
          'invalid_precondition',
          'File quarantine clearance is unavailable.',
        );
      });
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireOperationWorkspace(principal, operationId.toLowerCase());
          const result = await sql.query<{ asset_id: string }>(
            'SELECT * FROM becomuna_auth.activate_file_upload($1,$2,$3,$4,$5,$6,$7)',
            [
              principal.sessionId,
              principal.digest,
              operationId,
              uploadId,
              decision.provider,
              decision.reference,
              decision.sha256,
            ],
          );
          return { assetId: requireVisibleResult(result.rows).asset_id };
        },
      );
    },

    async status(credential: string, operationId: string, uploadId: string) {
      return receipt(await inspect(credential, operationId, uploadId));
    },
  };
}
