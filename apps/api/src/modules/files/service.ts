import { createHash } from 'node:crypto';
import type { QueryResultRow } from 'pg';
import {
  classInWorkspace,
  type Principal,
  type RequestSelection,
  requireOperationWorkspace,
  requireTeacherWorkspace,
  withAttributedPrincipal,
  requireResourceInWorkspace,
  withCommandAttributionBoundary,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import {
  ApiError,
  requireFound,
  requireVisibleResult,
} from '../../foundation/errors.js';
import { hasDatabaseFunction } from '../../foundation/installed-function.js';
import { deterministicId } from '../../foundation/identity.js';
import {
  assignmentFileNames,
  savedFileName,
} from '../../foundation/file-names.js';
import { requireCleanObject, type FileScanner } from './quarantine.js';
import type { FileStorage, StoredObject } from './storage.js';
import { readVerifiedJson, readVerifiedText } from './verified-json.js';

interface IntentRow extends QueryResultRow {
  id: string;
  organization_id: string;
  operation_id: string;
  content_type: string;
  byte_size: number;
  sha256: string;
  state: 'pending' | 'verified' | 'cancelled';
  expires_at: Date;
  activated_asset_id: string | null;
  recipient_id: string | null;
  assignment_revision_id: string | null;
}

interface CaptionRow {
  upload_id: string;
  organization_id: string;
  content_type: string;
  byte_size: number;
  sha256: string;
}

interface BeginUpload {
  operationId: string;
  contentType: string;
  size: number;
  sha256: string;
  idempotencyKey: string;
  recipientId?: string;
  assignmentRevisionId?: string;
  /** The name it has on the sender's device, for people who may open it. */
  fileName?: string;
}

type UploadFile = Omit<BeginUpload, 'operationId'>;

interface DocumentVersionRow extends QueryResultRow {
  document_id: string;
  title: string;
  version_id: string;
  revision: number;
  added_at: Date;
  own: boolean;
  file_id: string;
  file_name: string | null;
  organization_id: string;
  operation_id: string;
  content_type: string;
  byte_size: number;
  sha256: string;
}

/** At least one row, or not found. */
function requireVisible<T>(rows: T[]): T[] {
  if (!rows.length)
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  return rows;
}

function requireUploadWorkspace(
  principal: Principal,
  operationId: string,
  row: IntentRow,
): void {
  if (row.operation_id !== operationId.toLowerCase()) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  if (!row.recipient_id && !row.assignment_revision_id) {
    requireOperationWorkspace(principal, row.operation_id);
    return;
  }
  if (!classInWorkspace(principal, row)) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
}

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
    assetId: row.activated_asset_id ?? null,
  };
}

/**
 * Initial curriculum consumer. No asset becomes available for distribution
 * until a separate authorized quarantine decision activates the verified bytes.
 * Storage calls deliberately run outside database transactions.
 */
