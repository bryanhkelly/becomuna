import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  requireMutationReceipt,
  requireVisibleResult,
} from '../../foundation/errors.js';
import {
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema as idempotency,
  pageInput,
  pageOf,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import {
  bearerCredential,
  deterministicId,
} from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { createTeacherWork } from './teacher-work.js';

/**
 * Plans a teacher writes for a session, uses again in any class of the
 * organization, and notes about how each session went.
 */

const text = { type: 'string' } as const;
const flag = { type: 'boolean' } as const;
const count = { type: 'integer', minimum: 0 } as const;
const moment = { type: 'string', format: 'date-time' } as const;
const minutes = {
  type: 'integer',
  minimum: 1,
  maximum: 1440,
  nullable: true,
} as const;
const long = { type: 'string', maxLength: 10000 } as const;

const written = {
  title: { type: 'string', minLength: 1, maxLength: 200, pattern: '\\S' },
  minutes,
  goals: long,
  steps: { ...long, description: 'What happens, in order.' },
  materials: long,
  support: {
    ...long,
    description: 'What to do for learners who need more help.',
  },
  stretch: { ...long, description: 'What to do for learners ready for more.' },
  shared: {
    ...flag,
    description: 'Teachers of the organization can read it and copy it.',
  },
} as const;
type Written = {
  title: string;
  minutes: number | null;
  goals: string;
  steps: string;
  materials: string;
  support: string;
  stretch: string;
  shared: boolean;
};
const writtenNames = [
  'title',
  'minutes',
  'goals',
  'steps',
  'materials',
  'support',
  'stretch',
  'shared',
] as const;

const lessonPlan = recordSchemaOf({
  lessonPlanId: uuidSchema,
  title: text,
  minutes: { type: 'integer', nullable: true },
  goals: text,
  steps: text,
  materials: text,
  support: text,
  stretch: text,
  shared: flag,
  revision: count,
  updatedAt: moment,
  removed: {
    ...flag,
    description: 'Taken out of the library; a session of this class uses it.',
  },
  mine: flag,
  authorName: text,
  sessionCount: count,
});

const readErrors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
} as const;
const commandErrors = {
  ...readErrors,
  409: errorSchema,
  422: errorSchema,
} as const;
const shared = { tags: ['Learning'], security: [{ bearerAuth: [] }] };

function params<const K extends string>(...names: K[]) {
  return {
    type: 'object',
    additionalProperties: false,
    required: names,
    properties: Object.fromEntries(
      names.map((name) => [name, uuidSchema]),
    ) as Record<K, typeof uuidSchema>,
  } as const;
}

