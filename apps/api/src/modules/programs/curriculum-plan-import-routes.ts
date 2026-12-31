import type { FastifyInstance, FastifyRequest } from 'fastify';
import { readRequestSelection } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import {
  collectionSchemaOf,
  errorSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import { createCurriculumCommandService } from './curriculum-command-service.js';
import type { CurriculumContentVerifier } from './curriculum-managed-import.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const text = { type: 'string' } as const;
const count = { type: 'integer', minimum: 0 } as const;
const digest = { type: 'string', pattern: '^[a-f0-9]{64}$' } as const;
const flag = { type: 'boolean' } as const;
const instant = { type: 'string', format: 'date-time' } as const;
const security = [{ bearerAuth: [] }];
const readErrors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
} as const;
const writeErrors = {
  ...readErrors,
  409: errorSchema,
  422: errorSchema,
  503: errorSchema,
} as const;

const summarySchema = recordSchemaOf({
  importId: uuidSchema,
  packageKey: text,
  title: text,
  revision: count,
  courseCount: count,
  contentCount: count,
  loadedCount: count,
  createdAt: instant,
});

const importSchema = recordSchemaOf({
  importId: uuidSchema,
  packageKey: text,
  title: text,
  revision: count,
  planDigest: text,
  createdAt: instant,
  sourceRightsCurrent: flag,
  courses: {
    type: 'array',
    maxItems: 200,
    items: recordSchemaOf({
      key: text,
      courseId: uuidSchema,
      courseVersionId: uuidSchema,
      title: text,
      state: { type: 'string', enum: ['draft', 'published', 'retired'] },
      unitCount: count,
      lessonCount: count,
      activityCount: count,
      release: recordSchemaOf({
        contentDigest: digest,
        ready: flag,
        review: {
          type: 'string',
          enum: ['none', 'approved', 'rejected', 'outdated'],
        },
        reviewedAt: { type: ['string', 'null'], format: 'date-time' },
        blockers: {
          type: 'array',
          items: recordSchemaOf({
            assetKey: { type: ['string', 'null'] },
            title: { type: ['string', 'null'] },
            reason: {
              type: 'string',
              enum: [
                'not_loaded',
                'cannot_be_loaded',
                'rights_lapsed',
                'not_placed',
                'plan_rights_lapsed',
                'no_delivery_plan',
              ],
            },
          }),
        },
      }),
      deliveryPlans: {
        type: 'array',
        items: recordSchemaOf({
          key: text,
          mode: {
            type: 'string',
            enum: [
              'onsite',
              'online_live',
              'self_paced',
              'blended',
              'facilitated',
            ],
          },
          sessionCount: count,
          requiredCount: count,
          requiredLoaded: count,
          optionalCount: count,
          optionalLoaded: count,
        }),
      },
    }),
  },
  content: {
    type: 'array',
    maxItems: 10000,
    items: recordSchemaOf({
      assetKey: text,
      title: text,
      kind: text,
      state: {
        type: 'string',
        enum: ['planned', 'loaded', 'rights_lapsed', 'placement_missing'],
      },
      loadable: flag,
      placementCount: count,
      linkedPlacementCount: count,
    }),
  },
});

const managedFile = {
  operationId: uuidSchema,
  uploadId: uuidSchema,
  rightsGrantId: uuidSchema,
} as const;

/** Imports belong to the whole organization, not one operation or site. */
function organizationWideCredential(request: FastifyRequest) {
  const selection = readRequestSelection(request.headers);
  if (selection.operationId || selection.siteId) {
    throw new ApiError(
      403,
      'context_required',
      'Choose an organization-wide workspace for this action.',
    );
  }
  return bearerCredential(request.headers.authorization);
}

