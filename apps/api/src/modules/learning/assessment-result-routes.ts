import type { FastifyInstance } from 'fastify';
import { withSessionSql } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import { hasDatabaseFunction } from '../../foundation/installed-function.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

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

/** What a learner may read of their own scored assessments. */
export function registerAssessmentResultRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();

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
