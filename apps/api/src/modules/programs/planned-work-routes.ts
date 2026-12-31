import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import { plannedGradingView } from '../../foundation/planned-grading.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { createCoursePlannedWorkService } from './planned-work-service.js';

const text = { type: 'string' } as const;
const nullableText = { type: 'string', nullable: true } as const;
const list = <const T>(items: T) => ({ type: 'array', items }) as const;

/** The work an imported course plans, for the people who write courses. */
export function registerCoursePlannedWorkRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createCoursePlannedWorkService(database);

  app.get(
    '/api/v1/curriculum/versions/:courseVersionId/planned-work',
    {
      schema: {
        operationId: 'getCoursePlannedWork',
        tags: ['Programs'],
        summary: 'The assignments, assessments and grading a course plans',
        description:
          'What the imported plan of a course version calls for: the assignments of each lesson with their rubrics, its assessments with every question and answer key, and the grading rules it recommends. Lessons without planned work are left out. Only for the authors of the course; class staff read the planned work of their class instead, without answer keys.',
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({ courseVersionId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            grading: plannedGradingView,
            lessons: list(
              recordSchemaOf({
                lessonId: uuidSchema,
                title: text,
                assignments: list(
                  recordSchemaOf({
                    title: text,
                    instructions: text,
                    points: text,
                    gradeCategory: nullableText,
                    rubric: list(
                      recordSchemaOf({
                        title: text,
                        description: nullableText,
                        points: text,
                      }),
                    ),
                  }),
                ),
                assessments: list(
                  recordSchemaOf({
                    title: text,
                    purpose: {
                      type: 'string',
                      enum: ['assessed', 'formative'],
                    },
                    points: text,
                    gradeCategory: nullableText,
                    questions: list(
                      recordSchemaOf({
                        prompt: text,
                        kind: text,
                        instructions: nullableText,
                        options: list(text),
                        answers: list(text),
                        criteria: nullableText,
                        explanation: nullableText,
                        // Numbers of the lesson's objectives, from 1.
                        objectives: list({ type: 'integer', minimum: 1 }),
                        points: text,
                      }),
                    ),
                  }),
                ),
              }),
            ),
          }),
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.coursePlannedWork(
        bearerCredential(request.headers.authorization),
        request.params.courseVersionId,
      );
    },
  );
}