export function registerCurriculumPlanImportRoutes(
  server: FastifyInstance,
  database: Database,
  files: CurriculumContentVerifier,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createCurriculumCommandService(database, files);

  app.get(
    '/api/v1/curriculum/plan-imports',
    {
      schema: {
        operationId: 'listCurriculumPlanImports',
        tags: ['Programs'],
        summary: 'List the curriculum plans an organization imported',
        description:
          "The plans imported by the operation's organization, newest first, at most 200, with how many of the planned content items are loaded. Needs organization catalog authority in an organization-wide workspace.",
        security,
        querystring: recordSchemaOf({ operationId: uuidSchema }),
        response: { 200: collectionSchemaOf(summarySchema), ...readErrors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.list(
        organizationWideCredential(request),
        request.query.operationId,
      );
    },
  );

  app.post(
    '/api/v1/curriculum/plan-imports',
    {
      schema: {
        operationId: 'importCurriculumPlan',
        tags: ['Programs'],
        summary: 'Import a curriculum plan as private course drafts',
        description:
          'Reads an activated curriculum-plan/v1 JSON upload whose instruction rights are granted, validates all of it, and creates its courses, units, lessons and activities as drafts in one transaction, with any activity instructions and teacher guides the plan holds. A plan is refused when content it requires could never be loaded. Importing the same file again returns the original import; a different plan with the same package key is a conflict until the earlier import is discarded. First revision only. An imported course can be published once it is ready and its content is reviewed.',
        security,
        body: recordSchemaOf(managedFile),
        response: {
          200: recordSchemaOf({ importId: uuidSchema, replayed: flag }),
          ...writeErrors,
        },
      },
    },
    async (request) =>
      service.scaffold(organizationWideCredential(request), request.body),
  );

  app.get(
    '/api/v1/curriculum/plan-imports/:importId',
    {
      schema: {
        operationId: 'getCurriculumPlanImport',
        tags: ['Programs'],
        summary: 'Read one imported curriculum plan',
        description:
          'The courses it created, what each delivery plan requires and has loaded, and every planned content item with its state. The release of each course says whether it is ready, what blocks it, and whether its latest review covers the content it now holds; outdated means the content changed since that review. Loaded means the file is linked to every planned activity with current rights; it is not editorial approval. An item is loadable when its kind can be delivered and every planned activity can hold that kind. An import of another organization is not found.',
        security,
        params: recordSchemaOf({ importId: uuidSchema }),
        querystring: recordSchemaOf({ operationId: uuidSchema }),
        response: { 200: importSchema, ...readErrors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.view(organizationWideCredential(request), {
        operationId: request.query.operationId,
        importId: request.params.importId.toLowerCase(),
      });
    },
  );

  app.post(
    '/api/v1/curriculum/plan-imports/:importId/discard',
    {
      schema: {
        operationId: 'discardCurriculumPlanImport',
        tags: ['Programs'],
        summary: 'Discard an imported curriculum plan that is still a draft',
        description:
          'Deletes the draft courses of an import, with any changes made to them, and frees its package key so a corrected plan can be imported. Refused once any course of the import was published, or while anything else uses one of its drafts. The import record, uploaded files and their rights are kept. Discarding it again changes nothing.',
        security,
        params: recordSchemaOf({ importId: uuidSchema }),
        body: recordSchemaOf({ operationId: uuidSchema }),
        response: {
          200: recordSchemaOf({ importId: uuidSchema, replayed: flag }),
          ...writeErrors,
        },
      },
    },
    async (request) =>
      service.discard(organizationWideCredential(request), {
        operationId: request.body.operationId,
        importId: request.params.importId.toLowerCase(),
      }),
  );

  app.post(
    '/api/v1/curriculum/plan-imports/:importId/content-batches',
    {
      schema: {
        operationId: 'loadCurriculumPlanContent',
        tags: ['Programs'],
        summary: 'Load content into an imported curriculum plan',
        description:
          'Reads an activated curriculum-content-batch/v1 JSON upload that names the plan digest and up to 20 activated files the plan can deliver, 200 MiB in all, checks their stored bytes and rights, and links each to every activity the plan places it in, all or nothing. The same batch again returns the original result; an item that is already loaded is a conflict.',
        security,
        params: recordSchemaOf({ importId: uuidSchema }),
        body: recordSchemaOf(managedFile),
        response: {
          200: recordSchemaOf({
            contentImportId: uuidSchema,
            contentCount: count,
            replayed: flag,
          }),
          ...writeErrors,
        },
      },
    },
    async (request) =>
      service.fulfill(organizationWideCredential(request), {
        ...request.body,
        planImportId: request.params.importId.toLowerCase(),
      }),
  );

  app.post(
    '/api/v1/curriculum/plan-imports/:importId/courses/:courseVersionId/reviews',
    {
      schema: {
        operationId: 'reviewCurriculumPlanCourse',
        tags: ['Programs'],
        summary: 'Review an imported course before publication',
        description:
          'Approves or rejects a draft course of the import. The content digest is the one read with the course; if the content has changed since, the review is a conflict. Only a ready course can be approved, and only an approval of its current content allows publishCurriculum. Anyone with organization catalog authority may review, including the person who imported it.',
        security,
        params: recordSchemaOf({
          importId: uuidSchema,
          courseVersionId: uuidSchema,
        }),
        body: recordSchemaOf({
          operationId: uuidSchema,
          decision: { type: 'string', enum: ['approved', 'rejected'] },
          contentDigest: digest,
          idempotencyKey: { type: 'string', minLength: 1, maxLength: 200 },
        }),
        response: {
          200: recordSchemaOf({
            reviewId: uuidSchema,
            courseVersionId: uuidSchema,
            decision: { type: 'string', enum: ['approved', 'rejected'] },
          }),
          ...writeErrors,
        },
      },
    },
    async (request) =>
      service.review(organizationWideCredential(request), {
        ...request.body,
        importId: request.params.importId.toLowerCase(),
        courseVersionId: request.params.courseVersionId.toLowerCase(),
      }),
  );
}
