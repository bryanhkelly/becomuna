import type { FastifyInstance } from 'fastify';
import {
  withAttributedPrincipal,
  withSessionSql,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import {
  requireMutationReceipt,
  requireVisibleResult,
} from '../../foundation/errors.js';
import {
  errorSchema,
  idempotencyKeySchema,
  instant,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { FromSchema, SchemaTypes } from '../../foundation/schema-types.js';
import { commandId } from './command-id.js';
import { gradeAverageSchema } from './contracts.js';

/**
 * What each grade and class is worth in a program, a student's grade point
 * average, and the academic standing staff record for a term.
 */

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;
const shared = { tags: ['SIS'], security: [{ bearerAuth: [] }] };
const text = { type: 'string' } as const;
const optionalText = { ...text, nullable: true } as const;
const moment = { ...text, format: 'date-time' } as const;
const decimal = {
  ...text,
  pattern: '^[0-9]{1,4}(?:\\.[0-9]{1,3})?$',
} as const;
const revision = { type: 'integer', minimum: 1 } as const;
const repeats = {
  ...text,
  enum: ['latest', 'highest', 'all'],
  description:
    'Which attempt counts when a course code is taken again: the latest, the highest, or all of them.',
} as const;
const standing = {
  ...text,
  enum: ['good', 'warning', 'probation', 'suspension', 'dismissal'],
} as const;
const operationParams = recordSchemaOf({ operationId: uuidSchema });
const studentParams = recordSchemaOf({
  operationId: uuidSchema,
  studentRecordId: uuidSchema,
});

const classLimit = 500;

export function registerGradeAverageRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();

  app.get(
    '/api/v1/operations/:operationId/grade-points',
    {
      schema: {
        ...shared,
        operationId: 'listGradePoints',
        description:
          'The grade point lists of a program, newest first. For staff who keep its records.',
        params: operationParams,
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                id: uuidSchema,
                revision,
                state: { ...text, enum: ['draft', 'published', 'retired'] },
                createdAt: moment,
                grades: {
                  type: 'array',
                  items: recordSchemaOf({ grade: text, points: optionalText }),
                },
                repeats,
                minimumGpa: text,
                minimumCredits: text,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          const { rows } = await sql.query<{
            policy_id: string;
            revision: number;
            state: 'draft' | 'published' | 'retired';
            created_at: Date;
            rules: {
              grades: { grade: string; points: string | null }[];
              repeats: 'latest' | 'highest' | 'all';
              minimumGpa: string;
              minimumCredits: string;
            };
          }>('SELECT * FROM becomuna_auth.list_gpa_policies($1)', [
            request.params.operationId,
          ]);
          return {
            items: rows.map((row) => ({
              id: row.policy_id,
              revision: row.revision,
              state: row.state,
              createdAt: instant(row.created_at),
              grades: row.rules.grades,
              repeats: row.rules.repeats,
              minimumGpa: row.rules.minimumGpa,
              minimumCredits: row.rules.minimumCredits,
            })),
          };
        },
      ),
  );

  app.post(
    '/api/v1/operations/:operationId/grade-points',
    {
      schema: {
        ...shared,
        operationId: 'publishGradePoints',
        description:
          'Publishes a complete list and retires the one before it. Issued transcripts and recorded standings keep the list they used.',
        params: operationParams,
        body: recordSchemaOf({
          grades: {
            type: 'array',
            minItems: 1,
            maxItems: 40,
            items: recordSchemaOf(
              {
                grade: { ...text, minLength: 1, maxLength: 40 },
                points: {
                  ...decimal,
                  description:
                    'Without it, the grade is on the record but not in the average.',
                },
              },
              ['points'],
            ),
          },
          repeats,
          minimumGpa: {
            ...decimal,
            description: 'The lowest average for good standing.',
          },
          minimumCredits: {
            ...decimal,
            description:
              'Below this many credits, no standing is suggested yet.',
          },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: recordSchemaOf({ id: uuidSchema, revision }),
          ...errors,
        },
      },
    },
    async (request) =>
      withAttributedPrincipal(
        database,
        bearerCredential(request.headers.authorization),
        false,
        async (sql, principal) => {
          const { operationId } = request.params;
          const { body } = request;
          const id = commandId(
            principal.actorPersonId,
            'grade-points:' + operationId,
            body.idempotencyKey,
          );
          const { rows } = await sql.query<{ revision: number }>(
            'SELECT becomuna_auth.publish_gpa_policy($1,$2,$3,$4,$5,$6,$7,$8) AS revision',
            [
              principal.sessionId,
              principal.digest,
              operationId,
              id,
              JSON.stringify(body.grades),
              body.repeats,
              body.minimumGpa,
              body.minimumCredits,
            ],
          );
          return { id, revision: requireVisibleResult(rows).revision };
        },
      ),
  );

  app.get(
    '/api/v1/operations/:operationId/class-credits',
    {
      schema: {
        ...shared,
        operationId: 'listClassCredits',
        description:
          'The classes learners take for credit and what each is worth, those without credits first. For staff who keep records.',
        params: operationParams,
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                classId: uuidSchema,
                classTitle: text,
                startsAt: { ...moment, nullable: true },
                credits: optionalText,
                courseCode: optionalText,
              }),
            },
            complete: {
              type: 'boolean',
              description: `False when the program has more than ${classLimit} of these classes.`,
            },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          const { rows } = await sql.query<{
            class_id: string;
            class_title: string;
            starts_at: Date | null;
            credits: string | null;
            course_code: string | null;
          }>(
            `SELECT class_id, class_title, starts_at,
               trim_scale(credits)::text AS credits, course_code
             FROM becomuna_auth.list_class_credit_values($1,$2)`,
            [request.params.operationId, classLimit + 1],
          );
          return {
            items: rows.slice(0, classLimit).map((row) => ({
              classId: row.class_id,
              classTitle: row.class_title,
              startsAt: row.starts_at ? instant(row.starts_at) : null,
              credits: row.credits,
              courseCode: row.course_code,
            })),
            complete: rows.length <= classLimit,
          };
        },
      ),
  );

  app.put(
    '/api/v1/operations/:operationId/class-credits/:classId',
    {
      schema: {
        ...shared,
        operationId: 'setClassCredits',
        description:
          'Sets how many credits a class counts for in grade averages, whether or not a student passes. Zero leaves the class out. Issued transcripts do not change.',
        params: recordSchemaOf({
          operationId: uuidSchema,
          classId: uuidSchema,
        }),
        body: recordSchemaOf(
          {
            credits: decimal,
            courseCode: {
              ...text,
              minLength: 1,
              maxLength: 40,
              description:
                'Classes with the same code are attempts at the same course.',
            },
          },
          ['courseCode'],
        ),
        response: { 200: recordSchemaOf({ classId: uuidSchema }), ...errors },
      },
    },
    async (request) =>
      withAttributedPrincipal(
        database,
        bearerCredential(request.headers.authorization),
        false,
        async (sql, principal) => {
          const { operationId, classId } = request.params;
          const { rows } = await sql.query<{ id: string }>(
            'SELECT becomuna_auth.set_class_credit_value($1,$2,$3,$4,$5,$6) AS id',
            [
              principal.sessionId,
              principal.digest,
              operationId,
              classId,
              request.body.credits,
              request.body.courseCode ?? null,
            ],
          );
          requireMutationReceipt(rows[0]?.id, classId);
          return { classId };
        },
      ),
  );

  app.get(
    '/api/v1/operations/:operationId/academic-students/:studentRecordId/grade-average',
    {
      schema: {
        ...shared,
        operationId: 'getGradeAverage',
        description:
          'A student’s grade point average and academic standing by term. For the student, a verified guardian and staff who keep records. The average is null when the program has no grade points; only staff see what it suggests.',
        params: studentParams,
        response: {
          200: recordSchemaOf({
            average: { ...gradeAverageSchema, nullable: true },
            minimumGpa: optionalText,
            minimumCredits: optionalText,
            suggestedStanding: { ...standing, nullable: true },
            standings: {
              type: 'array',
              items: recordSchemaOf({
                id: uuidSchema,
                termId: uuidSchema,
                termName: text,
                standing,
                note: optionalText,
                gpa: optionalText,
                decidedAt: moment,
                corrected: { type: 'boolean' },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          const { rows } = await sql.query<{
            summary: FromSchema<typeof gradeAverageSchema> | null;
            minimum_gpa: string | null;
            minimum_credits: string | null;
            suggested: FromSchema<typeof standing> | null;
            standings: {
              id: string;
              termId: string;
              termName: string;
              standing: FromSchema<typeof standing>;
              note: string | null;
              gpa: string | null;
              decidedAt: string;
              corrected: boolean;
            }[];
          }>('SELECT * FROM becomuna_auth.student_grade_average($1,$2)', [
            request.params.studentRecordId,
            request.params.operationId,
          ]);
          const row = requireVisibleResult(rows);
          return {
            average: row.summary,
            minimumGpa: row.minimum_gpa,
            minimumCredits: row.minimum_credits,
            suggestedStanding: row.suggested,
            standings: row.standings.map((item) => ({
              ...item,
              decidedAt: instant(new Date(item.decidedAt)),
            })),
          };
        },
      ),
  );

  app.post(
    '/api/v1/operations/:operationId/academic-students/:studentRecordId/standings',
    {
      schema: {
        ...shared,
        operationId: 'recordAcademicStanding',
        description:
          'Records a student’s standing for a term with the average at that moment, or corrects the one already recorded. The student and family can read the reason.',
        params: studentParams,
        body: recordSchemaOf(
          {
            termId: uuidSchema,
            standing,
            note: {
              ...text,
              minLength: 1,
              maxLength: 500,
              description: 'Required unless the student is in good standing.',
            },
            priorStandingId: {
              ...uuidSchema,
              description: 'The current standing of the term, to correct it.',
            },
            idempotencyKey: idempotencyKeySchema,
          },
          ['note', 'priorStandingId'],
        ),
        response: {
          200: recordSchemaOf({ standingId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request) =>
      withAttributedPrincipal(
        database,
        bearerCredential(request.headers.authorization),
        false,
        async (sql, principal) => {
          const { operationId, studentRecordId } = request.params;
          const { body } = request;
          const id = commandId(
            principal.actorPersonId,
            'academic-standing:' + studentRecordId,
            body.idempotencyKey,
          );
          const { rows } = await sql.query<{ id: string }>(
            'SELECT becomuna_auth.record_academic_standing($1,$2,$3,$4,$5,$6,$7,$8,$9) AS id',
            [
              principal.sessionId,
              principal.digest,
              id,
              operationId,
              studentRecordId,
              body.termId,
              body.standing,
              body.note ?? null,
              body.priorStandingId ?? null,
            ],
          );
          requireMutationReceipt(rows[0]?.id, id);
          return { standingId: id };
        },
      ),
  );
}
