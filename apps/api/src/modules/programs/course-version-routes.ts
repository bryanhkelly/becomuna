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
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import {
  bearerCredential,
  deterministicId,
} from '../../foundation/identity.js';
import { hasDatabaseFunction } from '../../foundation/installed-function.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

/** The next version of a course written by hand (migration 0313). */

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
const tags = ['Programs'];
const versionParams = recordSchemaOf({ courseVersionId: uuidSchema });
const title = { type: 'string', minLength: 1, maxLength: 300 } as const;
const activityKind = {
  type: 'string',
  enum: [
    'reading',
    'video',
    'exercise',
    'discussion',
    'project',
    'practice',
    'other',
  ],
} as const;

/** Why the next version cannot start from this one, as the page names it. */
const blocks: Readonly<Record<string, string>> = {
  'this course comes from an imported plan': 'imported',
  'this course has no code': 'no_code',
  'this course already has a draft': 'draft',
  'this course has a later version': 'later_version',
};

interface OutlineRow {
  title: string;
  revision: number;
  block: string | null;
  units: {
    title: string;
    lessons: {
      lessonId: string;
      title: string;
      activities: { activityId: string; title: string; kind: string }[];
    }[];
  }[];
}

const notYet = () =>
  new ApiError(
    503,
    'unavailable',
    'A new version cannot be started yet. Try again later.',
  );

export function registerCourseVersionRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();

  app.get(
    '/api/v1/curriculum/versions/:courseVersionId/outline',
    {
      schema: {
        operationId: 'getCourseVersionOutline',
        tags,
        summary: 'Read what a course version is made of',
        description:
          'The units, lessons and activities of a course version in order, for its authors, and whether its next version can be started from it. blockedBy says why not: the course was imported from a plan, already has a draft, has a later version, or has no code.',
        security,
        params: versionParams,
        response: {
          200: recordSchemaOf({
            title: { type: 'string' },
            revision: { type: 'integer', minimum: 1 },
            blockedBy: {
              type: 'string',
              nullable: true,
              enum: [...Object.values(blocks), null],
            },
            units: {
              type: 'array',
              items: recordSchemaOf({
                title: { type: 'string' },
                lessons: {
                  type: 'array',
                  items: recordSchemaOf({
                    lessonId: uuidSchema,
                    title: { type: 'string' },
                    activities: {
                      type: 'array',
                      items: recordSchemaOf({
                        activityId: uuidSchema,
                        title: { type: 'string' },
                        kind: { type: 'string' },
                      }),
                    },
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
      const row = await withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          if (
            !(await hasDatabaseFunction(
              sql,
              'becomuna_auth.course_version_outline(uuid)',
            ))
          )
            throw notYet();
          return requireVisibleResult(
            (
              await sql.query<OutlineRow>(
                'SELECT * FROM becomuna_auth.course_version_outline($1)',
                [request.params.courseVersionId],
              )
            ).rows,
          );
        },
      );
      return {
        title: row.title,
        revision: row.revision,
        blockedBy: row.block === null ? null : (blocks[row.block] ?? null),
        units: row.units,
      };
    },
  );

  app.post(
    '/api/v1/curriculum/versions/:courseVersionId/revisions',
    {
      schema: {
        operationId: 'reviseCurriculum',
        tags,
        summary: 'Start the next version of a course written by hand',
        description:
          'Makes a draft from the newest published version. A lesson or activity that names the one it was keeps its guides, instructions, links, files, objectives, planned assignments and quizzes; the sessions planned for each way of delivering the course keep the lessons that stay. Published versions and the classes that use them do not change. An imported course gets its next version from its plan.',
        security,
        params: versionParams,
        body: recordSchemaOf({
          operationId: uuidSchema,
          title,
          units: {
            type: 'array',
            minItems: 1,
            maxItems: 200,
            items: recordSchemaOf({
              title,
              lessons: {
                type: 'array',
                minItems: 1,
                maxItems: 200,
                items: recordSchemaOf(
                  {
                    fromLessonId: uuidSchema,
                    title,
                    activities: {
                      type: 'array',
                      minItems: 1,
                      maxItems: 200,
                      items: recordSchemaOf(
                        {
                          fromActivityId: uuidSchema,
                          title,
                          kind: activityKind,
                        },
                        ['fromActivityId'],
                      ),
                    },
                  },
                  ['fromLessonId'],
                ),
              },
            }),
          },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: recordSchemaOf({
            courseId: uuidSchema,
            courseVersionId: uuidSchema,
            revision: { type: 'integer', minimum: 2 },
            state: { type: 'string' },
            unitCount: { type: 'integer', minimum: 1 },
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { body } = request;
      const source = request.params.courseVersionId.toLowerCase();
      const row = await withCommandAttributionBoundary(
        database,
        bearerCredential(request.headers.authorization),
        false,
        async (sql, principal) => {
          if (
            !(await hasDatabaseFunction(
              sql,
              'becomuna_auth.revise_curriculum(uuid,text,uuid,uuid,uuid,text,jsonb)',
            ))
          )
            throw notYet();
          const id = (...parts: (string | number)[]) =>
            deterministicId([
              'curriculum-revision',
              principal.actorPersonId,
              source,
              body.idempotencyKey,
              ...parts.map(String),
            ]);
          const structure = body.units.map((unit, u) => ({
            id: id('unit', u),
            title: unit.title.trim(),
            lessons: unit.lessons.map((lesson, l) => ({
              id: id('lesson', u, l),
              fromLessonId: lesson.fromLessonId ?? null,
              title: lesson.title.trim(),
              activities: lesson.activities.map((activity, a) => ({
                id: id('activity', u, l, a),
                fromActivityId: activity.fromActivityId ?? null,
                title: activity.title.trim(),
                kind: activity.kind,
              })),
            })),
          }));
          return requireVisibleResult(
            (
              await sql.query<{
                course_id: string;
                course_version_id: string;
                revision: number;
                state: string;
                unit_count: number;
              }>(
                'SELECT * FROM becomuna_auth.revise_curriculum($1,$2,$3,$4,$5,$6,$7)',
                [
                  principal.sessionId,
                  principal.digest,
                  body.operationId,
                  source,
                  id('version'),
                  body.title.trim(),
                  JSON.stringify(structure),
                ],
              )
            ).rows,
          );
        },
      );
      return {
        courseId: row.course_id,
        courseVersionId: row.course_version_id,
        revision: row.revision,
        state: row.state,
        unitCount: row.unit_count,
      };
    },
  );
}
