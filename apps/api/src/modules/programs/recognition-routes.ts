import type { FastifyInstance } from 'fastify';
import {
  withCommandAttributionBoundary,
  withSessionSql,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { requireVisibleResult } from '../../foundation/errors.js';
import {
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema,
  instant,
  pageInput,
  pageOf,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import {
  bearerCredential,
  deterministicId,
} from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

/**
 * Learning done elsewhere that counts toward a program requirement, and the
 * days a learner plans for what they still have. Progress itself is read from
 * the pathway; nothing here gives credit, a grade or an academic record.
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
const tags = ['Programs'];
const text = { type: 'string' } as const;
const nullableText = { type: 'string', nullable: true } as const;
const nullableUuid = { ...uuidSchema, nullable: true } as const;
const flag = { type: 'boolean' } as const;
const count = { type: 'integer', minimum: 0 } as const;
const day = { type: 'string', format: 'date' } as const;
const nullableDay = {
  type: 'string',
  nullable: true,
  description: 'A day where the program runs, as YYYY-MM-DD.',
} as const;
const reason = {
  type: 'string',
  minLength: 1,
  maxLength: 2000,
  pattern: '\\S',
} as const;
const state = {
  type: 'string',
  enum: ['requested', 'recognized', 'declined', 'withdrawn', 'ended'],
} as const;
const source = {
  type: 'string',
  enum: ['elsewhere', 'class', 'recognition'],
  description:
    'elsewhere: described by the learner. class: a class they completed in another program here. recognition: learning recognized in another program here.',
} as const;
const recognitionParams = recordSchemaOf({ recognitionId: uuidSchema });
const enrollmentParams = recordSchemaOf({ enrollmentId: uuidSchema });
const outcome = recordSchemaOf({ recognitionId: uuidSchema, state });

const recognition = recordSchemaOf({
  recognitionId: uuidSchema,
  requirementId: uuidSchema,
  title: text,
  state,
  source,
  learned: nullableText,
  where: nullableText,
  finishedOn: nullableDay,
  askedOn: nullableDay,
  decidedOn: nullableDay,
  reason: {
    ...nullableText,
    description: 'Why staff decided so. The learner reads it.',
  },
  evidenceSeen: {
    ...flag,
    description: 'Staff saw the original papers instead of a file.',
  },
  decidedBy: {
    ...nullableText,
    description: 'Who decided, for enrollment staff only.',
  },
  endedOn: nullableDay,
  endReason: nullableText,
  files: {
    type: 'array',
    items: recordSchemaOf({
      fileId: uuidSchema,
      name: text,
      contentType: text,
      size: { type: 'integer' },
      removable: flag,
    }),
  },
});

const choice = recordSchemaOf({
  requirementId: uuidSchema,
  classEnrollmentId: nullableUuid,
  recognitionId: nullableUuid,
  title: text,
  program: text,
  finishedOn: nullableDay,
});

type State = (typeof state.enum)[number];
type Source = (typeof source.enum)[number];

export function registerRecognitionRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const command = <Row extends object>(
    authorization: string | undefined,
    query: string,
    values: unknown[],
  ) =>
    withCommandAttributionBoundary(
      database,
      bearerCredential(authorization),
      false,
      async (sql, principal) =>
        requireVisibleResult(
          (
            await sql.query<Row>(query, [
              principal.sessionId,
              principal.digest,
              ...values,
            ])
          ).rows,
        ),
    );
  const outcomeOf = (row: { recognition_id: string; state: State }) => ({
    recognitionId: row.recognition_id,
    state: row.state,
  });

  app.get(
    '/api/v1/enrollments/:enrollmentId/recognitions',
    {
      schema: {
        operationId: 'readEnrollmentRecognitions',
        tags,
        description:
          'What was asked and decided about learning done elsewhere, and what the learner already finished here in another program that could count. For the learner, whoever enrolls for them, and staff who manage enrollment.',
        security,
        params: enrollmentParams,
        response: {
          200: recordSchemaOf({
            mayAsk: {
              ...flag,
              description: 'The enrollment is current.',
            },
            mayDecide: {
              ...flag,
              description:
                'The reader manages enrollment and is neither the learner nor their family.',
            },
            items: { type: 'array', items: recognition },
            choices: { type: 'array', items: choice },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          const row = requireVisibleResult(
            (
              await sql.query<{
                may_ask: boolean;
                may_decide: boolean;
                items: never[];
                choices: never[];
              }>('SELECT * FROM becomuna_auth.enrollment_recognitions($1)', [
                request.params.enrollmentId,
              ])
            ).rows,
          );
          return {
            mayAsk: row.may_ask,
            mayDecide: row.may_decide,
            items: row.items,
            choices: row.choices,
          };
        },
      ),
  );

  app.post(
    '/api/v1/enrollments/:enrollmentId/recognitions',
    {
      schema: {
        operationId: 'requestRequirementRecognition',
        tags,
        description:
          'Asks that a requirement the learner still has counts because of learning done elsewhere. Say what was learned and where, or name one of the choices: a class or a recognition the learner already has here. Files are added to the request until it is decided.',
        security,
        params: enrollmentParams,
        body: recordSchemaOf(
          {
            requirementId: uuidSchema,
            classEnrollmentId: uuidSchema,
            priorRecognitionId: uuidSchema,
            learned: reason,
            where: {
              type: 'string',
              minLength: 1,
              maxLength: 200,
              pattern: '\\S',
            },
            finishedOn: day,
            idempotencyKey: idempotencyKeySchema,
          },
          [
            'classEnrollmentId',
            'priorRecognitionId',
            'learned',
            'where',
            'finishedOn',
          ],
        ),
        response: {
          200: recordSchemaOf({ recognitionId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { body } = request;
      const enrollmentId = request.params.enrollmentId;
      const row = await command<{ id: string }>(
        request.headers.authorization,
        'SELECT becomuna_auth.request_requirement_recognition($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS id',
        [
          deterministicId([
            'requirement-recognition',
            enrollmentId.toLowerCase(),
            body.idempotencyKey,
          ]),
          enrollmentId,
          body.requirementId,
          body.classEnrollmentId ?? null,
          body.priorRecognitionId ?? null,
          body.learned ?? null,
          body.where ?? null,
          body.finishedOn ?? null,
        ],
      );
      return { recognitionId: row.id };
    },
  );

  app.post(
    '/api/v1/requirement-recognitions/:recognitionId/decision',
    {
      schema: {
        operationId: 'decideRequirementRecognition',
        tags,
        description:
          'Enrollment staff count earlier learning toward the requirement, or do not, with a reason the learner reads. To count it needs a file, a class or recognition here, or papers staff say they saw. Nobody decides about themselves or their own family. It never gives credit, a grade or an academic record.',
        security,
        params: recognitionParams,
        body: recordSchemaOf({
          recognize: flag,
          reason,
          evidenceSeen: flag,
        }),
        response: { 200: outcome, ...errors },
      },
    },
    async (request) =>
      outcomeOf(
        await command(
          request.headers.authorization,
          'SELECT * FROM becomuna_auth.decide_requirement_recognition($1,$2,$3,$4,$5,$6)',
          [
            request.params.recognitionId,
            request.body.recognize,
            request.body.reason,
            request.body.evidenceSeen,
          ],
        ),
      ),
  );

  app.post(
    '/api/v1/requirement-recognitions/:recognitionId/end',
    {
      schema: {
        operationId: 'endRequirementRecognition',
        tags,
        description:
          'Takes back a request that waits for a decision. Enrollment staff also end a recognition made by mistake, with a reason; a certificate earned with it is withdrawn first.',
        security,
        params: recognitionParams,
        body: recordSchemaOf({ reason }, ['reason']),
        response: { 200: outcome, ...errors },
      },
    },
    async (request) =>
      outcomeOf(
        await command(
          request.headers.authorization,
          'SELECT * FROM becomuna_auth.end_requirement_recognition($1,$2,$3,$4)',
          [request.params.recognitionId, request.body.reason ?? null],
        ),
      ),
  );

  app.get(
    '/api/v1/operations/:operationId/recognition-requests',
    {
      schema: {
        operationId: 'listRecognitionRequests',
        tags,
        description:
          'Requests to count earlier learning that wait for a decision, the longest wait first, for enrollment staff.',
        security,
        params: recordSchemaOf({ operationId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              recognitionId: uuidSchema,
              enrollmentId: uuidSchema,
              personId: uuidSchema,
              personName: text,
              deploymentId: uuidSchema,
              deploymentName: text,
              title: text,
              source,
              files: count,
              askedAt: { type: 'string', format: 'date-time' },
            }),
          ),
          ...errors,
        },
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
            recognition_id: string;
            enrollment_id: string;
            person_id: string;
            person_name: string;
            deployment_id: string;
            deployment_name: string;
            title: string;
            source: Source;
            files: number;
            asked_at: Date;
          }>(
            'SELECT * FROM becomuna_auth.list_recognition_requests($1,$2,$3)',
            [request.params.operationId, fetchLimit, after],
          );
          const page = pageOf(rows, limit, (row) => row.recognition_id);
          return {
            items: page.items.map((row) => ({
              recognitionId: row.recognition_id,
              enrollmentId: row.enrollment_id,
              personId: row.person_id,
              personName: row.person_name,
              deploymentId: row.deployment_id,
              deploymentName: row.deployment_name,
              title: row.title,
              source: row.source,
              files: row.files,
              askedAt: instant(row.asked_at),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
  );

  app.put(
    '/api/v1/enrollments/:enrollmentId/plan',
    {
      schema: {
        operationId: 'saveEnrollmentPlan',
        tags,
        description:
          'Keeps the day the learner means to take each requirement named here; null takes a day away. For the learner, whoever enrolls for them, and staff who manage enrollment. A requirement cannot be planned before one it waits for. The pathway returns the plan.',
        security,
        params: enrollmentParams,
        body: recordSchemaOf({
          steps: {
            type: 'array',
            minItems: 1,
            maxItems: 200,
            items: recordSchemaOf({
              assignmentId: uuidSchema,
              plannedOn: { ...day, nullable: true },
            }),
          },
        }),
        response: { 200: recordSchemaOf({ planned: count }), ...errors },
      },
    },
    (request) =>
      command<{ planned: number }>(
        request.headers.authorization,
        'SELECT becomuna_auth.save_enrollment_plan($1,$2,$3,$4::uuid[],$5::date[]) AS planned',
        [
          request.params.enrollmentId,
          request.body.steps.map((step) => step.assignmentId),
          request.body.steps.map((step) => step.plannedOn),
        ],
      ),
  );
}
