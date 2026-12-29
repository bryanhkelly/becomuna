import { childRecordPrograms } from '../../foundation/child-records.js';
import type { FastifyInstance } from 'fastify';
import {
  withAttributedPrincipal,
  withSessionSql,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { requireMutationReceipt } from '../../foundation/errors.js';
import {
  errorSchema,
  idempotencyKeySchema,
  instant,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { commandId } from './command-id.js';

/**
 * Turning official records on for a program, what its students need to
 * graduate, and how far each one is.
 */

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;
const shared = { tags: ['SIS'], security: [{ bearerAuth: [] }] };
const text = { type: 'string' } as const;
const optionalText = { ...text, nullable: true } as const;
const flag = { type: 'boolean' } as const;
const label = { ...text, minLength: 1, maxLength: 200 } as const;
const moment = { ...text, format: 'date-time' } as const;
const credits = { ...text, pattern: '^[0-9]{1,4}(?:\\.[0-9]{1,3})?$' } as const;
const listOf = <const T extends object>(items: T) =>
  recordSchemaOf({ items: { type: 'array', items } as const });
const operationParams = recordSchemaOf({ operationId: uuidSchema });
const line = {
  title: label,
  subject: {
    ...text,
    minLength: 1,
    maxLength: 120,
    description:
      'Counts only credits awarded in this subject. Without it, every credit counts.',
  },
  credits: {
    ...credits,
    description: 'Without it, staff confirm the requirement themselves.',
  },
} as const;

export function registerOfficialRecordRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();

  app.get(
    '/api/v1/organizations/:organizationId/official-records',
    {
      schema: {
        ...shared,
        operationId: 'listOfficialRecordPrograms',
        description:
          'Which programs keep official grades, transcripts and diplomas. For organization managers.',
        params: recordSchemaOf({ organizationId: uuidSchema }),
        response: {
          200: listOf(
            recordSchemaOf({
              operationId: uuidSchema,
              operationName: text,
              enabled: flag,
              inUse: {
                ...flag,
                description:
                  'Records exist, so it can no longer be turned off.',
              },
              reviewerName: optionalText,
              reviewerRole: optionalText,
              reviewedOn: { ...optionalText, format: 'date' },
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) =>
      withAttributedPrincipal(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql, principal) => {
          const { rows } = await sql.query<{
            operation_id: string;
            operation_name: string;
            enabled: boolean;
            in_use: boolean;
            reviewer_name: string | null;
            reviewer_role: string | null;
            reviewed_on: string | null;
          }>(
            `SELECT operation_id, operation_name, enabled, in_use, reviewer_name,
               reviewer_role, reviewed_on::text
             FROM becomuna_auth.list_official_records($1,$2,$3)`,
            [
              principal.sessionId,
              principal.digest,
              request.params.organizationId,
            ],
          );
          return {
            items: rows.map((row) => ({
              operationId: row.operation_id,
              operationName: row.operation_name,
              enabled: row.enabled,
              inUse: row.in_use,
              reviewerName: row.reviewer_name,
              reviewerRole: row.reviewer_role,
              reviewedOn: row.reviewed_on,
            })),
          };
        },
      ),
  );

  app.put(
    '/api/v1/organizations/:organizationId/official-records/:operationId',
    {
      schema: {
        ...shared,
        operationId: 'setOfficialRecords',
        description:
          'Turns official records on with who reviewed it, or off while none exist. Turning them on lets registrars read and issue academic records.',
        params: recordSchemaOf({
          organizationId: uuidSchema,
          operationId: uuidSchema,
        }),
        body: recordSchemaOf(
          {
            enabled: flag,
            reviewerName: label,
            reviewerRole: label,
            reviewedOn: { ...text, format: 'date' },
            idempotencyKey: idempotencyKeySchema,
          },
          ['reviewerName', 'reviewerRole', 'reviewedOn'],
        ),
        response: { 200: recordSchemaOf({ enabled: flag }), ...errors },
      },
    },
    async (request) =>
      withAttributedPrincipal(
        database,
        bearerCredential(request.headers.authorization),
        false,
        async (sql, principal) => {
          const { organizationId, operationId } = request.params;
          const { body } = request;
          const id = commandId(
            principal.actorPersonId,
            'official-records:' + operationId,
            body.idempotencyKey,
          );
          const { rows } = await sql.query<{ id: string }>(
            'SELECT becomuna_auth.set_official_records($1,$2,$3,$4,$5,$6,$7,$8,$9) AS id',
            [
              principal.sessionId,
              principal.digest,
              organizationId,
              operationId,
              id,
              body.enabled,
              body.reviewerName ?? null,
              body.reviewerRole ?? null,
              body.reviewedOn ?? null,
            ],
          );
          requireMutationReceipt(rows[0]?.id, id);
          return { enabled: body.enabled };
        },
      ),
  );

  app.get(
    '/api/v1/operations/:operationId/graduation-requirements',
    {
      schema: {
        ...shared,
        operationId: 'listGraduationRequirements',
        description:
          'The graduation requirement lists of a program, newest first. For staff who keep its records.',
        params: operationParams,
        response: {
          200: listOf(
            recordSchemaOf({
              id: uuidSchema,
              revision: { type: 'integer', minimum: 1 },
              state: { ...text, enum: ['draft', 'published', 'retired'] },
              createdAt: moment,
              requirements: {
                type: 'array',
                items: recordSchemaOf({
                  title: text,
                  subject: optionalText,
                  credits: optionalText,
                }),
              },
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) =>
      withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          const { rows } = await sql.query<{
            requirement_set_id: string;
            revision: number;
            state: 'draft' | 'published' | 'retired';
            created_at: Date;
            lines: {
              title: string;
              subject: string | null;
              credits: string | null;
            }[];
          }>('SELECT * FROM becomuna_auth.list_graduation_requirements($1)', [
            request.params.operationId,
          ]);
          return {
            items: rows.map((row) => ({
              id: row.requirement_set_id,
              revision: row.revision,
              state: row.state,
              createdAt: instant(row.created_at),
              requirements: row.lines,
            })),
          };
        },
      ),
  );

  app.post(
    '/api/v1/operations/:operationId/graduation-requirements',
    {
      schema: {
        ...shared,
        operationId: 'publishGraduationRequirements',
        description:
          'Publishes a complete list and retires the one before it. A requirement keeps what staff confirmed while its title stays the same.',
        params: operationParams,
        body: recordSchemaOf({
          requirements: {
            type: 'array',
            minItems: 1,
            maxItems: 60,
            items: recordSchemaOf(line, ['subject', 'credits']),
          },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: recordSchemaOf({
            id: uuidSchema,
            revision: { type: 'integer', minimum: 1 },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      withAttributedPrincipal(
        database,
        bearerCredential(request.headers.authorization),
        false,
        async (sql, principal) => {
          const { operationId } = request.params;
          const id = commandId(
            principal.actorPersonId,
            'graduation-requirements:' + operationId,
            request.body.idempotencyKey,
          );
          const { rows } = await sql.query<{ revision: number }>(
            'SELECT becomuna_auth.publish_graduation_requirements($1,$2,$3,$4,$5) AS revision',
            [
              principal.sessionId,
              principal.digest,
              operationId,
              id,
              JSON.stringify(request.body.requirements),
            ],
          );
          return { id, revision: rows[0]?.revision ?? 1 };
        },
      ),
  );

  const studentParams = recordSchemaOf({
    operationId: uuidSchema,
    studentRecordId: uuidSchema,
  });
  app.get(
    '/api/v1/operations/:operationId/academic-students/:studentRecordId/graduation',
    {
      schema: {
        ...shared,
        operationId: 'getGraduationProgress',
        description:
          'A student against the published requirements. For the student, a verified guardian and staff who keep records. Empty when none are published.',
        params: studentParams,
        response: {
          200: recordSchemaOf({
            requirementSetId: { ...uuidSchema, nullable: true },
            requirements: {
              type: 'array',
              items: recordSchemaOf({
                id: uuidSchema,
                title: text,
                subject: optionalText,
                creditsRequired: optionalText,
                creditsEarned: text,
                met: flag,
                confirmation: {
                  ...recordSchemaOf({
                    id: uuidSchema,
                    note: text,
                    confirmedAt: moment,
                  }),
                  nullable: true,
                },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          const { rows } = await sql.query<{
            requirement_set_id: string;
            requirement_id: string;
            title: string;
            subject: string | null;
            credits_required: string | null;
            credits_earned: string;
            met: boolean;
            confirmation_id: string | null;
            confirmation_note: string | null;
            confirmed_at: Date | null;
          }>(
            `SELECT requirement_set_id, requirement_id, title, subject,
               trim_scale(credits_required)::text AS credits_required,
               trim_scale(credits_earned)::text AS credits_earned, met,
               confirmation_id, confirmation_note, confirmed_at
             FROM becomuna_auth.graduation_progress($1,$2)`,
            [request.params.studentRecordId, request.params.operationId],
          );
          return {
            requirementSetId: rows[0]?.requirement_set_id ?? null,
            requirements: rows.map((row) => ({
              id: row.requirement_id,
              title: row.title,
              subject: row.subject,
              creditsRequired: row.credits_required,
              creditsEarned: row.credits_earned,
              met: row.met,
              confirmation:
                row.confirmation_id && row.confirmed_at
                  ? {
                      id: row.confirmation_id,
                      note: row.confirmation_note ?? '',
                      confirmedAt: instant(row.confirmed_at),
                    }
                  : null,
            })),
          };
        },
      ),
  );

  const confirmed = recordSchemaOf({ confirmationId: uuidSchema });
  app.post(
    '/api/v1/operations/:operationId/academic-students/:studentRecordId/graduation/confirmations',
    {
      schema: {
        ...shared,
        operationId: 'confirmGraduationRequirement',
        description:
          'Records how a student met a requirement their credits do not show, such as service hours or work at another school.',
        params: studentParams,
        body: recordSchemaOf({
          requirementId: uuidSchema,
          note: { ...text, minLength: 1, maxLength: 500 },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: confirmed, ...errors },
      },
    },
    async (request) =>
      withAttributedPrincipal(
        database,
        bearerCredential(request.headers.authorization),
        false,
        async (sql, principal) => {
          const { operationId, studentRecordId } = request.params;
          const { requirementId, note, idempotencyKey } = request.body;
          const id = commandId(
            principal.actorPersonId,
            'graduation-confirmation:' + studentRecordId,
            idempotencyKey,
          );
          const { rows } = await sql.query<{ id: string }>(
            'SELECT becomuna_auth.confirm_graduation_requirement($1,$2,$3,$4,$5,$6,$7) AS id',
            [
              principal.sessionId,
              principal.digest,
              id,
              operationId,
              studentRecordId,
              requirementId,
              note,
            ],
          );
          requireMutationReceipt(rows[0]?.id, id);
          return { confirmationId: id };
        },
      ),
  );

  app.post(
    '/api/v1/graduation-confirmations/:confirmationId/withdrawal',
    {
      schema: {
        ...shared,
        operationId: 'withdrawGraduationConfirmation',
        description: 'Takes back a confirmation made in error.',
        params: confirmed,
        body: { type: 'object', additionalProperties: false, properties: {} },
        response: { 200: confirmed, ...errors },
      },
    },
    async (request) =>
      withAttributedPrincipal(
        database,
        bearerCredential(request.headers.authorization),
        false,
        async (sql, principal) => {
          const id = request.params.confirmationId;
          const { rows } = await sql.query<{ id: string }>(
            'SELECT becomuna_auth.withdraw_graduation_confirmation($1,$2,$3) AS id',
            [principal.sessionId, principal.digest, id],
          );
          requireMutationReceipt(rows[0]?.id, id);
          return { confirmationId: id };
        },
      ),
  );

  app.get(
    '/api/v1/operations/:operationId/my-official-records',
    {
      schema: {
        ...shared,
        operationId: 'listMyOfficialRecords',
        description:
          'The official record this school keeps for the signed-in learner, and for each child whose school has verified them as a guardian for academic records, with any diplomas.',
        params: operationParams,
        response: {
          200: listOf(
            recordSchemaOf({
              studentRecordId: uuidSchema,
              learnerId: uuidSchema,
              studentNumber: text,
              diplomas: {
                type: 'array',
                items: recordSchemaOf({
                  id: uuidSchema,
                  issuedAt: moment,
                  state: { ...text, enum: ['issued', 'revoked'] },
                }),
              },
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) =>
      withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          const { rows } = await sql.query<{
            student_record_id: string;
            learner_id: string;
            student_number: string;
            diplomas: {
              id: string;
              issuedAt: string;
              state: 'issued' | 'revoked';
            }[];
          }>('SELECT * FROM becomuna_auth.my_official_records($1)', [
            request.params.operationId,
          ]);
          return {
            items: rows.map((row) => ({
              studentRecordId: row.student_record_id,
              learnerId: row.learner_id,
              studentNumber: row.student_number,
              diplomas: row.diplomas.map((item) => ({
                ...item,
                issuedAt: instant(new Date(item.issuedAt)),
              })),
            })),
          };
        },
      ),
  );

  app.get(
    '/api/v1/me/children/:learnerId/record-programs',
    {
      schema: {
        ...shared,
        operationId: 'listChildRecordPrograms',
        description:
          'The programs whose records of this child the signed-in guardian may read. Academic records are report cards, transcripts and graduation; credentials are certificates and badges. Empty when no school has verified them.',
        params: recordSchemaOf({ learnerId: uuidSchema }),
        response: {
          200: listOf(
            recordSchemaOf({
              operationId: uuidSchema,
              operationName: text,
              issuerId: uuidSchema,
              issuerName: text,
              academicRecords: flag,
              credentials: flag,
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) =>
      withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => ({
          items: (await childRecordPrograms(sql, request.params.learnerId)).map(
            (row) => ({
              operationId: row.operation_id,
              operationName: row.operation_name,
              issuerId: row.issuer_id,
              issuerName: row.issuer_name,
              academicRecords: row.academic_records,
              credentials: row.credentials,
            }),
          ),
        }),
      ),
  );
}
