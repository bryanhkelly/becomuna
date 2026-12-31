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
  instant,
  numericText,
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
 * How the learners of a class are doing, what a teacher did to follow up, and
 * what they do differently for one learner. For the class's own teachers.
 */

const text = { type: 'string' } as const;
const nullableText = { type: 'string', nullable: true } as const;
const count = { type: 'integer', minimum: 0 } as const;
const nullableCount = { ...count, nullable: true } as const;
const flag = { type: 'boolean' } as const;
const moment = { type: 'string', format: 'date-time' } as const;
const nullableMoment = { ...moment, nullable: true } as const;
const nullableDay = { type: 'string', format: 'date', nullable: true } as const;
const kind = {
  type: 'string',
  enum: ['message', 'call', 'conversation', 'meeting', 'note'],
} as const;
const adjustment = {
  type: 'string',
  enum: [
    'quiet_space',
    'breaks',
    'read_aloud',
    'large_print',
    'captions',
    'written_instructions',
    'shared_notes',
    'spoken_answers',
    'assistive_technology',
  ],
} as const;
type Kind = (typeof kind.enum)[number];
type Adjustment = (typeof adjustment.enum)[number];
type Need = 'due' | 'past_due' | 'missing' | 'returned' | 'reopened';

const learnerProgress = recordSchemaOf({
  classEnrollmentId: uuidSchema,
  personId: uuidSchema,
  givenName: text,
  familyName: text,
  startsAt: moment,
  openWork: {
    type: 'array',
    description:
      'The first assignments still to hand in, late ones first, by the rule of My Learning. Work without a due date is not here.',
    items: recordSchemaOf({
      assignmentId: uuidSchema,
      evaluationId: { ...uuidSchema, nullable: true },
      title: text,
      need: {
        type: 'string',
        enum: ['due', 'past_due', 'missing', 'returned', 'reopened'],
      },
      overdue: flag,
      dueAt: nullableMoment,
    }),
  },
  openCount: count,
  overdueCount: count,
  toMarkCount: count,
  gradePercentage: nullableText,
  gradeLabel: nullableText,
  activityCount: {
    ...nullableCount,
    description:
      'Null when the learner’s record is not open to you; so are the lessons finished.',
  },
  completedActivityCount: nullableCount,
  nextActivity: {
    ...recordSchemaOf({
      activityId: uuidSchema,
      title: text,
      lessonTitle: text,
    }),
    nullable: true,
  },
  recordedSessions: {
    ...nullableCount,
    description:
      'Sessions with attendance recorded. Null when attendance is not open to you.',
  },
  missedSessions: nullableCount,
  missed: {
    type: 'array',
    items: recordSchemaOf({
      occurrenceId: uuidSchema,
      title: nullableText,
      startsAt: moment,
    }),
  },
  lastActiveAt: {
    ...nullableMoment,
    description:
      'When they last handed work in, came to a session or finished a lesson activity.',
  },
  extraDays: count,
  adjustments: { type: 'array', items: adjustment },
  adjustmentRevision: count,
  lastFollowUpAt: nullableMoment,
  checkOn: nullableDay,
  checkDue: flag,
});

interface ProgressRow {
  class_enrollment_id: string;
  person_id: string;
  given_name: string;
  family_name: string;
  starts_at: Date;
  open_work: {
    assignmentId: string;
    evaluationId: string | null;
    title: string;
    need: Need;
    overdue: boolean;
    dueAt: string | null;
  }[];
  open_count: number;
  overdue_count: number;
  to_mark_count: number;
  grade_percentage: string | null;
  grade_label: string | null;
  activity_count: number | null;
  completed_activity_count: number | null;
  next_activity: {
    activityId: string;
    title: string;
    lessonTitle: string;
  } | null;
  recorded_sessions: number | null;
  missed_sessions: number | null;
  missed: { occurrenceId: string; title: string | null; startsAt: string }[];
  last_active_at: Date | null;
  extra_days: number;
  adjustments: Adjustment[];
  adjustment_revision: number;
  last_follow_up_at: Date | null;
  check_on: string | null;
  check_due: boolean;
}

const at = (value: string) => new Date(value).toISOString();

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
const learnerParams = {
  type: 'object',
  additionalProperties: false,
  required: ['classId', 'classEnrollmentId'],
  properties: { classId: uuidSchema, classEnrollmentId: uuidSchema },
} as const;

