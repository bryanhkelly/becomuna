import type { FastifyInstance } from 'fastify';
import {
  withCommandAttributionBoundary,
  withSessionSql,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import {
  collectionSchemaOf,
  errorSchema,
  pageInput,
  pageOf,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

/**
 * A program's pathway: what its author arranges, where one learner stands, and
 * who is on track. Every answer comes from the same evaluator.
 */

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;
const security = [{ bearerAuth: [] }];
const text = { type: 'string' } as const;
const nullableText = { type: 'string', nullable: true } as const;
const nullableUuid = { ...uuidSchema, nullable: true } as const;
const count = { type: 'integer', minimum: 0 } as const;
const flag = { type: 'boolean' } as const;
const day = {
  type: 'string',
  nullable: true,
  description: 'A day where the program runs, as YYYY-MM-DD.',
} as const;
const choose = {
  type: 'integer',
  minimum: 1,
  maximum: 100,
  nullable: true,
  description: 'How many of the section to complete. Null means all of them.',
} as const;
const position = { type: 'integer', minimum: 0, maximum: 1000 } as const;
const uuids = {
  type: 'array',
  items: uuidSchema,
  maxItems: 20,
  uniqueItems: true,
} as const;

const step = recordSchemaOf({
  assignmentId: uuidSchema,
  requirementId: uuidSchema,
  sectionId: nullableUuid,
  title: text,
  description: nullableText,
  state: {
    type: 'string',
    enum: ['assigned', 'satisfied', 'waived'],
    description:
      'The recorded decision. status says what it means today: a grade in an unfinished class leaves it in progress.',
  },
  status: {
    type: 'string',
    enum: [
      'completed',
      'recognized',
      'waived',
      'in_progress',
      'registered',
      'available',
      'waiting',
      'not_needed',
    ],
    description:
      'recognized: staff counted learning done elsewhere; no class was taken here. registered: the class has not started. waiting: an earlier requirement comes first. not_needed: the learner already chose enough in this section.',
  },
  waitingFor: {
    type: 'array',
    items: text,
    description: 'Earlier requirements that are not finished yet.',
  },
  late: {
    ...flag,
    description:
      'The due date, or the last day of the class they are in, has passed.',
  },
  classId: nullableUuid,
  classTitle: nullableText,
  classStartsOn: day,
  classEndsOn: day,
  registrationOpen: {
    ...flag,
    description: 'The class named here is open for registration.',
  },
  dueOn: day,
  completedOn: day,
  plannedOn: {
    ...day,
    description: 'When the learner means to take it. Not a due date.',
  },
  recognizedFrom: {
    ...nullableText,
    description: 'Where recognized learning was done.',
  },
  recognizedOn: day,
});

const pathway = recordSchemaOf({
  enrollmentId: uuidSchema,
  personId: uuidSchema,
  givenName: text,
  familyName: text,
  isSelf: flag,
  deploymentId: uuidSchema,
  deploymentName: text,
  state: text,
  met: count,
  needed: {
    ...count,
    description:
      'What it takes to finish: every required one, and as many as each section asks for.',
  },
  complete: flag,
  sections: {
    type: 'array',
    items: recordSchemaOf({
      sectionId: uuidSchema,
      title: text,
      choose,
      met: count,
      needed: count,
    }),
  },
  steps: { type: 'array', items: step },
  credentials: {
    type: 'array',
    description:
      'What finishing earns. Empty when the reader may not see this learner’s credentials.',
    items: recordSchemaOf({
      title: text,
      kind: {
        type: 'string',
        enum: ['completion_certificate', 'digital_badge'],
      },
      followsPathway: flag,
      automatic: flag,
      earnedOn: day,
    }),
  },
});

const setup = recordSchemaOf({
  offeringVersionId: uuidSchema,
  sections: {
    type: 'array',
    items: recordSchemaOf({
      sectionId: uuidSchema,
      title: text,
      choose,
      position,
    }),
  },
  requirements: {
    type: 'array',
    items: recordSchemaOf({
      requirementId: uuidSchema,
      title: text,
      description: nullableText,
      courseTitle: nullableText,
      metBy: { type: 'string', enum: ['course', 'competency'] },
      renewAfterDays: { type: 'integer', nullable: true },
      sectionId: nullableUuid,
      position,
      after: { type: 'array', items: uuidSchema },
      classes: {
        ...count,
        description: 'Classes of this program that teach the course.',
      },
      inUse: {
        ...flag,
        description: 'A learner has it, so it no longer moves or goes away.',
      },
    }),
  },
  credentials: {
    type: 'array',
    description: 'Awards earned by finishing the pathway.',
    items: recordSchemaOf({
      title: text,
      kind: {
        type: 'string',
        enum: ['completion_certificate', 'digital_badge'],
      },
      state: { type: 'string', enum: ['draft', 'published'] },
    }),
  },
  learnersMissing: {
    ...count,
    description:
      'Enrolled learners without one of the requirements. 0 for a reader who does not manage enrollment.',
  },
});

const progressStatus = {
  type: 'string',
  enum: [
    'on_track',
    'late',
    'behind_plan',
    'paused',
    'stalled',
    'not_started',
    'completed',
    'left',
    'no_requirements',
  ],
} as const;
type ProgressStatus = (typeof progressStatus.enum)[number];

const progress = recordSchemaOf({
  items: {
    type: 'array',
    items: recordSchemaOf({
      enrollmentId: uuidSchema,
      personId: uuidSchema,
      givenName: text,
      familyName: text,
      status: progressStatus,
      met: count,
      needed: count,
      lastCompletedOn: day,
      enrolledOn: day,
      currentTitle: nullableText,
      lateTitle: nullableText,
      returnsOn: {
        ...day,
        description: 'When a paused learner is expected back.',
      },
      plannedTitle: nullableText,
      plannedOn: day,
    }),
  },
  counts: recordSchemaOf({
    on_track: count,
    late: count,
    behind_plan: count,
    paused: count,
    stalled: count,
    not_started: count,
    completed: count,
    left: count,
    no_requirements: count,
  }),
  nextCursor: nullableText,
});

interface PathwayRow {
  enrollment_id: string;
  person_id: string;
  given_name: string | null;
  family_name: string | null;
  is_self: boolean;
  deployment_id: string;
  deployment_name: string;
  state: string;
  met: number;
  needed: number;
  complete: boolean;
  sections: never[];
  steps: never[];
  credentials: never[];
}

const pathwayOf = (row: PathwayRow) => ({
  enrollmentId: row.enrollment_id,
  personId: row.person_id,
  givenName: row.given_name ?? '',
  familyName: row.family_name ?? '',
  isSelf: row.is_self,
  deploymentId: row.deployment_id,
  deploymentName: row.deployment_name,
  state: row.state,
  met: row.met,
  needed: row.needed,
  complete: row.complete,
  sections: row.sections,
  steps: row.steps,
  credentials: row.credentials,
});

export function registerPathwayRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const notFound = () =>
    new ApiError(404, 'not_found', 'The resource was not found.');
  const command = <T extends object>(
    credential: string,
    query: string,
    values: unknown[],
  ) =>
    withCommandAttributionBoundary(
      database,
      credential,
      false,
      async (sql, principal) => {
        const { rows } = await sql.query<T>(query, [
          principal.sessionId,
          principal.digest,
          ...values,
        ]);
        if (!rows[0]) throw notFound();
        return rows[0];
      },
    );

  app.get(
    '/api/v1/me/program-pathways',
    {
      schema: {
        operationId: 'listMyProgramPathways',
        tags: ['Programs'],
        description:
          'Every program of the signed-in person and of those they enroll for, each with its whole pathway and what finishing earns.',
        security,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(pathway), ...errors },
      },
    },
    (request) => {
      const { limit, fetchLimit, after } = pageInput(request.query);
      return withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          const { rows } = await sql.query<PathwayRow>(
            'SELECT * FROM becomuna_auth.my_program_pathways($1,$2)',
            [fetchLimit, after],
          );
          const page = pageOf(rows, limit, (row) => row.enrollment_id);
          return {
            items: page.items.map(pathwayOf),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
  );

  app.get(
    '/api/v1/enrollments/:enrollmentId/pathway',
    {
      schema: {
        operationId: 'readEnrollmentPathway',
        tags: ['Programs'],
        description:
          'Where one learner stands in a program. For the learner, whoever enrolls for them, and staff who manage enrollment.',
        security,
        params: recordSchemaOf({ enrollmentId: uuidSchema }),
        response: { 200: pathway, ...errors },
      },
    },
    (request) =>
      withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          const { rows } = await sql.query<PathwayRow>(
            'SELECT * FROM becomuna_auth.enrollment_pathway($1)',
            [request.params.enrollmentId],
          );
          if (!rows[0]) throw notFound();
          return pathwayOf(rows[0]);
        },
      ),
  );

  app.get(
    '/api/v1/deployments/:deploymentId/pathway',
    {
      schema: {
        operationId: 'readProgramPathwaySetup',
        tags: ['Programs'],
        description:
          'The requirements of an offered program in order, the classes that teach them, and what finishing earns. For staff who read the catalog.',
        security,
        params: recordSchemaOf({ deploymentId: uuidSchema }),
        response: { 200: setup, ...errors },
      },
    },
    (request) =>
      withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          const { rows } = await sql.query<{
            offering_version_id: string;
            sections: never[];
            requirements: never[];
            credentials: never[];
            learners_missing: number;
          }>('SELECT * FROM becomuna_auth.deployment_pathway_setup($1)', [
            request.params.deploymentId,
          ]);
          const row = rows[0];
          if (!row) throw notFound();
          return {
            offeringVersionId: row.offering_version_id,
            sections: row.sections,
            requirements: row.requirements,
            credentials: row.credentials,
            learnersMissing: row.learners_missing,
          };
        },
      ),
  );

  app.put(
    '/api/v1/offering-versions/:offeringVersionId/requirement-sections/:sectionId',
    {
      schema: {
        operationId: 'saveRequirementSection',
        tags: ['Programs'],
        description:
          'Adds a section or changes it. How many to choose is settled once a learner has one of its requirements.',
        security,
        params: recordSchemaOf({
          offeringVersionId: uuidSchema,
          sectionId: uuidSchema,
        }),
        body: recordSchemaOf({
          operationId: uuidSchema,
          title: {
            type: 'string',
            minLength: 1,
            maxLength: 120,
            pattern: '\\S',
          },
          choose,
          position,
        }),
        response: { 200: recordSchemaOf({ sectionId: uuidSchema }), ...errors },
      },
    },
    async (request) => {
      const { offeringVersionId, sectionId } = request.params;
      const { operationId, title, choose: chosen, position: at } = request.body;
      const row = await command<{ id: string }>(
        bearerCredential(request.headers.authorization),
        'SELECT becomuna_auth.save_requirement_section($1,$2,$3,$4,$5,$6,$7,$8) AS id',
        [operationId, offeringVersionId, sectionId, title, chosen, at],
      );
      return { sectionId: row.id };
    },
  );

  app.delete(
    '/api/v1/requirement-sections/:sectionId',
    {
      schema: {
        operationId: 'removeRequirementSection',
        tags: ['Programs'],
        description: 'Removes an empty section.',
        security,
        params: recordSchemaOf({ sectionId: uuidSchema }),
        querystring: recordSchemaOf({ operationId: uuidSchema }),
        response: { 200: recordSchemaOf({ removed: flag }), ...errors },
      },
    },
    (request) =>
      command<{ removed: boolean }>(
        bearerCredential(request.headers.authorization),
        'SELECT becomuna_auth.remove_requirement_section($1,$2,$3,$4) AS removed',
        [request.query.operationId, request.params.sectionId],
      ),
  );

  app.put(
    '/api/v1/learning-requirements/:requirementId/arrangement',
    {
      schema: {
        operationId: 'arrangeLearningRequirement',
        tags: ['Programs'],
        description:
          'Puts a requirement in a section, or among those everyone completes, and names what comes first. Settled once a learner has the requirement.',
        security,
        params: recordSchemaOf({ requirementId: uuidSchema }),
        body: recordSchemaOf({
          operationId: uuidSchema,
          sectionId: nullableUuid,
          position,
          after: uuids,
        }),
        response: {
          200: recordSchemaOf({ requirementId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { operationId, sectionId, position: at, after } = request.body;
      const row = await command<{ id: string }>(
        bearerCredential(request.headers.authorization),
        'SELECT becomuna_auth.arrange_learning_requirement($1,$2,$3,$4,$5,$6,$7) AS id',
        [operationId, request.params.requirementId, sectionId, at, after],
      );
      return { requirementId: row.id };
    },
  );

  app.delete(
    '/api/v1/learning-requirements/:requirementId',
    {
      schema: {
        operationId: 'removeLearningRequirement',
        tags: ['Programs'],
        description:
          'Takes back a requirement added by mistake, while no learner has it and nothing waits for it.',
        security,
        params: recordSchemaOf({ requirementId: uuidSchema }),
        querystring: recordSchemaOf({ operationId: uuidSchema }),
        response: { 200: recordSchemaOf({ removed: flag }), ...errors },
      },
    },
    (request) =>
      command<{ removed: boolean }>(
        bearerCredential(request.headers.authorization),
        'SELECT becomuna_auth.remove_learning_requirement($1,$2,$3,$4) AS removed',
        [request.query.operationId, request.params.requirementId],
      ),
  );

  app.post(
    '/api/v1/deployments/:deploymentId/learning-requirement-provisions',
    {
      schema: {
        operationId: 'giveProgramRequirements',
        tags: ['Programs'],
        description:
          'Gives everyone enrolled the requirements they are missing, up to 200 learners at a time, and counts classes they already completed.',
        security,
        params: recordSchemaOf({ deploymentId: uuidSchema }),
        response: {
          200: recordSchemaOf({ updated: count, remaining: count }),
          ...errors,
        },
      },
    },
    (request) =>
      command<{ updated: number; remaining: number }>(
        bearerCredential(request.headers.authorization),
        'SELECT * FROM becomuna_auth.give_program_requirements($1,$2,$3)',
        [request.params.deploymentId],
      ),
  );

  app.get(
    '/api/v1/deployments/:deploymentId/program-progress',
    {
      schema: {
        operationId: 'listProgramProgress',
        tags: ['Programs'],
        description:
          'Everyone in an offered program and whether they are on track. late: a due date or the last day of their class has passed. behind_plan: a day the learner planned has passed and they have not started. paused: staff put the enrollment off to a later date. stalled: nothing under way, nothing planned and nothing finished for 30 days. For staff who manage enrollment.',
        security,
        params: recordSchemaOf({ deploymentId: uuidSchema }),
        querystring: {
          ...pageQuerySchema,
          properties: { ...pageQuerySchema.properties, status: progressStatus },
        },
        response: { 200: progress, ...errors },
      },
    },
    (request) => {
      const { limit, fetchLimit, after } = pageInput(request.query);
      return withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          const { rows } = await sql.query<{
            enrollment_id: string | null;
            person_id: string;
            given_name: string | null;
            family_name: string | null;
            status: ProgressStatus;
            met: number;
            needed: number;
            last_completed_on: string | null;
            enrolled_on: string | null;
            current_title: string | null;
            late_title: string | null;
            returns_on: string | null;
            planned_title: string | null;
            planned_on: string | null;
            counts: Partial<Record<ProgressStatus, number>>;
          }>(
            `SELECT enrollment_id, person_id, given_name, family_name, status, met, needed,
                    last_completed_on::text, enrolled_on::text, current_title, late_title,
                    returns_on::text, planned_title, planned_on::text, counts
             FROM becomuna_auth.deployment_learner_standing($1,$2,$3,$4)`,
            [
              request.params.deploymentId,
              request.query.status ?? null,
              fetchLimit,
              after,
            ],
          );
          const first = rows[0];
          if (!first) throw notFound();
          const page = pageOf(
            rows.flatMap((row) =>
              row.enrollment_id
                ? [{ ...row, enrollment_id: row.enrollment_id }]
                : [],
            ),
            limit,
            (row) => row.enrollment_id,
          );
          const number = (status: ProgressStatus) => first.counts[status] ?? 0;
          return {
            items: page.items.map((row) => ({
              enrollmentId: row.enrollment_id,
              personId: row.person_id,
              givenName: row.given_name ?? '',
              familyName: row.family_name ?? '',
              status: row.status,
              met: row.met,
              needed: row.needed,
              lastCompletedOn: row.last_completed_on,
              enrolledOn: row.enrolled_on,
              currentTitle: row.current_title,
              lateTitle: row.late_title,
              returnsOn: row.returns_on,
              plannedTitle: row.planned_title,
              plannedOn: row.planned_on,
            })),
            counts: {
              on_track: number('on_track'),
              late: number('late'),
              behind_plan: number('behind_plan'),
              paused: number('paused'),
              stalled: number('stalled'),
              not_started: number('not_started'),
              completed: number('completed'),
              left: number('left'),
              no_requirements: number('no_requirements'),
            },
            nextCursor: page.nextCursor,
          };
        },
      );
    },
  );
}
