import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { readRequestSelection } from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  collectionSchemaOf,
  errorSchema,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { createCurriculumLibraryService } from './curriculum-library-service.js';

const textSchema = { type: 'string' } as const;
const nullableText = { type: 'string', nullable: true } as const;
const integerSchema = { type: 'integer' } as const;
const nullableInteger = { type: 'integer', nullable: true } as const;
const nullableUuid = { ...uuidSchema, nullable: true } as const;
const instantSchema = { type: 'string', format: 'date-time' } as const;
const nullableInstant = { ...instantSchema, nullable: true } as const;
const versionState = {
  type: 'string',
  enum: ['draft', 'published', 'retired'],
} as const;

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
};

const courseSchema = recordSchemaOf({
  courseId: uuidSchema,
  title: textSchema,
  code: nullableText,
  latestVersionId: uuidSchema,
  latestRevision: integerSchema,
  latestState: versionState,
  publishedVersionId: nullableUuid,
  publishedRevision: nullableInteger,
  versionCount: integerSchema,
  unitCount: integerSchema,
  updatedAt: instantSchema,
});

const detailSchema = recordSchemaOf({
  courseId: uuidSchema,
  title: textSchema,
  code: nullableText,
  publisherId: uuidSchema,
  publisherName: textSchema,
  versions: {
    type: 'array',
    maxItems: 200,
    items: recordSchemaOf({
      courseVersionId: uuidSchema,
      revision: integerSchema,
      title: textSchema,
      state: versionState,
      createdAt: instantSchema,
      publishedAt: nullableInstant,
      reviewDecision: nullableText,
    }),
  },
  units: {
    type: 'array',
    items: recordSchemaOf({
      unitId: uuidSchema,
      title: textSchema,
      position: integerSchema,
      lessonCount: integerSchema,
      activityCount: integerSchema,
    }),
  },
  adoptions: {
    type: 'array',
    maxItems: 200,
    items: recordSchemaOf({
      classId: uuidSchema,
      className: textSchema,
      courseVersionId: uuidSchema,
      revision: integerSchema,
    }),
  },
});

/** The selected organization must be the named one, organization-wide. */
function organizationCredential(
  request: FastifyRequest,
  organizationId: string,
) {
  const selection = readRequestSelection(request.headers);
  if (
    selection.organizationId &&
    selection.organizationId !== organizationId.toLowerCase()
  ) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  if (selection.operationId || selection.siteId) {
    throw new ApiError(
      403,
      'context_required',
      'Choose an organization-wide workspace for this action.',
    );
  }
  return bearerCredential(request.headers.authorization);
}

/**
 * The curriculum an organization publishes (migration 0157): the cards of
 * the curriculum screen and the curriculum detail screen.
 */
export function registerCurriculumLibraryRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createCurriculumLibraryService(database);

  app.get<{
    Params: { organizationId: string };
    Querystring: { limit?: number; cursor?: string; search?: string };
  }>(
    '/api/v1/organizations/:organizationId/curriculum',
    {
      schema: {
        operationId: 'listOrganizationCurriculum',
        tags: ['Programs'],
        summary: 'List the curriculum an organization publishes',
        description:
          'The courses whose publisher is the organization, each with its latest version, its latest published version, its number of versions and the units of its latest version. The most recently changed course comes first. The search matches the course title or code, ignoring case. Requires the curriculum library authority of the organization.',
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({ organizationId: uuidSchema }),
        querystring: {
          ...pageQuerySchema,
          properties: {
            ...pageQuerySchema.properties,
            search: { type: 'string', maxLength: 200 },
          },
        },
        response: { 200: collectionSchemaOf(courseSchema), ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId } = request.params;
      return service.listOrganizationCurriculum(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        request.query,
      );
    },
  );

  app.get<{
    Params: { organizationId: string; courseId: string };
  }>(
    '/api/v1/organizations/:organizationId/curriculum/:courseId',
    {
      schema: {
        operationId: 'getOrganizationCurriculum',
        tags: ['Programs'],
        summary: 'Read one course an organization publishes',
        description:
          "The course with its versions, newest revision first, and the latest review decision of each; the units of its latest version in order, with their lesson and activity counts; and the current curriculum adoptions of classes in the organization's own operations. A course of another organization is not found.",
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          courseId: uuidSchema,
        }),
        response: { 200: detailSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, courseId } = request.params;
      return service.getOrganizationCurriculum(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        courseId.toLowerCase(),
      );
    },
  );
}
