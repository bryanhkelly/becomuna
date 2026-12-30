import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema as idempotency,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { createPublishedWorkService } from './published-work-service.js';

const text = { type: 'string' } as const;
const count = { type: 'integer' } as const;
const flag = { type: 'boolean' } as const;
const instant = { type: 'string', format: 'date-time' } as const;
const nullableInstant = { ...instant, nullable: true } as const;
const title = { type: 'string', minLength: 1, maxLength: 200 } as const;
const comment = { type: 'string', minLength: 1, maxLength: 2000 } as const;
const points = {
  type: 'string',
  pattern: '^(?:0|[1-9]\\d{0,11})(?:\\.\\d{1,6})?$',
} as const;
const anchor = {
  oneOf: [
    {
      type: 'object',
      additionalProperties: false,
      required: ['kind', 'start', 'end', 'quote'],
      properties: {
        kind: { type: 'string', enum: ['text'] },
        start: { type: 'integer', minimum: 0 },
        end: { type: 'integer', minimum: 1 },
        quote: { type: 'string', minLength: 1, maxLength: 100000 },
      },
    },
    {
      type: 'object',
      additionalProperties: false,
      required: ['kind', 'assetId'],
      properties: {
        kind: { type: 'string', enum: ['file'] },
        assetId: uuidSchema,
        page: { type: 'integer', minimum: 1, maximum: 10000 },
      },
    },
  ],
} as const;
const removal = {
  type: 'object',
  additionalProperties: false,
  required: ['removed'],
  properties: { removed: flag },
} as const;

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

