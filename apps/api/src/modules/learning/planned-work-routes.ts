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
import { createClassPlannedWorkService } from './planned-work-service.js';

const text = { type: 'string' } as const;
const nullableText = { type: 'string', nullable: true } as const;
const count = { type: 'integer', minimum: 0 } as const;
const readErrors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
} as const;

/** The work a class's course plans, for the people who teach the class. */
export function registerClassPlannedWorkRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createClassPlannedWorkService(database);
  const shared = {
    tags: ['Learning'],
    security: [{ bearerAuth: [] }],
    params: recordSchemaOf({ classId: uuidSchema }),
  };

  app.get(
    '/api/v1/classes/:classId/planned-work',
    {
      schema: {
        operationId: 'getClassPlannedWork',
        summary: 'The work the course of a class plans, and what is set up',
        description:
          'The assignments and assessments the imported plan of the class’s course calls for, in teaching order, and the grading rules it recommends. An assignment is planned until a teacher adds it to the class; an assessment is given to the class with the usual administration command. For current teachers and graders of the class, and for the staff who set its grading rules. Questions and answer keys are not included.',
        ...shared,
        response: {
          200: recordSchemaOf({
            grading: plannedGradingView,
            gradingConfigured: { type: 'boolean' },
            assignments: {
              type: 'array',
              items: recordSchemaOf({
                assignmentId: uuidSchema,
                lessonTitle: text,
                title: text,
                instructions: text,
                points: text,
                gradeCategory: nullableText,
                rubric: {
                  type: 'array',
                  items: recordSchemaOf({
                    title: text,
                    description: nullableText,
                    points: text,
                  }),
                },
                state: {
                  type: 'string',
                  enum: [
                    'planned',
                    'draft',
                    'published',
                    'closed',
                    'withdrawn',
                  ],
                },
              }),
            },
            assessments: {
              type: 'array',
              items: recordSchemaOf({
                assessmentVersionId: uuidSchema,
                lessonTitle: text,
                title: text,
                purpose: { type: 'string', enum: ['assessed', 'formative'] },
                points: text,
                gradeCategory: nullableText,
                questionCount: count,
                administrationCount: count,
              }),
            },
          }),
          ...readErrors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.classPlannedWork(
        bearerCredential(request.headers.authorization),
        request.params.classId,
      );
    },
  );

  app.post(
    '/api/v1/classes/:classId/planned-work/assignments',
    {
      schema: {
        operationId: 'addClassPlannedAssignments',
        summary: 'Add planned assignments to a class as drafts',
        description:
          'Creates a draft for each named planned assignment, with its planned title and instructions. A teacher then sets the due date and publishes it; when it is published with the planned points, the planned rubric is put on it. An assignment the class already has stays as it is, so the request can be repeated.',
        ...shared,
        body: recordSchemaOf({
          assignmentIds: {
            type: 'array',
            minItems: 1,
            maxItems: 500,
            uniqueItems: true,
            items: uuidSchema,
          },
        }),
        response: {
          200: recordSchemaOf({
            addedAssignmentIds: { type: 'array', items: uuidSchema },
          }),
          ...readErrors,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.addPlannedAssignments(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.body.assignmentIds,
      ),
  );
}