export function registerClassFollowUpRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const { asTeacher, teacherCommand } = createTeacherWork(database);

  app.get(
    '/api/v1/classes/:classId/learner-progress',
    {
      schema: {
        operationId: 'listClassLearnerProgress',
        summary: 'How each learner of the class is doing, for its teachers',
        ...shared,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(learnerProgress),
          ...readErrors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const { classId } = request.params;
      const { limit, fetchLimit, after } = pageInput(request.query);
      return asTeacher(
        bearerCredential(request.headers.authorization),
        classId,
        async (sql) => {
          const rows = await sql.query<ProgressRow>(
            `SELECT p.*, p.check_on::text AS check_on
             FROM becomuna_auth.class_learner_progress($1, $2, $3) p`,
            [classId, fetchLimit, after],
          );
          const page = pageOf(
            rows.rows,
            limit,
            (row) => row.class_enrollment_id,
          );
          return {
            items: page.items.map((row) => ({
              classEnrollmentId: row.class_enrollment_id,
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              startsAt: row.starts_at.toISOString(),
              openWork: row.open_work.map((item) => ({
                ...item,
                dueAt: item.dueAt && at(item.dueAt),
              })),
              openCount: row.open_count,
              overdueCount: row.overdue_count,
              toMarkCount: row.to_mark_count,
              gradePercentage:
                row.grade_percentage && numericText(row.grade_percentage),
              gradeLabel: row.grade_label,
              activityCount: row.activity_count,
              completedActivityCount: row.completed_activity_count,
              nextActivity: row.next_activity,
              recordedSessions: row.recorded_sessions,
              missedSessions: row.missed_sessions,
              missed: row.missed.map((item) => ({
                ...item,
                startsAt: at(item.startsAt),
              })),
              lastActiveAt: instant(row.last_active_at),
              extraDays: row.extra_days,
              adjustments: row.adjustments,
              adjustmentRevision: row.adjustment_revision,
              lastFollowUpAt: instant(row.last_follow_up_at),
              checkOn: row.check_on,
              checkDue: row.check_due,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
  );

  app.get(
    '/api/v1/classes/:classId/learners/:classEnrollmentId/follow-ups',
    {
      schema: {
        operationId: 'listClassFollowUps',
        summary: 'What the class’s teachers did to follow up with a learner',
        ...shared,
        params: learnerParams,
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              id: uuidSchema,
              createdAt: moment,
              kind,
              note: text,
              authorName: text,
              checkOn: nullableDay,
              closedAt: nullableMoment,
            }),
          ),
          ...readErrors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const { classId, classEnrollmentId } = request.params;
      const { limit, fetchLimit, after } = pageInput(request.query);
      return asTeacher(
        bearerCredential(request.headers.authorization),
        classId,
        async (sql) => {
          const rows = await sql.query<{
            id: string;
            created_at: Date;
            kind: Kind;
            note: string;
            author_name: string;
            check_on: string | null;
            closed_at: Date | null;
          }>(
            `SELECT id, created_at, kind, note, author_name, check_on::text, closed_at
             FROM becomuna_auth.class_follow_up_history($1, $2, $3, $4)`,
            [classId, classEnrollmentId, fetchLimit, after],
          );
          const page = pageOf(rows.rows, limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              createdAt: row.created_at.toISOString(),
              kind: row.kind,
              note: row.note,
              authorName: row.author_name,
              checkOn: row.check_on,
              closedAt: instant(row.closed_at),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
  );

  app.post(
    '/api/v1/classes/:classId/learners/:classEnrollmentId/follow-ups',
    {
      schema: {
        operationId: 'recordClassFollowUp',
        summary: 'Write down how you followed up with a learner',
        description:
          'For the teachers of the class. It settles any earlier day to look again.',
        ...shared,
        params: learnerParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'note', 'idempotencyKey'],
          properties: {
            kind,
            note: { type: 'string', minLength: 1, maxLength: 2000 },
            checkOn: {
              type: 'string',
              format: 'date',
              description: 'A day to look again, by the school’s calendar.',
            },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({ followUpId: uuidSchema }),
          ...commandErrors,
        },
      },
    },
    async (request) => {
      const { classId, classEnrollmentId } = request.params;
      const { body } = request;
      return teacherCommand(
        bearerCredential(request.headers.authorization),
        classId,
        async (sql, principal) => {
          const followUpId = deterministicId([
            'class-follow-up',
            principal.actorPersonId,
            classEnrollmentId,
            body.idempotencyKey,
          ]);
          const written = await sql.query<{ id: string }>(
            `SELECT becomuna_auth.record_class_follow_up(
               $1, $2, $3, $4, $5, $6, $7, $8::date) AS id`,
            [
              principal.sessionId,
              principal.digest,
              classId,
              classEnrollmentId,
              followUpId,
              body.kind,
              body.note,
              body.checkOn ?? null,
            ],
          );
          requireMutationReceipt(written.rows[0]?.id, followUpId);
          return { followUpId };
        },
      );
    },
  );

  app.put(
    '/api/v1/classes/:classId/learners/:classEnrollmentId/adjustments',
    {
      schema: {
        operationId: 'setClassLearningAdjustment',
        summary: 'Choose what to do differently for a learner of the class',
        description:
          'Extra days give the learner a later date for every assignment that is still open or published from now on. Dates already given stay. There is no place for a reason.',
        ...shared,
        params: learnerParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['expectedRevision', 'extraDays', 'adjustments'],
          properties: {
            expectedRevision: count,
            extraDays: { type: 'integer', minimum: 0, maximum: 60 },
            adjustments: {
              type: 'array',
              maxItems: adjustment.enum.length,
              uniqueItems: true,
              items: adjustment,
            },
          },
        },
        response: {
          200: recordSchemaOf({ revision: count }),
          ...commandErrors,
        },
      },
    },
    async (request) => {
      const { classId, classEnrollmentId } = request.params;
      const { body } = request;
      return teacherCommand(
        bearerCredential(request.headers.authorization),
        classId,
        async (sql, principal) => {
          const saved = await sql.query<{ revision: number }>(
            `SELECT becomuna_auth.set_class_learning_adjustment(
               $1, $2, $3, $4, $5, $6, $7::text[]) AS revision`,
            [
              principal.sessionId,
              principal.digest,
              classId,
              classEnrollmentId,
              body.expectedRevision,
              body.extraDays,
              body.adjustments,
            ],
          );
          return { revision: requireVisibleResult(saved.rows).revision };
        },
      );
    },
  );
}
