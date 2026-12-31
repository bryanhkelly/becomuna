import type { FastifyInstance } from 'fastify';
import { withCommandAttributionBoundary } from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import {
  errorSchema,
  instant,
  pageInput,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  projectionCursor,
  readProjectionCursor,
} from '../../foundation/projection-page.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

/**
 * One list of the files a person may already open. The files stay with their
 * records: this names each file, and its record's own route downloads it.
 */

const documentGroups = ['mine', 'shared', 'classes', 'organization'] as const;

/** Which record a file belongs to, and so which route downloads it. */
const documentSources = [
  'application-document',
  'submission',
  'official-record',
  'released-record',
  'credential',
  'material',
  'assignment-file',
  'assignment-attachment',
  'class-material',
  'class-curriculum',
  'student-work',
  'site-document',
  'uploaded-document',
  'issued-credential',
  'course-plan-file',
] as const;

interface MyDocumentRow {
  item_key: string;
  group_code: string;
  source: string;
  title: string;
  file_name: string | null;
  context: string | null;
  content_type: string;
  byte_size: number | null;
  updated_at: Date;
  versions: number | null;
  document_id: string;
  record_id: string;
  person_id: string | null;
  person_name: string | null;
  organization_id: string | null;
  operation_id: string | null;
  deployment_id: string | null;
  class_id: string | null;
  site_id: string | null;
  revision_id: string | null;
  place: string;
}

const findDocuments = (sql: Sql, values: readonly unknown[]) =>
  sql.query<MyDocumentRow>(
    'SELECT * FROM becomuna_auth.find_documents($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [...values],
  );

const nullableId = { ...uuidSchema, nullable: true } as const;
const nullableText = { type: 'string', nullable: true } as const;

const documentProjection = recordSchemaOf({
  key: {
    type: 'string',
    description: 'The same for this file every time it is read.',
  },
  group: { type: 'string', enum: documentGroups },
  source: {
    type: 'string',
    enum: documentSources,
    description:
      'The kind of record the file belongs to. It decides which download route to call.',
  },
  title: { type: 'string' },
  fileName: {
    ...nullableText,
    description: 'The name it was sent with, where one was kept.',
  },
  context: {
    ...nullableText,
    description: 'The class, program, site or issuer it belongs to.',
  },
  contentType: { type: 'string' },
  size: {
    type: 'integer',
    nullable: true,
    description: 'In bytes. Null when the file is made as it is downloaded.',
  },
  updatedAt: { type: 'string', format: 'date-time' },
  versions: {
    type: 'integer',
    nullable: true,
    description:
      'How many versions there are, for work that can be sent again and records that can be issued again. The latest is listed.',
  },
  documentId: {
    ...uuidSchema,
    description: 'The id its download route takes for the file.',
  },
  recordId: {
    ...uuidSchema,
    description:
      'The record it belongs to: the application, assignment, activity, material or launch; the import a course plan’s file was loaded with; otherwise the document itself.',
  },
  personId: {
    ...nullableId,
    description: 'Whose document it is, when it is not the reader’s own.',
  },
  personName: nullableText,
  organizationId: nullableId,
  operationId: nullableId,
  deploymentId: nullableId,
  classId: nullableId,
  siteId: nullableId,
  assetKey: {
    ...nullableText,
    description: 'What a course plan calls the file. Its download takes this.',
  },
  revisionId: {
    ...nullableId,
    description: 'The version of a learner’s work the file was sent with.',
  },
});

export function createMyDocumentsService(database: Database) {
  return {
    list(
      credential: string,
      query: {
        group?: (typeof documentGroups)[number];
        query?: string;
        personId?: string;
        classId?: string;
        limit?: number;
        cursor?: string;
      },
    ) {
      const scope = `documents:${[query.group, query.personId, query.classId].join(':')}`;
      const [afterAt, afterKey] = readProjectionCursor(query.cursor, scope, [
        'requiredTime',
        'key',
      ]);
      const { limit, fetchLimit } = pageInput(
        query.limit ? { limit: query.limit } : {},
      );
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const { rows } = await findDocuments(sql, [
            principal.sessionId,
            principal.digest,
            principal.workspace.operationId,
            query.group ?? null,
            query.query?.trim() || null,
            fetchLimit,
            afterAt,
            afterKey,
            query.personId ?? null,
            query.classId ?? null,
          ]);
          const page = rows.slice(0, limit);
          const last = page.at(-1);
          return {
            items: page.map((row) => ({
              key: row.item_key,
              group: row.group_code,
              source: row.source,
              title: row.title,
              fileName: row.file_name,
              context: row.context,
              contentType: row.content_type,
              size: row.byte_size,
              updatedAt: instant(row.updated_at),
              versions: row.versions,
              documentId: row.document_id,
              recordId: row.record_id,
              personId: row.person_id,
              personName: row.person_name,
              organizationId: row.organization_id,
              operationId: row.operation_id,
              deploymentId: row.deployment_id,
              classId: row.class_id,
              siteId: row.site_id,
              revisionId: row.revision_id,
              // The key ends with it: course-plan-file:<import>:<asset key>.
              assetKey:
                row.source === 'course-plan-file'
                  ? row.item_key.split(':').slice(2).join(':')
                  : null,
            })),
            nextCursor:
              rows.length > limit && last
                ? projectionCursor(scope, [last.place, last.item_key])
                : null,
          };
        },
      );
    },
  };
}

export function registerMyDocumentRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createMyDocumentsService(database);

  app.get(
    '/api/v1/me/documents',
    {
      schema: {
        operationId: 'listMyDocuments',
        tags: ['Files'],
        summary: 'The documents the signed-in person may open',
        description:
          'The person’s own documents, those of a child they are guardian of or released to them, files of the classes they are in or teach, and those of the organization they are working in. Each is listed only while its own download would give it to this person. The certificates staff may open are listed only for one person or class. Newest first. Guardianship and custody papers, and anything from health, safeguarding or support, are never listed.',
        security: [{ bearerAuth: [] }],
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            group: { type: 'string', enum: documentGroups },
            query: {
              type: 'string',
              minLength: 1,
              maxLength: 80,
              description:
                'Words of the title, file name, class, program or person.',
            },
            personId: {
              ...uuidSchema,
              description:
                'Only documents about this person, of those the reader may open. The answer is the same when there are none and when the reader may open none.',
            },
            classId: {
              ...uuidSchema,
              description:
                'Only files of this class, of those the reader may open.',
            },
            limit: { type: 'integer', minimum: 1, maximum: 100 },
            cursor: { type: 'string', minLength: 1, maxLength: 512 },
          },
        },
        response: {
          200: recordSchemaOf({
            items: { type: 'array', items: documentProjection },
            nextCursor: nullableText,
          }),
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.list(
        bearerCredential(request.headers.authorization),
        request.query,
      );
    },
  );
}
