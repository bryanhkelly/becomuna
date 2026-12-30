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
import {
  gradeCategoryKey,
  gradingSettingsSchema,
  gradingSettingsView,
} from '../../foundation/grading-settings.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { rubricScoresSchema } from './rubric-scores.js';
import { createGradebookService } from './gradebook-service.js';

const text = { type: 'string' } as const;
const nullableText = { type: 'string', nullable: true } as const;
const count = { type: 'integer' } as const;
const flag = { type: 'boolean' } as const;
const nullableUuid = { ...uuidSchema, nullable: true } as const;
const instant = { type: 'string', format: 'date-time' } as const;
const nullableInstant = { ...instant, nullable: true } as const;
const points = {
  type: 'string',
  pattern: '^(?:0|[1-9]\\d{0,11})(?:\\.\\d{1,6})?$',
} as const;
const dispositions = [
  'scored',
  'missing',
  'excused',
  'ungraded',
  'feedback_only',
] as const;
const bandSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['label', 'minPercent'],
  properties: {
    label: { type: 'string', minLength: 1, maxLength: 20 },
    minPercent: { type: 'number', minimum: 0, maximum: 100 },
  },
} as const;

const criterion = {
  title: { type: 'string', minLength: 1, maxLength: 200 },
  description: { type: 'string', maxLength: 2000 },
  points,
} as const;
const criteriaView = {
  type: 'array',
  items: recordSchemaOf({
    id: uuidSchema,
    title: text,
    description: nullableText,
    points: text,
  }),
} as const;
const rubricScoresView = {
  type: 'array',
  items: recordSchemaOf({
    criterionId: uuidSchema,
    points: text,
    feedback: nullableText,
  }),
} as const;

const currentGrade = {
  classEnrollmentId: uuidSchema,
  earnedPoints: text,
  possiblePoints: text,
  percentage: nullableText,
  label: nullableText,
  scoredCount: count,
  missingCount: count,
  excusedCount: count,
  breakdown: {
    ...recordSchemaOf({
      method: { type: 'string', enum: ['total_points', 'weighted_categories'] },
      categories: {
        type: 'array',
        items: recordSchemaOf({
          key: text,
          name: text,
          weight: { type: 'number', nullable: true },
          earnedPoints: text,
          possiblePoints: text,
          percentage: nullableText,
          dropped: { type: 'array', items: text },
        }),
      },
      uncategorized: { type: 'array', items: text },
    }),
    nullable: true,
    description:
      'Each grade category, the titles of its dropped scores, and counted work in no category, which a weighted grade leaves out. Null without categories.',
  },
} as const;

const classParams = {
  type: 'object',
  additionalProperties: false,
  required: ['classId'],
  properties: { classId: uuidSchema },
} as const;
const itemParams = {
  type: 'object',
  additionalProperties: false,
  required: ['classId', 'itemId'],
  properties: { classId: uuidSchema, itemId: uuidSchema },
} as const;
const organizationParams = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId'],
  properties: { organizationId: uuidSchema },
} as const;

const programParams = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId', 'programId'],
  properties: { organizationId: uuidSchema, programId: uuidSchema },
} as const;
const defaultsView = recordSchemaOf({
  revision: count,
  settings: gradingSettingsView,
  locked: flag,
  source: { type: 'string', enum: ['organization', 'program'] },
  organizationLocked: flag,
});
const defaultsProperties = {
  settings: gradingSettingsSchema,
  locked: flag,
  expectedRevision: { type: 'integer', minimum: 0 },
  idempotencyKey: idempotency,
} as const;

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

