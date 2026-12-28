import type { FastifyInstance } from 'fastify';
import {
  withCommandAttributionBoundary,
  withSessionSql,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import {
  errorSchema,
  idempotencyKeySchema,
  instant,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import {
  bearerCredential,
  deterministicId,
} from '../../foundation/identity.js';
import {
  projectionPage,
  projectionPageProperties,
  projectionPageQuerySchema,
} from '../../foundation/projection-page.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

/**
 * Requests a learner or guardian sends the school: look at a grade again, or
 * correct a record. An answer changes nothing by itself.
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
const nullableId = { ...uuidSchema, nullable: true } as const;
const nullableInstant = {
  type: 'string',
  format: 'date-time',
  nullable: true,
} as const;
const words = { type: 'string', minLength: 1, maxLength: 2000 } as const;
const recordFields = [
  'name',
  'birth_date',
  'contact',
  'address',
  'guardian',
  'other',
] as const;
const receipt = recordSchemaOf({ requestId: uuidSchema });
const requestParams = recordSchemaOf({ requestId: uuidSchema });

interface RequestRow {
  request_id: string;
  kind: string;
  class_id: string | null;
  class_title: string | null;
  item_id: string | null;
  item_title: string | null;
  record_field: string | null;
  learner_id: string;
  learner_name: string;
  requested_by_name: string;
  message: string;
  state: string;
  reply: string | null;
  created_at: Date;
  answered_at: Date | null;
  may_answer: boolean;
  may_withdraw: boolean;
  cursor_at?: string;
}

export function registerLearnerRequestRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();

  /** Runs one request command, which answers with the request's id. */
  const command = async (
    credential: string,
    query: string,
    requestId: string,
    values: unknown[] = [],
  ) => {
    await withCommandAttributionBoundary(
      database,
      credential,
      false,
      (sql, principal) =>
        sql.query(query, [
          principal.sessionId,
          principal.digest,
          requestId,
          ...values,
        ]),
    );
    return { requestId };
  };

  app.get(
    '/api/v1/learner-requests',
    {
      schema: {
        operationId: 'listLearnerRequests',
        tags: ['Learning'],
        description:
          'Requests about a learner, open ones first. Name a class (grade reviews, for its graders), an operation (record corrections, for enrollment staff) or a learner (for the learner and their guardians). Each caller receives only what they may see. Uses a bounded continuation cursor.',
        security,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            classId: uuidSchema,
            operationId: uuidSchema,
            learnerId: uuidSchema,
            ...projectionPageQuerySchema.properties,
          },
        },
        response: {
          200: recordSchemaOf({
            ...projectionPageProperties,
            schools: {
              type: 'array',
              description:
                'For a named learner: the schools the caller may ask to correct their record.',
              items: recordSchemaOf({ operationId: uuidSchema, name: text }),
            },
            items: {
              type: 'array',
              items: recordSchemaOf({
                requestId: uuidSchema,
                kind: {
                  type: 'string',
                  enum: ['grade_review', 'record_correction'],
                },
                classId: nullableId,
                classTitle: nullableText,
                itemId: nullableId,
                itemTitle: nullableText,
                recordField: nullableText,
                learnerId: uuidSchema,
                learnerName: text,
                requestedBy: text,
                message: text,
                state: {
                  type: 'string',
                  enum: ['open', 'changed', 'unchanged', 'withdrawn'],
                },
                reply: nullableText,
                createdAt: { type: 'string', format: 'date-time' },
                answeredAt: nullableInstant,
                mayAnswer: { type: 'boolean' },
                mayWithdraw: { type: 'boolean' },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { classId, operationId, learnerId } = request.query;
      if (!classId && !operationId && !learnerId)
        throw new ApiError(
          400,
          'invalid_request',
          'Name a class, an operation or a learner.',
        );
      const filters = [classId ?? null, operationId ?? null, learnerId ?? null];
      const scope = JSON.stringify(['learner-requests', ...filters]);
      return withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          const page = await projectionPage(
            sql,
            request.query,
            scope,
            ['boolean', 'requiredTime', 'id'],
            'becomuna_auth.learner_requests_page(uuid,uuid,uuid,integer,boolean,timestamptz,uuid)',
            async (limit, after) =>
              (
                await sql.query<RequestRow>(
                  `SELECT f.*, to_char(f.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at
                FROM becomuna_auth.learner_requests_page($1,$2,$3,$4,$5,$6,$7) f`,
                  [...filters, limit, ...after],
                )
              ).rows,
            async () =>
              (
                await sql.query<RequestRow>(
                  'SELECT * FROM becomuna_auth.learner_requests_readback($1,$2,$3,200)',
                  filters,
                )
              ).rows,
            (row) => [row.state === 'open', row.cursor_at!, row.request_id],
            (row) => ({
              requestId: row.request_id,
              kind: row.kind,
              classId: row.class_id,
              classTitle: row.class_title,
              itemId: row.item_id,
              itemTitle: row.item_title,
              recordField: row.record_field,
              learnerId: row.learner_id,
              learnerName: row.learner_name,
              requestedBy: row.requested_by_name,
              message: row.message,
              state: row.state,
              reply: row.reply,
              createdAt: row.created_at.toISOString(),
              answeredAt: instant(row.answered_at),
              mayAnswer: row.may_answer,
              mayWithdraw: row.may_withdraw,
            }),
          );
          const schools = learnerId
            ? (
                await sql.query<{ operation_id: string; name: string }>(
                  'SELECT * FROM becomuna_auth.learner_record_holders($1)',
                  [learnerId],
                )
              ).rows
            : [];
          return {
            ...page,
            schools: schools.map((row) => ({
              operationId: row.operation_id,
              name: row.name,
            })),
          };
        },
      );
    },
  );

  const send = (
    credential: string,
    learnerId: string,
    idempotencyKey: string,
    values: unknown[],
  ) =>
    command(
      credential,
      'SELECT becomuna_auth.send_learner_request($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      deterministicId([
        'learner-request',
        learnerId.toLowerCase(),
        idempotencyKey,
      ]),
      values,
    );

  app.post(
    '/api/v1/learners/:learnerId/grade-review-requests',
    {
      schema: {
        operationId: 'requestGradeReview',
        tags: ['Learning'],
        description:
          'The learner, or a guardian who may see their grades, asks the teacher to look again at a released grade or at the class grade. One open request for each.',
        security,
        params: recordSchemaOf({ learnerId: uuidSchema }),
        body: recordSchemaOf(
          {
            classId: uuidSchema,
            itemId: uuidSchema,
            message: words,
            idempotencyKey: idempotencyKeySchema,
          },
          ['itemId'],
        ),
        response: { 200: receipt, ...errors },
      },
    },
    async (request) => {
      const { learnerId } = request.params;
      const { classId, itemId, message, idempotencyKey } = request.body;
      return send(
        bearerCredential(request.headers.authorization),
        learnerId,
        idempotencyKey,
        [
          'grade_review',
          learnerId,
          classId,
          itemId ?? null,
          null,
          null,
          message,
        ],
      );
    },
  );

  app.post(
    '/api/v1/learners/:learnerId/record-correction-requests',
    {
      schema: {
        operationId: 'requestRecordCorrection',
        tags: ['Learning'],
        description:
          'The learner, or a guardian who may act on their enrollment, asks the school to correct what it holds. One open request for each kind of detail.',
        security,
        params: recordSchemaOf({ learnerId: uuidSchema }),
        body: recordSchemaOf({
          operationId: uuidSchema,
          recordField: { type: 'string', enum: [...recordFields] },
          message: words,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: receipt, ...errors },
      },
    },
    async (request) => {
      const { learnerId } = request.params;
      const { operationId, recordField, message, idempotencyKey } =
        request.body;
      return send(
        bearerCredential(request.headers.authorization),
        learnerId,
        idempotencyKey,
        [
          'record_correction',
          learnerId,
          null,
          null,
          operationId,
          recordField,
          message,
        ],
      );
    },
  );

  app.post(
    '/api/v1/learner-requests/:requestId/answer',
    {
      schema: {
        operationId: 'answerLearnerRequest',
        tags: ['Learning'],
        description:
          'A grader of the class or enrollment staff answers. Say changed only after making the change where the grade or record is kept.',
        security,
        params: requestParams,
        body: recordSchemaOf({
          outcome: { type: 'string', enum: ['changed', 'unchanged'] },
          reply: words,
        }),
        response: { 200: receipt, ...errors },
      },
    },
    async (request) =>
      command(
        bearerCredential(request.headers.authorization),
        'SELECT becomuna_auth.answer_learner_request($1,$2,$3,$4,$5)',
        request.params.requestId,
        [request.body.outcome, request.body.reply],
      ),
  );

  app.post(
    '/api/v1/learner-requests/:requestId/withdrawal',
    {
      schema: {
        operationId: 'withdrawLearnerRequest',
        tags: ['Learning'],
        description: 'Whoever sent an unanswered request takes it back.',
        security,
        params: requestParams,
        response: { 200: receipt, ...errors },
      },
    },
    async (request) =>
      command(
        bearerCredential(request.headers.authorization),
        'SELECT becomuna_auth.withdraw_learner_request($1,$2,$3)',
        request.params.requestId,
      ),
  );
}
