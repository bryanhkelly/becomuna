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

const ratioSchema = (a: string, b: string) =>
  ({
    ...recordSchemaOf({ [a]: integerSchema, [b]: integerSchema }),
    nullable: true,
  }) as const;

const programSchema = recordSchemaOf({
  programId: uuidSchema,
  title: textSchema,
  status: { type: 'string', enum: ['draft', 'active', 'retired'] },
  latestVersion: {
    ...recordSchemaOf({
      programVersionId: uuidSchema,
      revision: integerSchema,
      state: versionState,
      description: textSchema,
      publishedAt: nullableInstant,
    }),
    nullable: true,
  },
  offerings: {
    type: 'array',
    items: recordSchemaOf({
      offeringId: uuidSchema,
      title: textSchema,
      status: { type: 'string', enum: ['draft', 'available', 'withdrawn'] },
      offeringVersionId: nullableUuid,
      revision: nullableInteger,
      versionState: { ...versionState, nullable: true },
    }),
  },
  classes: {
    type: 'array',
    maxItems: 200,
    items: recordSchemaOf({
      classId: uuidSchema,
      title: textSchema,
      state: {
        type: 'string',
        enum: ['planned', 'active', 'completed', 'cancelled'],
      },
      deliveryMode: {
        type: 'string',
        enum: ['onsite', 'online_live', 'self_paced', 'blended', 'facilitated'],
      },
      capacity: nullableInteger,
      startsAt: nullableInstant,
      endsAt: nullableInstant,
      siteNames: { type: 'array', items: textSchema },
      enrolled: integerSchema,
      completed: integerSchema,
    }),
  },
  learners: {
    type: 'array',
    nullable: true,
    maxItems: 500,
    items: recordSchemaOf({
      personId: uuidSchema,
      name: textSchema,
      classId: uuidSchema,
      className: textSchema,
      state: { type: 'string', enum: ['pending', 'active', 'completed'] },
    }),
  },
  measures: recordSchemaOf({
    seats: ratioSchema('enrolled', 'capacity'),
    weeklyEnrollments: {
      type: 'array',
      maxItems: 8,
      items: recordSchemaOf({ weekStart: instantSchema, count: integerSchema }),
    },
    completion: ratioSchema('completed', 'ended'),
    attendance: ratioSchema('attended', 'recorded'),
  }),
});

const curriculumMeasuresSchema = recordSchemaOf({
  courseId: uuidSchema,
  classCount: integerSchema,
  learners: integerSchema,
  completion: ratioSchema('completed', 'ended'),
  adoptionsByVersion: {
    type: 'array',
    items: recordSchemaOf({
      courseVersionId: uuidSchema,
      revision: integerSchema,
      classes: integerSchema,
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

  app.get<{
    Params: { organizationId: string; courseId: string };
  }>(
    '/api/v1/organizations/:organizationId/curriculum/:courseId/measures',
    {
      schema: {
        operationId: 'getOrganizationCurriculumMeasures',
        tags: ['Programs'],
        summary: 'Read how one course an organization publishes is used',
        description:
          'For one course the organization publishes: the Classes in its own operations that currently adopt any version, the learners enrolled in them (pending, active or completed), completion of ended Classes as completed over completed, withdrawn and cancelled enrollments (null when no Class has ended), and current adoptions by version. A course of another organization is not found.',
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          courseId: uuidSchema,
        }),
        response: { 200: curriculumMeasuresSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, courseId } = request.params;
      return service.getOrganizationCurriculumMeasures(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        courseId.toLowerCase(),
      );
    },
  );

  app.get<{
    Params: { organizationId: string; programId: string };
  }>(
    '/api/v1/organizations/:organizationId/programs/:programId',
    {
      schema: {
        operationId: 'getOrganizationProgram',
        tags: ['Programs'],
        summary: 'Read one program an organization publishes',
        description:
          "The program with its latest version and description, its offerings and their latest versions, and the Classes of its deployments in the organization's own operations with schedule, delivery, capacity, site names and enrolled and completed counts. Measures: seats filled across planned and active Classes with a capacity, weekly new enrollments for eight weeks, completion of ended Classes and the attendance rate of recorded sessions; a measure with no basis is null. Learners are listed only for someone who manages the organization or writes enrollment, and the attendance rate is given only to someone who manages the organization or reads or writes attendance; otherwise both are null. A program of another organization is not found.",
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf({
          organizationId: uuidSchema,
          programId: uuidSchema,
        }),
        response: { 200: programSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { organizationId, programId } = request.params;
      return service.getOrganizationProgram(
        organizationCredential(request, organizationId),
        organizationId.toLowerCase(),
        programId.toLowerCase(),
      );
    },
  );
}