export function registerGradebookRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createGradebookService(database);

  app.get(
    '/api/v1/classes/:classId/gradebook-items',
    {
      schema: {
        operationId: 'listClassGradebookItems',
        summary: 'Everything a class grades, for its teachers',
        description:
          'An assessment is identified by its administration, before and after its first result.',
        ...shared,
        params: classParams,
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              id: uuidSchema,
              title: text,
              category: text,
              gradeCategory: {
                ...nullableText,
                description:
                  'The key of the grade category it counts in today, if any.',
              },
              source: {
                type: 'string',
                enum: ['assignment', 'assessment', 'manual'],
              },
              maxPoints: nullableText,
              countsAt: nullableInstant,
              learnerCount: count,
              recordedCount: count,
              extraCredit: flag,
            }),
          ),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.items(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.query,
      ),
  );

  app.post(
    '/api/v1/classes/:classId/gradebook-items',
    {
      schema: {
        operationId: 'createClassGradebookItem',
        summary: 'Add work done outside Becomuna to the gradebook',
        ...shared,
        params: classParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'title',
            'category',
            'maxPoints',
            'countsAt',
            'idempotencyKey',
          ],
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 200 },
            category: {
              type: 'string',
              enum: ['offline_work', 'participation', 'presentation', 'other'],
            },
            gradeCategory: {
              ...gradeCategoryKey,
              description: 'One of the class’s grade categories.',
            },
            maxPoints: points,
            countsAt: instant,
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({ itemId: uuidSchema }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.createItem(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.body,
      ),
  );

  app.put(
    '/api/v1/classes/:classId/gradebook-items/:itemId/category',
    {
      schema: {
        operationId: 'setGradebookItemCategory',
        summary: 'Move graded work to one of the class’s grade categories',
        ...shared,
        params: itemParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['category'],
          properties: { category: gradeCategoryKey },
        },
        response: {
          200: recordSchemaOf({ category: text }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.setItemCategory(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.params.itemId,
        request.body.category,
      ),
  );

  app.put(
    '/api/v1/classes/:classId/gradebook-items/:itemId/extra-credit',
    {
      schema: {
        operationId: 'setGradebookItemExtraCredit',
        summary: 'Mark graded work as extra credit, or back',
        description:
          'Extra credit adds the points earned and nothing to the points possible. Not doing it costs nothing.',
        ...shared,
        params: itemParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['extraCredit'],
          properties: { extraCredit: flag },
        },
        response: {
          200: recordSchemaOf({ extraCredit: flag }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.setItemExtraCredit(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.params.itemId,
        request.body.extraCredit,
      ),
  );

  app.get(
    '/api/v1/classes/:classId/rubrics',
    {
      schema: {
        operationId: 'listClassRubrics',
        summary: 'The rubric of each piece of work that has one',
        ...shared,
        params: classParams,
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              itemId: uuidSchema,
              assignmentId: nullableUuid,
              title: text,
              versionId: uuidSchema,
              criteria: criteriaView,
            }),
          ),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.classRubrics(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.query,
      ),
  );

  app.put(
    '/api/v1/classes/:classId/gradebook-items/:itemId/rubric',
    {
      schema: {
        operationId: 'setGradebookItemRubric',
        summary: 'Set the criteria one piece of work is scored on',
        description:
          'The points must add up to the points of the work. No criteria takes the rubric off. Scores already given keep the criteria they were given on.',
        ...shared,
        params: itemParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['criteria', 'idempotencyKey'],
          properties: {
            criteria: {
              type: 'array',
              maxItems: 20,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['title', 'points'],
                properties: criterion,
              },
            },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({ versionId: nullableUuid }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.setItemRubric(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.params.itemId,
        request.body,
      ),
  );

  app.get(
    '/api/v1/classes/:classId/gradebook-items/:itemId/rubric-scores',
    {
      schema: {
        operationId: 'listGradebookItemRubricScores',
        summary: 'Criterion scores of each learner’s latest result',
        ...shared,
        params: itemParams,
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              classEnrollmentId: uuidSchema,
              learnerPersonId: uuidSchema,
              revisionId: uuidSchema,
              scores: rubricScoresView,
            }),
          ),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.itemRubricScores(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.params.itemId,
        request.query,
      ),
  );

  app.get(
    '/api/v1/learners/:learnerId/classes/:classId/rubrics',
    {
      schema: {
        operationId: 'listLearnerRubrics',
        summary: 'What a learner’s work is scored on, and released scores',
        ...shared,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['learnerId', 'classId'],
          properties: { learnerId: uuidSchema, classId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              itemId: uuidSchema,
              assignmentId: nullableUuid,
              title: text,
              criteria: criteriaView,
              scores: { ...rubricScoresView, nullable: true },
            }),
          ),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.learnerRubrics(
        bearerCredential(request.headers.authorization),
        request.params.learnerId,
        request.params.classId,
        request.query,
      ),
  );

  app.get(
    '/api/v1/classes/:classId/gradebook-items/:itemId/results',
    {
      schema: {
        operationId: 'listGradebookItemResults',
        summary: 'Each learner’s latest result for one item',
        ...shared,
        params: itemParams,
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              classEnrollmentId: uuidSchema,
              learnerPersonId: uuidSchema,
              givenName: text,
              familyName: text,
              submitted: flag,
              revisionId: nullableUuid,
              expectedHead: count,
              disposition: {
                type: 'string',
                enum: [...dispositions, null],
                nullable: true,
              },
              points: nullableText,
              feedback: nullableText,
              releasedAt: nullableInstant,
            }),
          ),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.itemResults(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.params.itemId,
        request.query,
      ),
  );

  app.post(
    '/api/v1/classes/:classId/gradebook-items/:itemId/results',
    {
      schema: {
        operationId: 'recordGradebookResult',
        summary: 'Score, excuse, mark missing or clear without a submission',
        ...shared,
        params: itemParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'classEnrollmentId',
            'disposition',
            'expectedHead',
            'idempotencyKey',
          ],
          properties: {
            classEnrollmentId: uuidSchema,
            disposition: { type: 'string', enum: dispositions },
            points,
            feedback: { type: 'string', maxLength: 4000 },
            reason: { type: 'string', minLength: 1, maxLength: 1000 },
            release: flag,
            rubricScores: rubricScoresSchema,
            expectedHead: { type: 'integer', minimum: 0 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({
            revisionId: uuidSchema,
            disposition: { type: 'string', enum: dispositions },
            expectedHead: count,
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.recordResult(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.params.itemId,
        request.body,
      ),
  );

  app.post(
    '/api/v1/classes/:classId/gradebook-scores',
    {
      schema: {
        operationId: 'recordGradebookScores',
        summary: 'Score many learners at once; all are recorded or none',
        ...shared,
        params: classParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['scores', 'idempotencyKey'],
          properties: {
            scores: {
              type: 'array',
              minItems: 1,
              maxItems: 200,
              items: {
                type: 'object',
                additionalProperties: false,
                required: [
                  'itemId',
                  'classEnrollmentId',
                  'points',
                  'expectedHead',
                ],
                properties: {
                  itemId: uuidSchema,
                  classEnrollmentId: uuidSchema,
                  points,
                  expectedHead: { type: 'integer', minimum: 0 },
                },
              },
            },
            reason: { type: 'string', minLength: 1, maxLength: 1000 },
            release: flag,
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({ recordedCount: count }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.recordScores(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.body,
      ),
  );

  app.get(
    '/api/v1/classes/:classId/current-grades',
    {
      schema: {
        operationId: 'listClassCurrentGrades',
        summary: 'Where each learner stands today; not a final grade',
        ...shared,
        params: classParams,
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              ...currentGrade,
              learnerPersonId: uuidSchema,
              givenName: text,
              familyName: text,
              waitingCount: count,
              finalLabel: nullableText,
            }),
          ),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.currentGrades(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.query,
      ),
  );

  app.get(
    '/api/v1/learners/:learnerId/classes/:classId/current-grade',
    {
      schema: {
        operationId: 'getLearnerCurrentGrade',
        summary:
          'A learner’s standing from released work, and their class result once final',
        ...shared,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['learnerId', 'classId'],
          properties: { learnerId: uuidSchema, classId: uuidSchema },
        },
        response: {
          200: recordSchemaOf({
            ...currentGrade,
            finalLabel: nullableText,
            finalPercentage: nullableText,
            finalizedAt: nullableInstant,
          }),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.learnerCurrentGrade(
        bearerCredential(request.headers.authorization),
        request.params.learnerId,
        request.params.classId,
      ),
  );

  app.get(
    '/api/v1/learners/:learnerId/classes/:classId/missing-work',
    {
      schema: {
        operationId: 'listLearnerMissingWork',
        summary:
          'Work the class’s rule counts as missing before anyone records it',
        ...shared,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['learnerId', 'classId'],
          properties: { learnerId: uuidSchema, classId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              id: uuidSchema,
              kind: { type: 'string', enum: ['assignment', 'assessment'] },
              title: text,
              dueAt: nullableInstant,
              maxPoints: nullableText,
              countsAs: {
                type: 'string',
                enum: ['block', 'zero', 'percent', 'exclude'],
              },
              countsPercent: nullableText,
            }),
          ),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.learnerMissingWork(
        bearerCredential(request.headers.authorization),
        request.params.learnerId,
        request.params.classId,
        request.query,
      ),
  );

  app.get(
    '/api/v1/classes/:classId/class-result',
    {
      schema: {
        operationId: 'getClassResultSetup',
        summary: 'How a class works out its result for noncredit learners',
        ...shared,
        params: classParams,
        response: {
          200: recordSchemaOf({
            checkpointId: nullableUuid,
            title: nullableText,
            startsAt: nullableInstant,
            endsAt: nullableInstant,
            bands: {
              type: 'array',
              items: recordSchemaOf({
                label: text,
                minPercent: { type: 'number' },
              }),
            },
            settings: { ...gradingSettingsView, nullable: true },
            finalized: flag,
            institutionManaged: flag,
            defaultSettings: gradingSettingsView,
            defaultsLocked: flag,
          }),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.classResult(
        bearerCredential(request.headers.authorization),
        request.params.classId,
      ),
  );

  app.post(
    '/api/v1/classes/:classId/class-result',
    {
      schema: {
        operationId: 'configureClassResult',
        summary: 'Set or change the class result until one is finalized',
        ...shared,
        params: classParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'bands', 'startsAt', 'endsAt', 'idempotencyKey'],
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 200 },
            bands: {
              type: 'array',
              minItems: 1,
              maxItems: 30,
              items: bandSchema,
            },
            startsAt: instant,
            endsAt: instant,
            settings: gradingSettingsSchema,
            recordMissing: {
              type: 'object',
              additionalProperties: false,
              description:
                'Also turn automatic recording of missing assignments on or off, in the same change.',
              required: ['active', 'afterHours'],
              properties: {
                active: { type: 'boolean' },
                afterHours: { type: 'integer', minimum: 0, maximum: 336 },
              },
            },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({ checkpointId: uuidSchema }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.configureClassResult(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.body,
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/gradebook-defaults',
    {
      schema: {
        operationId: 'getGradebookDefaults',
        summary: 'Grading settings new class policies start from',
        ...shared,
        params: organizationParams,
        response: {
          200: defaultsView,
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.defaults(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        null,
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/gradebook-defaults',
    {
      schema: {
        operationId: 'setGradebookDefaults',
        summary: 'Change the defaults, and say whether classes may differ',
        ...shared,
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'settings',
            'locked',
            'expectedRevision',
            'idempotencyKey',
          ],
          properties: defaultsProperties,
        },
        response: {
          200: recordSchemaOf({ revision: count }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.setDefaults(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        null,
        request.body,
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/programs/:programId/gradebook-defaults',
    {
      schema: {
        operationId: 'getProgramGradebookDefaults',
        summary: 'Grading settings the program’s new class policies start from',
        ...shared,
        params: programParams,
        response: { 200: defaultsView, ...readErrors },
      },
    },
    async (request) =>
      service.defaults(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.programId,
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/programs/:programId/gradebook-defaults',
    {
      schema: {
        operationId: 'setProgramGradebookDefaults',
        summary:
          'Give a program its own settings, or omit them to follow the organization',
        ...shared,
        params: programParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['locked', 'expectedRevision', 'idempotencyKey'],
          properties: defaultsProperties,
        },
        response: {
          200: recordSchemaOf({ revision: count }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.setDefaults(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.programId,
        request.body,
      ),
  );
}
