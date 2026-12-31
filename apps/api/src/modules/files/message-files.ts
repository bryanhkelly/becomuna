import type { FastifyInstance } from 'fastify';
import { withCommandAttributionBoundary } from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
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
import { hasDatabaseFunction } from '../../foundation/installed-function.js';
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

/** Files two adults send each other in a private conversation (migration 0315). */

interface FileRow extends PrivateDocumentRow {
  file_name: string;
  scanned_at: Date | null;
  message_id: string | null;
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
const security = [{ bearerAuth: [] }];
const tags = ['Communications'];
const text = { type: 'string' } as const;
const threadParams = recordSchemaOf({ threadId: uuidSchema });
const fileParams = recordSchemaOf({
  threadId: uuidSchema,
  fileId: uuidSchema,
});
/** Shown at once; more files than this and the answer says it is not all. */
const listed = 200;

const installed = (sql: Sql) =>
  hasDatabaseFunction(
    sql,
    'becomuna_auth.list_message_files(uuid,text,uuid,integer)',
  );

export function registerMessageFileRoutes(
  server: FastifyInstance,
  database: Database,
  storage: FileStorage | undefined,
  scanner: FileScanner | undefined,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const files = '/api/v1/me/communication-threads/:threadId/files';
  const run = <Row extends object>(
    authorization: string | undefined,
    readOnly: boolean,
    query: string,
    values: (actorId: string) => unknown[],
  ) =>
    withCommandAttributionBoundary(
      database,
      bearerCredential(authorization),
      readOnly,
      async (sql, principal) => {
        if (!(await installed(sql)))
          throw new ApiError(
            503,
            'unavailable',
            'Files cannot be sent yet. Try again later.',
          );
        return requireVisibleResult(
          (
            await sql.query<Row>(query, [
              principal.sessionId,
              principal.digest,
              ...values(principal.actorPersonId),
            ])
          ).rows,
        );
      },
    );
  const readFile = (
    authorization: string | undefined,
    params: { threadId: string; fileId: string },
  ) =>
    run<FileRow>(
      authorization,
      true,
      'SELECT * FROM becomuna_auth.read_message_file($1,$2,$3,$4)',
      () => [params.threadId, params.fileId],
    );

  app.get(
    files,
    {
      schema: {
        operationId: 'listMessageFiles',
        tags,
        summary: 'List the files of a private conversation',
        description:
          'The files sent in a conversation, newest first, and whether files can be sent in it. Only a private conversation between two people known to be adults takes files, and never one about a child. The files of a hidden message are not listed.',
        security,
        params: threadParams,
        response: {
          200: recordSchemaOf({
            canSend: { type: 'boolean' },
            complete: {
              type: 'boolean',
              description: 'False when there are older files not listed.',
            },
            items: {
              type: 'array',
              items: recordSchemaOf({
                fileId: uuidSchema,
                messageId: uuidSchema,
                name: text,
                contentType: text,
                size: { type: 'integer', minimum: 1 },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return withCommandAttributionBoundary(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql, principal) => {
          if (!(await installed(sql)))
            return { canSend: false, complete: true, items: [] };
          const thread = [
            principal.sessionId,
            principal.digest,
            request.params.threadId,
          ];
          const allowed = await sql.query<{ allowed: boolean }>(
            'SELECT becomuna_auth.message_files_allowed($1,$2,$3) AS allowed',
            thread,
          );
          const { rows } = await sql.query<{
            upload_id: string;
            message_id: string;
            file_name: string;
            content_type: string;
            byte_size: number;
          }>('SELECT * FROM becomuna_auth.list_message_files($1,$2,$3,$4)', [
            ...thread,
            listed + 1,
          ]);
          return {
            canSend: allowed.rows[0]?.allowed === true,
            complete: rows.length <= listed,
            items: rows.slice(0, listed).map((row) => ({
              fileId: row.upload_id,
              messageId: row.message_id,
              name: row.file_name,
              contentType: row.content_type,
              size: row.byte_size,
            })),
          };
        },
      );
    },
  );

  app.post(
    `${files}/uploads`,
    {
      schema: {
        operationId: 'reserveMessageFile',
        tags,
        summary: 'Start a file for a message',
        description:
          'Starts one file for a message in a private conversation between two adults. Nobody else sees it until the message is sent with it.',
        security,
        params: threadParams,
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
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const provider = requireStorage(storage);
      const { threadId } = request.params;
      const { body } = request;
      const row = await run<PrivateDocumentRow>(
        request.headers.authorization,
        false,
        `SELECT id AS upload_id, organization_id, content_type, byte_size, sha256, state, expires_at
         FROM becomuna_auth.reserve_message_file($1,$2,$3,$4,$5,$6,$7,$8)`,
        (actorId) => [
          threadId,
          deterministicId([
            'message-file',
            actorId,
            threadId.toLowerCase(),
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
        operationId: 'finishMessageFile',
        tags,
        summary: 'Check an uploaded message file',
        description:
          'Checks the uploaded bytes and scans them. The file can be sent after this.',
        security,
        params: fileParams,
        response: {
          200: recordSchemaOf({ fileId: uuidSchema, name: text }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { authorization } = request.headers;
      const { threadId, fileId } = request.params;
      const row = await readFile(authorization, request.params);
      if (!row.scanned_at) {
        const clearance = await clearUpload(storage, scanner, row);
        await run(
          authorization,
          false,
          'SELECT * FROM becomuna_auth.finish_message_file($1,$2,$3,$4,$5,$6,$7)',
          () => [
            threadId,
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
        operationId: 'downloadMessageFile',
        tags,
        summary: 'Open a file sent in a conversation',
        description:
          'A short-lived link to one file, for the two people in the conversation, until its message is hidden.',
        security,
        params: fileParams,
        response: {
          200: recordSchemaOf({
            name: text,
            contentType: text,
            url: text,
            expiresInSeconds: { type: 'integer', minimum: 1 },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const row = await readFile(request.headers.authorization, request.params);
      const provider = requireStorage(storage);
      if (!row.message_id)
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
}
