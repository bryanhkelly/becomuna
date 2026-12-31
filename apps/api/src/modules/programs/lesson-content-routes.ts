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
import { activityLinkMaximum, activityLinkPattern } from './curriculum-plan.js';
import {
  hasCourseDetails,
  hasLessonDetails,
  hasLessonStaffContent,
  writeLessonFacilitatorGuide,
} from './lesson-details.js';

/** What a lesson says: instructions learners read, and guides and files for staff. */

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
const nullableMinutes = {
  type: 'integer',
  minimum: 1,
  nullable: true,
} as const;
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
  link?: string | null;
  objectives?: string[] | null;
}
interface StaffFile {
  assetId: string;
  title: string;
  kind: string;
  contentType: string;
}
interface StaffContentRow {
  lesson_id: string;
  facilitator_guide: string | null;
  staff_files: StaffFile[];
}
interface PlannedDelivery {
  mode: string;
  minutes?: number | null;
  sessions: {
    title: string;
    minutes: number;
    place?: 'online' | 'room' | null;
    lessonIds: string[];
  }[];
}
interface CourseAbout {
  language: string;
  description: string | null;
  audience: string | null;
  prerequisites: string | null;
  minutes: number | null;
  recommendedCredits: string | null;
  aiAssisted: boolean | null;
  optionalLessonIds: string[];
}
const nothingSaid: CourseAbout = {
  language: 'en',
  description: null,
  audience: null,
  prerequisites: null,
  minutes: null,
  recommendedCredits: null,
  aiAssisted: null,
  optionalLessonIds: [],
};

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
          'What a course version says about itself and its lessons with their instructions, links, guides and staff files, and, when the course was imported from a plan, the objectives of each lesson and the sessions planned for each way of delivering the course. For its authors and for current staff of a class that uses it. Language is a tag such as en or es. A lesson that is not required may be left out by a class. Learners never receive the guides, staff files, objectives or session plans.',
        security,
        params: recordSchemaOf({ courseVersionId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            editable: { type: 'boolean' },
            course: recordSchemaOf({
              language: { type: 'string' },
              description: nullableText,
              audience: nullableText,
              prerequisites: nullableText,
              minutes: nullableMinutes,
              recommendedCredits: nullableText,
              aiAssisted: { type: 'boolean', nullable: true },
            }),
            deliveryPlans: {
              type: 'array',
              items: recordSchemaOf({
                mode: { type: 'string' },
                minutes: nullableMinutes,
                sessions: {
                  type: 'array',
                  items: recordSchemaOf({
                    title: { type: 'string' },
                    minutes: { type: 'integer', minimum: 1 },
                    place: {
                      type: 'string',
                      enum: ['online', 'room', null],
                      nullable: true,
                    },
                    lessonIds: { type: 'array', items: uuidSchema },
                  }),
                },
              }),
            },
            items: {
              type: 'array',
              items: recordSchemaOf({
                lessonId: uuidSchema,
                unitTitle: { type: 'string' },
                title: { type: 'string' },
                required: { type: 'boolean' },
                objectives: { type: 'array', items: { type: 'string' } },
                teacherGuide: nullableText,
                facilitatorGuide: nullableText,
                staffFiles: {
                  type: 'array',
                  items: recordSchemaOf({
                    assetId: uuidSchema,
                    title: { type: 'string' },
                    kind: { type: 'string' },
                    contentType: { type: 'string' },
                  }),
                },
                revision: nullableText,
                activities: {
                  type: 'array',
                  items: recordSchemaOf({
                    activityId: uuidSchema,
                    title: { type: 'string' },
                    kind: { type: 'string' },
                    instructions: nullableText,
                    link: nullableText,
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
      const { rows, deliveryPlans, staffContent, about } = await withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          const version = [request.params.courseVersionId];
          // Migration 0294 follows the release that reads it.
          const staffContent = (await hasLessonStaffContent(sql))
            ? (
                await sql.query<StaffContentRow>(
                  'SELECT * FROM becomuna_auth.course_lesson_staff_content($1)',
                  version,
                )
              ).rows
            : [];
          // Migration 0295 follows the release that reads it.
          const about = (await hasCourseDetails(sql))
            ? ((
                await sql.query<{ about: CourseAbout | null }>(
                  'SELECT becomuna_auth.course_version_about($1) AS about',
                  version,
                )
              ).rows[0]?.about ?? nothingSaid)
            : nothingSaid;
          // Migration 0283 follows the release that reads it.
          if (await hasLessonDetails(sql)) {
            const { rows } = await sql.query<ContentRow>(
              'SELECT * FROM becomuna_auth.course_lesson_details($1)',
              version,
            );
            const planned = await sql.query<{ plans: PlannedDelivery[] }>(
              'SELECT becomuna_auth.course_delivery_plans($1) AS plans',
              version,
            );
            return {
              rows,
              deliveryPlans: planned.rows[0]?.plans ?? [],
              staffContent,
              about,
            };
          }
          const { rows } = await sql.query<ContentRow>(
            'SELECT * FROM becomuna_auth.course_lesson_content_with_revision($1)',
            version,
          );
          return { rows, deliveryPlans: [], staffContent, about };
        },
      );
      if (!rows.length)
        throw new ApiError(404, 'not_found', 'The resource was not found.');
      const forStaff = new Map(staffContent.map((row) => [row.lesson_id, row]));
      const lessons = new Map<
        string,
        {
          lessonId: string;
          unitTitle: string;
          title: string;
          required: boolean;
          objectives: string[];
          teacherGuide: string | null;
          facilitatorGuide: string | null;
          staffFiles: StaffFile[];
          revision: string | null;
          activities: {
            activityId: string;
            title: string;
            kind: string;
            instructions: string | null;
            link: string | null;
          }[];
        }
      >();
      for (const row of rows) {
        const lesson = lessons.get(row.lesson_id) ?? {
          lessonId: row.lesson_id,
          unitTitle: row.unit_title,
          title: row.lesson_title,
          required: !about.optionalLessonIds.includes(row.lesson_id),
          objectives: row.objectives ?? [],
          teacherGuide: row.teacher_guide,
          facilitatorGuide:
            forStaff.get(row.lesson_id)?.facilitator_guide ?? null,
          staffFiles: forStaff.get(row.lesson_id)?.staff_files ?? [],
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
            link: row.link ?? null,
          });
      }
      const { optionalLessonIds, ...course } = about;
      return {
        editable: rows[0]?.editable === true,
        course,
        deliveryPlans: deliveryPlans.map((delivery) => ({
          mode: delivery.mode,
          minutes: delivery.minutes ?? null,
          sessions: delivery.sessions.map((session) => ({
            ...session,
            place: session.place ?? null,
          })),
        })),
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
          'Saves the instructions and links of the named activities and the guides of one lesson, while its course version is a draft nobody has approved. Empty text removes it; a link or facilitator guide left out stays as it is.',
        security,
        params: recordSchemaOf({ lessonId: uuidSchema }),
        body: recordSchemaOf(
          {
            teacherGuide: longText,
            facilitatorGuide: longText,
            expectedRevision: {
              type: 'string',
              nullable: true,
              pattern: '^[a-f0-9]{32}$',
            },
            activities: {
              type: 'array',
              maxItems: 200,
              items: recordSchemaOf(
                {
                  activityId: uuidSchema,
                  instructions: longText,
                  link: {
                    type: 'string',
                    nullable: true,
                    maxLength: activityLinkMaximum,
                    pattern: activityLinkPattern,
                  },
                },
                ['link'],
              ),
            },
          },
          ['facilitatorGuide'],
        ),
        response: { 200: recordSchemaOf({ lessonId: uuidSchema }), ...errors },
      },
    },
    async (request) => {
      const { lessonId } = request.params;
      const { teacherGuide, facilitatorGuide, activities, expectedRevision } =
        request.body;
      await withCommandAttributionBoundary(
        database,
        bearerCredential(request.headers.authorization),
        false,
        async (sql, principal) => {
          const staffContent = await hasLessonStaffContent(sql);
          if (facilitatorGuide && !staffContent) {
            throw new ApiError(
              503,
              'unavailable',
              'Facilitator guides cannot be saved yet. Try again later.',
            );
          }
          const args = [
            principal.sessionId,
            principal.digest,
            lessonId,
            teacherGuide,
            activities.map((item) => item.activityId),
            activities.map((item) => item.instructions),
          ];
          if (await hasLessonDetails(sql)) {
            await sql.query(
              'SELECT becomuna_auth.write_lesson_details($1,$2,$3,$4,$5,$6,$7,$8)',
              [
                ...args,
                // Unknown keeps the link; empty removes it.
                activities.map((item) =>
                  item.link === undefined ? null : (item.link ?? ''),
                ),
                expectedRevision,
              ],
            );
            if (staffContent && facilitatorGuide !== undefined) {
              await writeLessonFacilitatorGuide(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                lessonId,
                guide: facilitatorGuide,
              });
            }
            return;
          }
          if (activities.some((item) => item.link)) {
            throw new ApiError(
              503,
              'unavailable',
              'Links cannot be saved yet. Try again later.',
            );
          }
          await sql.query(
            'SELECT becomuna_auth.write_lesson_content_checked($1,$2,$3,$4,$5,$6,$7)',
            [...args, expectedRevision],
          );
        },
      );
      return { lessonId };
    },
  );
}