export function registerLessonPlanRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const { asTeacher, teacherCommand } = createTeacherWork(database);

  function save(
    credential: string,
    classId: string,
    lessonPlanId: string | { idempotencyKey: string },
    expectedRevision: number,
    body: Written,
  ) {
    return teacherCommand(credential, classId, async (sql, principal) => {
      const id =
        typeof lessonPlanId === 'string'
          ? lessonPlanId
          : deterministicId([
              'lesson-plan',
              principal.actorPersonId,
              lessonPlanId.idempotencyKey,
            ]);
      const saved = await sql.query<{ revision: number }>(
        `SELECT becomuna_auth.save_lesson_plan(
           $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) AS revision`,
        [
          principal.sessionId,
          principal.digest,
          classId,
          id,
          expectedRevision,
          body.title,
          body.minutes,
          body.goals,
          body.steps,
          body.materials,
          body.support,
          body.stretch,
          body.shared,
        ],
      );
      return {
        lessonPlanId: id,
        revision: requireVisibleResult(saved.rows).revision,
      };
    });
  }

  app.get(
    '/api/v1/classes/:classId/lesson-plans',
    {
      schema: {
        operationId: 'listClassLessonPlans',
        summary: 'Lesson plans you can use in a class you teach',
        description:
          'Your own plans at this organization, plans its teachers share, and plans this class already uses.',
        ...shared,
        params: params('classId'),
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(lessonPlan), ...readErrors },
      },
    },
    async (request) => {
      const { classId } = request.params;
      const { limit, fetchLimit, after } = pageInput(request.query);
      return asTeacher(
        bearerCredential(request.headers.authorization),
        classId,
        async (sql) => {
          const rows = await sql.query<
            Written & {
              id: string;
              revision: number;
              updated_at: Date;
              removed: boolean;
              mine: boolean;
              owner_name: string;
              use_count: number;
            }
          >('SELECT * FROM becomuna_auth.class_lesson_plans($1, $2, $3)', [
            classId,
            fetchLimit,
            after,
          ]);
          const page = pageOf(rows.rows, limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              lessonPlanId: row.id,
              title: row.title,
              minutes: row.minutes,
              goals: row.goals,
              steps: row.steps,
              materials: row.materials,
              support: row.support,
              stretch: row.stretch,
              shared: row.shared,
              revision: row.revision,
              updatedAt: row.updated_at.toISOString(),
              removed: row.removed,
              mine: row.mine,
              authorName: row.owner_name,
              sessionCount: row.use_count,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
  );

  app.post(
    '/api/v1/classes/:classId/lesson-plans',
    {
      schema: {
        operationId: 'createLessonPlan',
        summary: 'Write a lesson plan',
        ...shared,
        params: params('classId'),
        body: {
          type: 'object',
          additionalProperties: false,
          required: [...writtenNames, 'idempotencyKey'],
          properties: { ...written, idempotencyKey: idempotency },
        },
        response: {
          200: recordSchemaOf({ lessonPlanId: uuidSchema, revision: count }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      save(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        { idempotencyKey: request.body.idempotencyKey },
        0,
        request.body,
      ),
  );

  app.put(
    '/api/v1/classes/:classId/lesson-plans/:lessonPlanId',
    {
      schema: {
        operationId: 'updateLessonPlan',
        summary: 'Change a lesson plan you wrote',
        description: 'Every session that uses the plan shows the change.',
        ...shared,
        params: params('classId', 'lessonPlanId'),
        body: {
          type: 'object',
          additionalProperties: false,
          required: [...writtenNames, 'expectedRevision'],
          properties: {
            ...written,
            expectedRevision: { type: 'integer', minimum: 1 },
          },
        },
        response: {
          200: recordSchemaOf({ lessonPlanId: uuidSchema, revision: count }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      save(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.params.lessonPlanId,
        request.body.expectedRevision,
        request.body,
      ),
  );

  app.delete(
    '/api/v1/classes/:classId/lesson-plans/:lessonPlanId',
    {
      schema: {
        operationId: 'removeLessonPlan',
        summary: 'Take a lesson plan you wrote out of the library',
        description: 'Sessions that use it keep it.',
        ...shared,
        params: params('classId', 'lessonPlanId'),
        response: {
          200: recordSchemaOf({ lessonPlanId: uuidSchema }),
          ...commandErrors,
        },
      },
    },
    async (request) => {
      const { classId, lessonPlanId } = request.params;
      return teacherCommand(
        bearerCredential(request.headers.authorization),
        classId,
        async (sql, principal) => {
          const removed = await sql.query<{ id: string }>(
            'SELECT becomuna_auth.remove_lesson_plan($1, $2, $3, $4) AS id',
            [principal.sessionId, principal.digest, classId, lessonPlanId],
          );
          requireMutationReceipt(removed.rows[0]?.id, lessonPlanId);
          return { lessonPlanId };
        },
      );
    },
  );

  app.get(
    '/api/v1/classes/:classId/session-plans',
    {
      schema: {
        operationId: 'listClassSessionPlans',
        summary: 'The sessions of a class with their lesson plans',
        ...shared,
        params: params('classId'),
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              occurrenceId: uuidSchema,
              title: { type: 'string', nullable: true },
              state: text,
              startsAt: moment,
              endsAt: moment,
              timezone: text,
              lessonPlanId: { ...uuidSchema, nullable: true },
              reflection: { type: 'string', nullable: true },
            }),
          ),
          ...readErrors,
        },
      },
    },
    async (request) => {
      const { classId } = request.params;
      const { limit, fetchLimit, after } = pageInput(request.query);
      return asTeacher(
        bearerCredential(request.headers.authorization),
        classId,
        async (sql) => {
          const rows = await sql.query<{
            occurrence_id: string;
            title: string | null;
            state: string;
            starts_at: Date;
            ends_at: Date;
            timezone: string;
            lesson_plan_id: string | null;
            reflection: string | null;
          }>('SELECT * FROM becomuna_auth.class_session_plans($1, $2, $3)', [
            classId,
            fetchLimit,
            after,
          ]);
          const page = pageOf(rows.rows, limit, (row) => row.occurrence_id);
          return {
            items: page.items.map((row) => ({
              occurrenceId: row.occurrence_id,
              title: row.title,
              state: row.state,
              startsAt: row.starts_at.toISOString(),
              endsAt: row.ends_at.toISOString(),
              timezone: row.timezone,
              lessonPlanId: row.lesson_plan_id,
              reflection: row.reflection,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
  );

  app.put(
    '/api/v1/classes/:classId/sessions/:occurrenceId/lesson-plan',
    {
      schema: {
        operationId: 'setClassSessionPlan',
        summary: 'Choose the plan for a session, or note how it went',
        description: 'What is left out stays as it is.',
        ...shared,
        params: params('classId', 'occurrenceId'),
        body: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          properties: {
            lessonPlanId: { ...uuidSchema, nullable: true },
            reflection: { type: 'string', maxLength: 4000, nullable: true },
          },
        },
        response: {
          200: recordSchemaOf({ occurrenceId: uuidSchema }),
          ...commandErrors,
        },
      },
    },
    async (request) => {
      const { classId, occurrenceId } = request.params;
      const { lessonPlanId, reflection } = request.body;
      return teacherCommand(
        bearerCredential(request.headers.authorization),
        classId,
        async (sql, principal) => {
          const saved = await sql.query<{ id: string }>(
            `SELECT becomuna_auth.set_class_session_plan(
               $1, $2, $3, $4, $5, $6, $7, $8) AS id`,
            [
              principal.sessionId,
              principal.digest,
              classId,
              occurrenceId,
              lessonPlanId !== undefined,
              lessonPlanId ?? null,
              reflection !== undefined,
              reflection ?? null,
            ],
          );
          requireMutationReceipt(saved.rows[0]?.id, occurrenceId);
          return { occurrenceId };
        },
      );
    },
  );
}