export function createFileUploadService(
  database: Database,
  storage: FileStorage | undefined,
  scanner?: FileScanner,
) {
  function requireStorage(): FileStorage {
    if (!storage) {
      throw new ApiError(503, 'unavailable', 'Private storage is unavailable.');
    }
    return storage;
  }

  /** A short-lived link to a file the caller was just allowed to open. */
  function link(row: IntentRow, sentName?: string | null) {
    return requireStorage().createDownload(
      object(row),
      60,
      savedFileName(row.content_type, sentName),
    );
  }

  /** A file on an assignment or in the curriculum of a class one teaches. */
  async function downloadTeachingFile(
    credential: string,
    source: 'assignment' | 'curriculum',
    target: { classId: string; recordId: string; assetId: string },
  ) {
    const { row, name } = await withCommandAttributionBoundary(
      database,
      credential,
      true,
      async (sql, principal) => {
        const { classId, recordId, assetId } = target;
        await requireTeacherWorkspace(sql, principal, classId);
        const actor = [principal.sessionId, principal.digest];
        const found = await sql.query<IntentRow>(
          source === 'assignment'
            ? 'SELECT * FROM becomuna_auth.read_staff_assignment_file($1,$2,$3,$4,$5)'
            : 'SELECT * FROM becomuna_auth.read_staff_curriculum_file($1,$2,$3,$4,$5)',
          [...actor, classId, recordId, assetId],
        );
        const names =
          source === 'assignment'
            ? await assignmentFileNames(sql, principal, classId, [recordId])
            : undefined;
        return {
          row: requireVisibleResult(found.rows),
          name: names?.get(assetId),
        };
      },
    );
    return { assetId: row.id, url: link(row, name), expiresInSeconds: 60 };
  }

  function documentVersionRows(credential: string, versionId: string) {
    return withCommandAttributionBoundary(
      database,
      credential,
      true,
      async (sql, principal) =>
        requireVisible(
          (
            await sql.query<DocumentVersionRow>(
              'SELECT * FROM becomuna_auth.read_document_versions($1,$2,$3)',
              [principal.sessionId, principal.digest, versionId],
            )
          ).rows,
        ),
    );
  }

  function inspect(credential: string, operationId: string, uploadId: string) {
    return withCommandAttributionBoundary(
      database,
      credential,
      true,
      async (sql, principal) => {
        const result = await sql.query<IntentRow>(
          'SELECT * FROM becomuna_auth.read_file_upload($1,$2,$3,$4)',
          [principal.sessionId, principal.digest, operationId, uploadId],
        );
        const row = requireVisibleResult(result.rows);
        requireUploadWorkspace(principal, operationId, row);
        return row;
      },
    );
  }

  /**
   * A file the caller handed in stays theirs to open after the due date, when
   * the upload rule `inspect` applies has ended. Any other upload follows it.
   */
  function inspectForDownload(
    credential: string,
    operationId: string,
    uploadId: string,
  ) {
    return withCommandAttributionBoundary(
      database,
      credential,
      true,
      async (sql, principal) => {
        const values = [
          principal.sessionId,
          principal.digest,
          operationId,
          uploadId,
        ];
        const submitted = await sql.query<IntentRow>(
          'SELECT * FROM becomuna_auth.read_own_submitted_file($1,$2,$3,$4)',
          values,
        );
        const row =
          submitted.rows[0] ??
          requireVisibleResult(
            (
              await sql.query<IntentRow>(
                'SELECT * FROM becomuna_auth.read_file_upload($1,$2,$3,$4)',
                values,
              )
            ).rows,
          );
        requireUploadWorkspace(principal, operationId, row);
        return row;
      },
    );
  }

  async function inspectCurriculumFile(
    credential: string,
    operationId: string,
    uploadId: string,
  ) {
    const row = await inspect(credential, operationId, uploadId);
    if (
      row.state !== 'verified' ||
      row.activated_asset_id !== row.id ||
      row.recipient_id ||
      row.assignment_revision_id
    ) {
      throw new ApiError(404, 'not_found', 'The resource was not found.');
    }
    return row;
  }

  async function beginMany(
    credential: string,
    operationId: string,
    files: readonly UploadFile[],
  ) {
    const provider = requireStorage();
    const operation = operationId.toLowerCase();
    if (
      files.length < 1 ||
      files.length > 20 ||
      new Set(files.map((file) => file.idempotencyKey)).size !== files.length ||
      files.some(
        (file) => !/^[A-Za-z0-9._:-]{8,128}$/.test(file.idempotencyKey),
      )
    ) {
      throw new ApiError(
        400,
        'invalid_request',
        'Invalid upload declarations.',
      );
    }
    const rows = await withAttributedPrincipal(
      database,
      credential,
      false,
      async (sql, principal) => {
        if (
          files.some((file) => !file.recipientId && !file.assignmentRevisionId)
        ) {
          requireOperationWorkspace(principal, operation);
        }
        const declarations = files.map((file, position) => {
          if (file.recipientId && file.assignmentRevisionId) {
            throw new ApiError(
              400,
              'invalid_request',
              'Ambiguous upload purpose.',
            );
          }
          const uploadId = deterministicId([
            'file-upload',
            principal.actorPersonId,
            operation,
            ...(file.recipientId ? [file.recipientId.toLowerCase()] : []),
            ...(file.assignmentRevisionId
              ? ['assignment', file.assignmentRevisionId.toLowerCase()]
              : []),
            file.idempotencyKey,
          ]);
          try {
            provider.key({
              organizationId: operation,
              assetId: uploadId,
              contentType: file.contentType,
              size: file.size,
              sha256: file.sha256,
            });
          } catch {
            throw new ApiError(
              400,
              'invalid_request',
              'Invalid file declaration.',
            );
          }
          return { file, uploadId, position };
        });
        // Acquire row locks in a stable order, including overlapping batches.
        declarations.sort((a, b) => a.uploadId.localeCompare(b.uploadId));
        const results: IntentRow[] = [];
        for (const { file, uploadId, position } of declarations) {
          const result = await sql.query<IntentRow>(
            `SELECT * FROM becomuna_auth.begin_file_upload(
              $1,$2,$3,$4,$5,$6,$7,$8,$9
            )`,
            [
              principal.sessionId,
              principal.digest,
              operation,
              uploadId,
              file.contentType,
              file.size,
              file.sha256,
              file.recipientId ?? null,
              file.assignmentRevisionId ?? null,
            ],
          );
          const row = requireVisibleResult(result.rows);
          requireUploadWorkspace(principal, operation, row);
          if (file.fileName !== undefined) {
            await sql.query(
              'SELECT becomuna_auth.name_file_upload($1,$2,$3,$4)',
              [principal.sessionId, principal.digest, row.id, file.fileName],
            );
          }
          results[position] = row;
        }
        return results;
      },
    );
    // Issue no signed URLs until all declarations have committed.
    return rows.map((row) => {
      if (row.state !== 'pending') {
        return { ...receipt(row), upload: null };
      }
      const remainingMs = row.expires_at.getTime() - Date.now();
      const remaining = Math.floor(remainingMs / 1000);
      if (remaining < 1) {
        return { ...receipt(row), state: 'expired' as const, upload: null };
      }
      return {
        ...receipt(row),
        upload: provider.createUpload(object(row), Math.min(180, remaining)),
      };
    });
  }

  async function readClassroomRehearsalMedia(
    credential: string,
    occurrenceId: string,
    assetId?: string,
  ) {
    return withAttributedPrincipal(
      database,
      credential,
      true,
      async (sql, principal) => {
        const scope = requireVisibleResult(
          (
            await sql.query<{
              organization_id: string;
              operation_id: string;
              site_id: string | null;
            }>(
              "SELECT * FROM becomuna_auth.instruction_resource_scope('occurrence',$1)",
              [occurrenceId],
            )
          ).rows,
        );
        requireResourceInWorkspace(principal, scope);
        const allowed = (
          await sql.query<{ allowed: boolean }>(
            'SELECT becomuna_auth.instruction_classroom_rehearsal_allowed($1) AS allowed',
            [occurrenceId],
          )
        ).rows[0]?.allowed;
        if (!allowed) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        return (
          await sql.query<{
            asset_id: string;
            upload_id: string;
            activity_id: string;
            title: string;
            content_type: string;
            byte_size: number;
            organization_id: string;
            sha256: string;
          }>(
            'SELECT * FROM becomuna_auth.instruction_classroom_rehearsal_media($1,$2)',
            [occurrenceId, assetId ?? null],
          )
        ).rows;
      },
    );
  }

  /** The WebVTT text beside a video the caller may play, or null. */
  async function captionText(row: CaptionRow | undefined) {
    if (!row) return { captions: null };
    return {
      captions: await readVerifiedText(
        requireStorage(),
        {
          organizationId: row.organization_id,
          assetId: row.upload_id,
          contentType: row.content_type,
          size: row.byte_size,
          sha256: row.sha256,
        },
        'text/vtt',
      ),
    };
  }

  return {
    async classroomCaptions(
      credential: string,
      runId: string,
      assetId: string,
    ) {
      const row = await withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const scope = requireVisibleResult(
            (
              await sql.query<{
                organization_id: string;
                operation_id: string;
                site_id: string | null;
              }>(
                "SELECT * FROM becomuna_auth.instruction_resource_scope('run',$1)",
                [runId],
              )
            ).rows,
          );
          requireResourceInWorkspace(principal, scope, { participants: true });
          return (
            await sql.query<CaptionRow>(
              'SELECT * FROM becomuna_auth.instruction_classroom_captions($1,$2)',
              [runId, assetId],
            )
          ).rows[0];
        },
      );
      return captionText(row);
    },

    async presentationCaptions(
      runId: string,
      assetId: string,
      pairingToken: string,
    ) {
      const digest = createHash('sha256').update(pairingToken).digest('hex');
      const row = await database.run(
        { readOnly: true },
        async (sql) =>
          (
            await sql.query<CaptionRow>(
              'SELECT * FROM becomuna_auth.instruction_presentation_captions($1,$2,$3)',
              [runId, digest, assetId],
            )
          ).rows[0],
      );
      return captionText(row);
    },

    async begin(credential: string, input: BeginUpload) {
      const rows = await beginMany(credential, input.operationId, [input]);
      return requireVisibleResult(rows);
    },

    beginMany,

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
      const provider = requireStorage();
      try {
        await provider.verifyUpload(object(row));
      } catch (error) {
        const refusal = new ApiError(
          422,
          'invalid_precondition',
          'The uploaded object could not be verified.',
        );
        refusal.cause = error;
        throw refusal;
      }
      // Reauthorize after the external read. The database checks expiry and
      // serializes concurrent completion, never relying on stale session state.
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireUploadWorkspace(principal, operationId, row);
          const result = await sql.query<IntentRow>(
            'SELECT * FROM becomuna_auth.verify_file_upload($1,$2,$3,$4)',
            [principal.sessionId, principal.digest, operationId, uploadId],
          );
          return receipt(requireVisibleResult(result.rows));
        },
      );
    },

    async cancel(credential: string, operationId: string, uploadId: string) {
      const row = await inspect(credential, operationId, uploadId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireUploadWorkspace(principal, operationId, row);
          const result = await sql.query<IntentRow>(
            'SELECT * FROM becomuna_auth.cancel_file_upload($1,$2,$3,$4)',
            [principal.sessionId, principal.digest, operationId, uploadId],
          );
          return receipt(requireVisibleResult(result.rows));
        },
      );
    },

    // The scanner must be configured; the client never supplies a scan receipt.
    async activate(credential: string, operationId: string, uploadId: string) {
      const row = await inspect(credential, operationId, uploadId);
      if (row.activated_asset_id) {
        return { assetId: row.activated_asset_id };
      }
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
      requireStorage();
      const declared = object(row);
      const decision = await requireCleanObject(scanner, declared).catch(() => {
        throw new ApiError(
          422,
          'invalid_precondition',
          'File quarantine clearance is unavailable.',
        );
      });
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireUploadWorkspace(principal, operationId, row);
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

    /** Internal curriculum consumer; no HTTP route or import authority. */
    async readCurriculumManifest(
      credential: string,
      operationId: string,
      uploadId: string,
    ) {
      const row = await inspectCurriculumFile(
        credential,
        operationId,
        uploadId,
      );
      if (row.content_type !== 'application/json') {
        throw new ApiError(404, 'not_found', 'The resource was not found.');
      }
      const data = await readVerifiedJson(requireStorage(), object(row));
      return {
        assetId: row.id,
        organizationId: row.organization_id,
        sourceDigest: row.sha256,
        data,
      };
    },

    /** Recheck a managed content declaration before the import transaction. */
    async verifyCurriculumContent(
      credential: string,
      operationId: string,
      expected: {
        assetId: string;
        organizationId: string;
        digest: string;
        maximumBytes: number;
      },
    ) {
      const row = await inspectCurriculumFile(
        credential,
        operationId,
        expected.assetId,
      );
      if (
        row.organization_id !== expected.organizationId ||
        row.sha256 !== expected.digest ||
        row.byte_size > expected.maximumBytes
      ) {
        throw new ApiError(
          400,
          'invalid_request',
          'Content declaration mismatch.',
        );
      }
      await requireStorage().verifyUpload(object(row));
      return {
        assetId: row.id,
        organizationId: row.organization_id,
        digest: row.sha256,
        byteSize: row.byte_size,
        contentType: row.content_type,
      };
    },

    async download(credential: string, operationId: string, uploadId: string) {
      const row = await inspectForDownload(credential, operationId, uploadId);
      if (row.state !== 'verified' || row.activated_asset_id !== row.id) {
        throw new ApiError(404, 'not_found', 'The resource was not found.');
      }
      return {
        assetId: row.activated_asset_id,
        url: link(row),
        expiresInSeconds: 60,
      };
    },

    async downloadSubmissionFile(
      credential: string,
      classId: string,
      revisionId: string,
      assetId: string,
    ) {
      const row = await withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          const result = await sql.query<IntentRow>(
            `SELECT * FROM becomuna_auth.read_teacher_submission_file(
              $1,$2,$3,$4,$5
            )`,
            [
              principal.sessionId,
              principal.digest,
              classId,
              revisionId,
              assetId,
            ],
          );
          return requireVisibleResult(result.rows);
        },
      );
      if (row.state !== 'verified' || row.activated_asset_id !== row.id) {
        throw new ApiError(404, 'not_found', 'The resource was not found.');
      }
      return {
        assetId: row.id,
        url: link(row),
        expiresInSeconds: 60,
      };
    },

    async setAssignmentFiles(
      credential: string,
      classId: string,
      assignmentId: string,
      input: {
        revisionId: string;
        expectedAssetIds: string[];
        uploadIds: string[];
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          const result = await sql.query<{
            asset_id: string;
            position: number;
          }>(
            `SELECT * FROM becomuna_auth.set_assignment_files(
              $1,$2,$3,$4,$5,$6::uuid[],$7::uuid[]
            )`,
            [
              principal.sessionId,
              principal.digest,
              classId,
              assignmentId,
              input.revisionId,
              input.expectedAssetIds,
              input.uploadIds,
            ],
          );
          return {
            items: result.rows.map((row) => ({
              assetId: row.asset_id,
              position: row.position,
            })),
          };
        },
      );
    },

    async learnerAssignmentFiles(
      credential: string,
      classId: string,
      assignmentId: string,
      assetId?: string,
    ) {
      const { rows, names } = await withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const result = await sql.query<{
            asset_id: string;
            position: number;
            content_type: string;
            byte_size: number;
            organization_id: string;
            operation_id: string;
            sha256: string;
          }>(
            `SELECT * FROM becomuna_auth.read_learner_assignment_files(
              $1,$2,$3,$4
            )`,
            [principal.sessionId, principal.digest, classId, assignmentId],
          );
          return {
            rows: result.rows.filter((row) => classInWorkspace(principal, row)),
            names: await assignmentFileNames(sql, principal, classId, [
              assignmentId,
            ]),
          };
        },
      );
      if (!assetId) {
        return {
          items: rows.map((row) => ({
            assetId: row.asset_id,
            position: row.position,
            contentType: row.content_type,
            size: row.byte_size,
            fileName: names.get(row.asset_id) ?? null,
          })),
        };
      }
      const row = requireFound(rows.find((item) => item.asset_id === assetId));
      const url = requireStorage().createDownload(
        {
          organizationId: row.organization_id,
          assetId: row.asset_id,
          contentType: row.content_type,
          size: row.byte_size,
          sha256: row.sha256,
        },
        60,
        savedFileName(row.content_type, names.get(row.asset_id)),
      );
      return { assetId: row.asset_id, url, expiresInSeconds: 60 };
    },

    async listClassroomRehearsalMedia(
      credential: string,
      occurrenceId: string,
    ) {
      const rows = await readClassroomRehearsalMedia(credential, occurrenceId);
      return {
        items: rows.map((row) => ({
          assetId: row.asset_id,
          activityId: row.activity_id,
          title: row.title,
          contentType: row.content_type,
        })),
      };
    },

    async downloadClassroomRehearsalMedia(
      credential: string,
      occurrenceId: string,
      assetId: string,
    ) {
      const rows = await readClassroomRehearsalMedia(
        credential,
        occurrenceId,
        assetId,
      );
      const row = requireVisibleResult(rows);
      const url = requireStorage().createDownload(
        {
          organizationId: row.organization_id,
          assetId: row.upload_id,
          contentType: row.content_type,
          size: row.byte_size,
          sha256: row.sha256,
        },
        60,
      );
      return { assetId: row.asset_id, url, expiresInSeconds: 60 };
    },

    async downloadClassroomPresentationMedia(
      runId: string,
      assetId: string,
      pairingToken: string,
    ) {
      const pairingDigest = createHash('sha256')
        .update(pairingToken)
        .digest('hex');
      const row = await database.run({ readOnly: true }, async (sql) => {
        const result = await sql.query<{
          asset_id: string;
          upload_id: string;
          content_type: string;
          byte_size: number;
          organization_id: string;
          sha256: string;
        }>(
          'SELECT * FROM becomuna_auth.instruction_classroom_presentation_media($1,$2,$3)',
          [runId, pairingDigest, assetId],
        );
        return requireVisibleResult(result.rows);
      });
      const url = requireStorage().createDownload(
        {
          organizationId: row.organization_id,
          assetId: row.upload_id,
          contentType: row.content_type,
          size: row.byte_size,
          sha256: row.sha256,
        },
        60,
      );
      return { assetId: row.asset_id, url, expiresInSeconds: 60 };
    },

    async downloadClassroomMedia(
      credential: string,
      runId: string,
      assetId: string,
    ) {
      const row = await withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const scope = requireVisibleResult(
            (
              await sql.query<{
                organization_id: string;
                operation_id: string;
                site_id: string | null;
              }>(
                "SELECT * FROM becomuna_auth.instruction_resource_scope('run',$1)",
                [runId],
              )
            ).rows,
          );
          // A connected learner without any workspace is authorized by the
          // database through the open device connection and active
          // enrollment; staff keep the workspace boundary.
          requireResourceInWorkspace(principal, scope, { participants: true });
          const result = await sql.query<{
            asset_id: string;
            upload_id: string;
            content_type: string;
            byte_size: number;
            organization_id: string;
            sha256: string;
          }>('SELECT * FROM becomuna_auth.instruction_classroom_media($1,$2)', [
            runId,
            assetId,
          ]);
          return requireVisibleResult(result.rows);
        },
      );
      const url = requireStorage().createDownload(
        {
          organizationId: row.organization_id,
          assetId: row.upload_id,
          contentType: row.content_type,
          size: row.byte_size,
          sha256: row.sha256,
        },
        60,
      );
      return { assetId: row.asset_id, url, expiresInSeconds: 60 };
    },

    /** A loaded file of an imported plan, for a reviewer who did not upload it. */
    async downloadCurriculumPlanFile(
      credential: string,
      input: { operationId: string; importId: string; assetKey: string },
    ) {
      const row = await withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) =>
          requireVisibleResult(
            (
              await sql.query<IntentRow>(
                'SELECT * FROM becomuna_auth.read_curriculum_plan_file($1,$2,$3,$4,$5)',
                [
                  principal.sessionId,
                  principal.digest,
                  input.operationId,
                  input.importId,
                  input.assetKey,
                ],
              )
            ).rows,
          ),
      );
      return {
        assetId: row.id,
        url: link(row),
        expiresInSeconds: 60,
      };
    },

    /** A lesson's file for its staff; never for learners (migration 0294). */
    async downloadCourseStaffFile(
      credential: string,
      lessonId: string,
      assetId: string,
    ) {
      const row = await withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          // Before the migration no lesson has a staff file.
          const available = await hasDatabaseFunction(
            sql,
            'becomuna_auth.read_lesson_staff_file(uuid,text,uuid,uuid)',
          );
          return requireVisibleResult(
            available
              ? (
                  await sql.query<IntentRow>(
                    'SELECT * FROM becomuna_auth.read_lesson_staff_file($1,$2,$3,$4)',
                    [principal.sessionId, principal.digest, lessonId, assetId],
                  )
                ).rows
              : [],
          );
        },
      );
      return {
        assetId: row.id,
        url: requireStorage().createDownload(object(row), 60),
        expiresInSeconds: 60,
      };
    },

    async downloadCurriculumFile(
      credential: string,
      classId: string,
      activityId: string,
      assetId: string,
      selection: RequestSelection,
    ) {
      const row = await withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const result = await sql.query<{
            asset_id: string;
            content_type: string;
            byte_size: number;
            organization_id: string;
            class_organization_id: string;
            operation_id: string;
            sha256: string;
          }>(
            `SELECT * FROM becomuna_auth.read_learner_curriculum_file(
              $1,$2,$3,$4,$5
            )`,
            [
              principal.sessionId,
              principal.digest,
              classId,
              activityId,
              assetId,
            ],
          );
          // Enrollment is the learner authority, not an unrelated staff role.
          // Honor explicit workspace selection without blocking a personal
          // learning journey because of an automatically selected staff workspace.
          const explicitlyScoped =
            selection.organizationId ||
            selection.operationId ||
            selection.siteId;
          return requireVisibleResult(
            result.rows.filter(
              (item) =>
                !explicitlyScoped ||
                classInWorkspace(principal, {
                  organization_id: item.class_organization_id,
                  operation_id: item.operation_id,
                }),
            ),
          );
        },
      );
      const url = requireStorage().createDownload(
        {
          organizationId: row.organization_id,
          assetId: row.asset_id,
          contentType: row.content_type,
          size: row.byte_size,
          sha256: row.sha256,
        },
        60,
        savedFileName(row.content_type),
      );
      return { assetId: row.asset_id, url, expiresInSeconds: 60 };
    },

    downloadStaffAssignmentFile: (
      credential: string,
      classId: string,
      assignmentId: string,
      assetId: string,
    ) =>
      downloadTeachingFile(credential, 'assignment', {
        classId,
        recordId: assignmentId,
        assetId,
      }),

    downloadStaffCurriculumFile: (
      credential: string,
      classId: string,
      activityId: string,
      assetId: string,
    ) =>
      downloadTeachingFile(credential, 'curriculum', {
        classId,
        recordId: activityId,
        assetId,
      }),

    /** The versions of an uploaded document the caller may open. */
    async documentVersions(credential: string, versionId: string) {
      const rows = await documentVersionRows(credential, versionId);
      const [newest] = rows;
      const shown = rows.slice(0, 100);
      return {
        documentId: newest!.document_id,
        title: newest!.title,
        operationId: newest!.operation_id,
        // Only the person who uploaded it reads every version and may add one.
        canAddVersion: newest!.own,
        complete: shown.length === rows.length,
        items: shown.map((row) => ({
          versionId: row.version_id,
          revision: row.revision,
          addedAt: row.added_at.toISOString(),
          fileName: row.file_name,
          contentType: row.content_type,
          size: row.byte_size,
        })),
      };
    },

    async downloadDocumentVersion(credential: string, versionId: string) {
      const rows = await documentVersionRows(credential, versionId);
      const row = requireFound(
        rows.find((item) => item.version_id === versionId.toLowerCase()),
      );
      return {
        assetId: row.file_id,
        url: requireStorage().createDownload(
          {
            organizationId: row.organization_id,
            assetId: row.file_id,
            contentType: row.content_type,
            size: row.byte_size,
            sha256: row.sha256,
          },
          60,
          savedFileName(row.content_type, row.file_name),
        ),
        expiresInSeconds: 60,
      };
    },

    /** The document a new version would join, for the person who may add it. */
    ownUploadedDocument(
      credential: string,
      operationId: string,
      versionId: string,
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperationWorkspace(principal, operationId.toLowerCase());
          const row = requireVisibleResult(
            (
              await sql.query<{
                document_id: string;
                title: string;
                revision: number;
              }>(
                'SELECT * FROM becomuna_auth.read_own_uploaded_document($1,$2,$3,$4)',
                [principal.sessionId, principal.digest, operationId, versionId],
              )
            ).rows,
          );
          return {
            documentId: row.document_id,
            title: row.title,
            revision: row.revision,
          };
        },
      );
    },

    async createDocumentVersion(
      credential: string,
      operationId: string,
      input: {
        uploadId: string;
        documentId?: string;
        title: string;
        expectedRevision: number;
        idempotencyKey: string;
      },
    ) {
      const operation = operationId.toLowerCase();
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperationWorkspace(principal, operation);
          if (
            !/^[A-Za-z0-9._:-]{8,128}$/.test(input.idempotencyKey) ||
            !Number.isSafeInteger(input.expectedRevision) ||
            input.expectedRevision < 0 ||
            input.expectedRevision >= 2147483647 ||
            (!input.documentId && input.expectedRevision !== 0) ||
            !input.title.trim() ||
            input.title.trim().length > 200
          ) {
            throw new ApiError(
              400,
              'invalid_request',
              'Invalid document declaration.',
            );
          }
          const identity = [
            principal.actorPersonId,
            operation,
            input.idempotencyKey,
          ];
          const documentId =
            input.documentId?.toLowerCase() ??
            deterministicId(['uploaded-document', ...identity]);
          const versionParts = ['uploaded-document-version', ...identity];
          const versionId = deterministicId(versionParts);
          const result = await sql.query<{
            document_id: string;
            version_id: string;
            revision: number;
          }>(
            `SELECT document_id, version_id, revision
             FROM becomuna_auth.create_uploaded_document_version(
               $1,$2,$3,$4,$5,$6,$7,$8
             )`,
            [
              principal.sessionId,
              principal.digest,
              operation,
              input.uploadId,
              documentId,
              versionId,
              input.title,
              input.expectedRevision,
            ],
          );
          const version = requireVisibleResult(result.rows);
          return {
            documentId: version.document_id,
            versionId: version.version_id,
            revision: version.revision,
          };
        },
      );
    },

    async status(credential: string, operationId: string, uploadId: string) {
      return receipt(await inspect(credential, operationId, uploadId));
    },
  };
}
