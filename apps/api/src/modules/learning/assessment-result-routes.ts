import type { FastifyInstance } from 'fastify';
import { withSessionSql } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import {
  collectionSchemaOf,
  errorSchema,
  numericText,
  pageInput,
  pageOf,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import { hasDatabaseFunction } from '../../foundation/installed-function.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import {
  assessmentResultStep,
  type AssessmentResultStep,
} from './contracts.js';
import { createTeacherWork } from './teacher-work.js';

const text = { type: 'string' } as const;
const nullableText = { type: 'string', nullable: true } as const;

interface ResultRow {
  attempt_id: string;
  title: string;
  purpose: 'formative' | 'assessed';
  points: string;
  max_points: string;
  released_at: Date;
  questions:
    | {
        position: number;
        prompt: unknown;
        response: unknown;
        points: string;
        maxPoints: string;
        explanation: string | null;
      }[]
    | null;
}

interface ClassResultRow {
  attempt_id: string;
  administration_id: string;
  class_enrollment_id: string;
  given_name: string;
  family_name: string;
  title: string;
  purpose: 'formative' | 'assessed';
  result_id: string;
  revision: number;
  points: string | null;
  max_points: string;
  finalized_at: Date;
  review_id: string | null;
  reason: string | null;
  grade_revision_id: string | null;
  grade_revision: number;
  step: AssessmentResultStep;
}

/** What a learner may read of their own scored assessments. */
export function registerAssessmentResultRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const { asTeacher } = createTeacherWork(database);

  app.get(
    '/api/v1/classes/:classId/assessment-results',
    {
      schema: {
        operationId: 'listClassAssessmentResults',
        tags: ['Learning'],
        summary: 'The newest result of each scored attempt in a class',
        description:
          'For the people who may review and record results in the class, with what each result needs next. Their own results are left out. Results with nothing left to do are only for those who see the points.',
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({ classId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              attemptId: uuidSchema,
              administrationId: uuidSchema,
              classEnrollmentId: uuidSchema,
              givenName: text,
              familyName: text,
              title: text,
              purpose: { type: 'string', enum: ['formative', 'assessed'] },
              resultId: uuidSchema,
              revision: { type: 'integer', minimum: 1 },
              points: {
                ...nullableText,
                description:
                  'Null for someone who neither scores this assessment nor may read this learner’s grades.',
              },
              maxPoints: text,
              finalizedAt: { type: 'string', format: 'date-time' },
              step: assessmentResultStep,
              reviewId: { ...uuidSchema, nullable: true },
              reviewReason: nullableText,
              gradeRevisionId: {
                ...uuidSchema,
                nullable: true,
                description: 'What releasing the grade names.',
              },
              gradeRevision: {
                type: 'integer',
                minimum: 0,
                description:
                  'The newest revision of the learner’s grade for this assessment, which adding the result expects; 0 when there is none.',
              },
            }),
          ),
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { classId } = request.params;
      const { limit, fetchLimit, after } = pageInput(request.query);
      return asTeacher(
        bearerCredential(request.headers.authorization),
        classId,
        async (sql) => {
          // Migration 0316 follows the release that reads it. An empty list
          // would say that nothing waits.
          if (
            !(await hasDatabaseFunction(
              sql,
              'becomuna_auth.class_assessment_results(uuid,integer,uuid)',
            ))
          )
            throw new ApiError(
              503,
              'unavailable',
              'Results cannot be listed yet. Try again in a few minutes.',
            );
          const { rows } = await sql.query<ClassResultRow>(
            `SELECT attempt_id, administration_id, class_enrollment_id, given_name,
                    family_name, title, purpose, result_id, revision, points::text,
                    max_points::text, finalized_at, review_id, reason,
                    grade_revision_id, grade_revision, step
             FROM becomuna_auth.class_assessment_results($1, $2, $3)`,
            [classId, fetchLimit, after],
          );
          const page = pageOf(rows, limit, (row) => row.attempt_id);
          return {
            items: page.items.map((row) => ({
              attemptId: row.attempt_id,
              administrationId: row.administration_id,
              classEnrollmentId: row.class_enrollment_id,
              givenName: row.given_name,
              familyName: row.family_name,
              title: row.title,
              purpose: row.purpose,
              resultId: row.result_id,
              revision: row.revision,
              points: row.points === null ? null : numericText(row.points),
              maxPoints: numericText(row.max_points),
              finalizedAt: row.finalized_at.toISOString(),
              step: row.step,
              reviewId: row.review_id,
              reviewReason: row.reason,
              gradeRevisionId: row.grade_revision_id,
              gradeRevision: row.grade_revision,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
  );

  app.get(
    '/api/v1/classes/:classId/my-assessment-results',
    {
      schema: {
        operationId: 'listMyAssessmentResults',
        tags: ['Learning'],
        summary: "The learner's released assessment results in a class",
        description:
          "The caller's own results, newest first, at most 100, with each question, the answer that was scored, its points and its explanation. A graded assessment appears when its grade is released. A practice one whose questions all have an answer key appears as soon as it is submitted; any other when its result is final and, if it asks for a review, accepted. Answer keys and scoring criteria are never included. Someone without results here gets an empty list.",
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({ classId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                attemptId: uuidSchema,
                title: text,
                purpose: { type: 'string', enum: ['formative', 'assessed'] },
                points: text,
                maxPoints: text,
                releasedAt: { type: 'string', format: 'date-time' },
                questions: {
                  type: 'array',
                  items: recordSchemaOf({
                    position: { type: 'integer', minimum: 1 },
                    prompt: {},
                    response: {},
                    points: text,
                    maxPoints: text,
                    explanation: nullableText,
                  }),
                },
              }),
            },
          }),
          400: errorSchema,
          401: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          // Migration 0295 follows the release that reads it.
          const installed = await hasDatabaseFunction(
            sql,
            'becomuna_auth.my_assessment_results(uuid)',
          );
          if (!installed) return { items: [] };
          const { rows } = await sql.query<ResultRow>(
            'SELECT * FROM becomuna_auth.my_assessment_results($1)',
            [request.params.classId],
          );
          return {
            items: rows.map((row) => ({
              attemptId: row.attempt_id,
              title: row.title,
              purpose: row.purpose,
              points: row.points,
              maxPoints: row.max_points,
              releasedAt: row.released_at.toISOString(),
              questions: row.questions ?? [],
            })),
          };
        },
      );
    },
  );
}
