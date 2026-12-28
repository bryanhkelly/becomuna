import type { FastifyInstance } from 'fastify';
import {
  withCommandAttributionBoundary,
  withSessionSql,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import {
  errorSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

/** What a lesson says: instructions learners read and a guide for teachers. */

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;
const security = [{ bearerAuth: [] }];
const nullableText = { type: 'string', nullable: true } as const;
const longText = { type: 'string', maxLength: 20000, nullable: true } as const;

interface ContentRow {
  unit_title: string;
  lesson_id: string;
  lesson_title: string;
  teacher_guide: string | null;
  activity_id: string | null;
  activity_title: string;
  activity_kind: string;
  instructions: string | null;
  editable: boolean;
  revision?: string;
}

export function registerLessonContentRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();

  app.get(
    '/api/v1/curriculum/versions/:courseVersionId/lessons',
    {
      schema: {
        operationId: 'listCourseLessonContent',
        tags: ['Programs'],
        description:
          'The lessons of a course version with their instructions and teacher guides. For its authors and for current staff of a class that uses it. Learners never receive the guides.',
        security,
        params: recordSchemaOf({ courseVersionId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            editable: { type: 'boolean' },
            items: {
              type: 'array',
              items: recordSchemaOf({
                lessonId: uuidSchema,
                unitTitle: { type: 'string' },
                title: { type: 'string' },
                teacherGuide: nullableText,
                revision: nullableText,
                activities: {
                  type: 'array',
                  items: recordSchemaOf({
                    activityId: uuidSchema,
                    title: { type: 'string' },
                    kind: { type: 'string' },
                    instructions: nullableText,
                  }),
                },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { rows } = await withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          const checked = (
            await sql.query<{ available: boolean }>(
              "SELECT to_regprocedure('becomuna_auth.course_lesson_content_with_revision(uuid)') IS NOT NULL AS available",
            )
          ).rows[0]?.available;
          return sql.query<ContentRow>(
            checked
              ? 'SELECT * FROM becomuna_auth.course_lesson_content_with_revision($1)'
              : 'SELECT * FROM becomuna_auth.course_lesson_content($1)',
            [request.params.courseVersionId],
          );
        },
      );
      if (!rows.length)
        throw new ApiError(404, 'not_found', 'The resource was not found.');
      const lessons = new Map<
        string,
        {
          lessonId: string;
          unitTitle: string;
          title: string;
          teacherGuide: string | null;
          revision: string | null;
          activities: {
            activityId: string;
            title: string;
            kind: string;
            instructions: string | null;
          }[];
        }
      >();
      for (const row of rows) {
        const lesson = lessons.get(row.lesson_id) ?? {
          lessonId: row.lesson_id,
          unitTitle: row.unit_title,
          title: row.lesson_title,
          teacherGuide: row.teacher_guide,
          revision: row.revision ?? null,
          activities: [],
        };
        lessons.set(row.lesson_id, lesson);
        if (row.activity_id)
          lesson.activities.push({
            activityId: row.activity_id,
            title: row.activity_title,
            kind: row.activity_kind,
            instructions: row.instructions,
          });
      }
      return {
        editable: rows[0]?.editable === true,
        items: [...lessons.values()],
      };
    },
  );

  app.put(
    '/api/v1/curriculum/lessons/:lessonId/content',
    {
      schema: {
        operationId: 'writeLessonContent',
        tags: ['Programs'],
        description:
          'Saves the instructions of the named activities and the teacher guide of one lesson, while its course version is a draft nobody has approved. Empty text removes it.',
        security,
        params: recordSchemaOf({ lessonId: uuidSchema }),
        body: recordSchemaOf({
          teacherGuide: longText,
          expectedRevision: {
            type: 'string',
            nullable: true,
            pattern: '^[a-f0-9]{32}$',
          },
          activities: {
            type: 'array',
            maxItems: 200,
            items: recordSchemaOf({
              activityId: uuidSchema,
              instructions: longText,
            }),
          },
        }),
        response: { 200: recordSchemaOf({ lessonId: uuidSchema }), ...errors },
      },
    },
    async (request) => {
      const { lessonId } = request.params;
      const { teacherGuide, activities, expectedRevision } = request.body;
      await withCommandAttributionBoundary(
        database,
        bearerCredential(request.headers.authorization),
        false,
        async (sql, principal) => {
          const checked = (
            await sql.query<{ available: boolean }>(
              "SELECT to_regprocedure('becomuna_auth.write_lesson_content_checked(uuid,text,uuid,text,uuid[],text[],text)') IS NOT NULL AS available",
            )
          ).rows[0]?.available;
          const args = [
            principal.sessionId,
            principal.digest,
            lessonId,
            teacherGuide,
            activities.map((item) => item.activityId),
            activities.map((item) => item.instructions),
          ];
          return sql.query(
            checked
              ? 'SELECT becomuna_auth.write_lesson_content_checked($1,$2,$3,$4,$5,$6,$7)'
              : 'SELECT becomuna_auth.write_lesson_content($1,$2,$3,$4,$5,$6)',
            checked ? [...args, expectedRevision] : args,
          );
        },
      );
      return { lessonId };
    },
  );
}