export function registerPublishedWorkRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createPublishedWorkService(database);

  app.put(
    '/api/v1/classes/:classId/assignments/:assignmentId/correction',
    {
      schema: {
        operationId: 'correctPublishedAssignment',
        summary: 'Change an assignment learners already have',
        description: 'What learners handed in and their results stay with it.',
        ...shared,
        params: params('classId', 'assignmentId'),
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'expectedRevision',
            'title',
            'instructions',
            'dueAt',
            'maxPoints',
            'forEveryone',
            'idempotencyKey',
          ],
          properties: {
            expectedRevision: { type: 'integer', minimum: 1 },
            title,
            instructions: { type: 'string', minLength: 1, maxLength: 20000 },
            dueAt: nullableInstant,
            maxPoints: points,
            forEveryone: flag,
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({ revision: count }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.correctAssignment(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.params.assignmentId,
        request.body,
      ),
  );

  app.get(
    '/api/v1/classes/:classId/assignments/:assignmentId/learners-without',
    {
      schema: {
        operationId: 'listLearnersWithoutAssignment',
        summary: 'Learners of the class who do not have an assignment',
        ...shared,
        params: params('classId', 'assignmentId'),
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              classEnrollmentId: uuidSchema,
              givenName: text,
              familyName: text,
            }),
          ),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.learnersWithout(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.params.assignmentId,
        request.query,
      ),
  );

  app.post(
    '/api/v1/classes/:classId/assignments/:assignmentId/learners',
    {
      schema: {
        operationId: 'giveAssignmentToLearner',
        summary: 'Give an assignment to a learner who does not have it',
        ...shared,
        params: params('classId', 'assignmentId'),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['classEnrollmentId', 'idempotencyKey'],
          properties: {
            classEnrollmentId: uuidSchema,
            submitBy: {
              ...instant,
              description: 'Needed once the assignment is past its due time.',
            },
            note: { type: 'string', maxLength: 2000 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({ classEnrollmentId: uuidSchema }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.giveToLearner(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.params.assignmentId,
        request.body,
      ),
  );

  app.put(
    '/api/v1/classes/:classId/gradebook-items/:itemId',
    {
      schema: {
        operationId: 'correctGradebookItem',
        summary: 'Correct work done outside Becomuna',
        ...shared,
        params: params('classId', 'itemId'),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'maxPoints', 'countsAt', 'expected'],
          properties: {
            title,
            maxPoints: points,
            countsAt: instant,
            expected: {
              type: 'object',
              additionalProperties: false,
              required: ['title', 'maxPoints', 'countsAt'],
              properties: { title: text, maxPoints: points, countsAt: instant },
              description: 'What was shown before the change.',
            },
          },
        },
        response: {
          200: recordSchemaOf({ itemId: uuidSchema }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.correctItem(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.params.itemId,
        request.body,
      ),
  );

  app.put(
    '/api/v1/classes/:classId/gradebook-items/:itemId/removal',
    {
      schema: {
        operationId: 'setGradedWorkRemoved',
        summary:
          'Take an assignment or offline work out of the class, or put it back',
        description:
          'Learners stop seeing it and it stops counting. Everything recorded is kept.',
        ...shared,
        params: params('classId', 'itemId'),
        body: removal,
        response: { 200: recordSchemaOf({ removed: flag }), ...commandErrors },
      },
    },
    async (request) =>
      service.setRemoved(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.params.itemId,
        request.body.removed,
      ),
  );

  app.get(
    '/api/v1/classes/:classId/removed-work',
    {
      schema: {
        operationId: 'listRemovedWork',
        summary: 'Work taken out of the class',
        ...shared,
        params: params('classId'),
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              id: uuidSchema,
              title: text,
              source: { type: 'string', enum: ['assignment', 'manual'] },
              recordedCount: count,
              removedAt: instant,
            }),
          ),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.removedWork(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.query,
      ),
  );

  app.get(
    '/api/v1/classes/:classId/submission-revisions/:revisionId/comments',
    {
      schema: {
        operationId: 'listSubmissionComments',
        summary: 'Comments on what a learner handed in, for teachers',
        ...shared,
        params: params('classId', 'revisionId'),
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              id: uuidSchema,
              anchor,
              comment: text,
              authorName: text,
              own: flag,
              createdAt: instant,
              shownToLearner: flag,
            }),
          ),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.submissionComments(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.params.revisionId,
        request.query,
      ),
  );

  app.post(
    '/api/v1/classes/:classId/submission-revisions/:revisionId/comments',
    {
      schema: {
        operationId: 'commentOnSubmission',
        summary: 'Comment on part of a written answer or on a file',
        description:
          'The learner sees it once the grade is released or the work is returned.',
        ...shared,
        params: params('classId', 'revisionId'),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['anchor', 'comment', 'idempotencyKey'],
          properties: { anchor, comment, idempotencyKey: idempotency },
        },
        response: {
          200: recordSchemaOf({ commentId: uuidSchema }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.commentOnSubmission(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.params.revisionId,
        request.body,
      ),
  );

  app.delete(
    '/api/v1/classes/:classId/submission-comments/:commentId',
    {
      schema: {
        operationId: 'removeSubmissionComment',
        summary: 'Take back a comment you wrote',
        ...shared,
        params: params('classId', 'commentId'),
        response: {
          200: recordSchemaOf({ commentId: uuidSchema }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.removeSubmissionComment(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.params.commentId,
      ),
  );

  app.get(
    '/api/v1/learners/:learnerId/classes/:classId/submission-comments',
    {
      schema: {
        operationId: 'listLearnerSubmissionComments',
        summary: 'Teachers’ comments on a learner’s work',
        ...shared,
        params: params('learnerId', 'classId'),
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              id: uuidSchema,
              assignmentId: uuidSchema,
              assignmentTitle: text,
              submissionId: uuidSchema,
              anchor,
              comment: text,
              authorName: text,
              createdAt: instant,
            }),
          ),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.learnerComments(
        bearerCredential(request.headers.authorization),
        request.params.learnerId,
        request.params.classId,
        request.query,
      ),
  );

  app.get(
    '/api/v1/me/saved-comments',
    {
      schema: {
        operationId: 'listSavedComments',
        summary: 'Feedback you keep to use again',
        ...shared,
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({ id: uuidSchema, body: text }),
            },
          }),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.savedComments(bearerCredential(request.headers.authorization)),
  );

  app.post(
    '/api/v1/me/saved-comments',
    {
      schema: {
        operationId: 'saveComment',
        summary: 'Keep feedback to use again',
        ...shared,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['body', 'idempotencyKey'],
          properties: { body: comment, idempotencyKey: idempotency },
        },
        response: { 200: recordSchemaOf({ id: uuidSchema }), ...commandErrors },
      },
    },
    async (request) =>
      service.saveComment(
        bearerCredential(request.headers.authorization),
        request.body,
      ),
  );

  app.delete(
    '/api/v1/me/saved-comments/:commentId',
    {
      schema: {
        operationId: 'removeSavedComment',
        summary: 'Remove feedback you kept',
        ...shared,
        params: params('commentId'),
        response: { 200: recordSchemaOf({ id: uuidSchema }), ...commandErrors },
      },
    },
    async (request) =>
      service.removeSavedComment(
        bearerCredential(request.headers.authorization),
        request.params.commentId,
      ),
  );
}
