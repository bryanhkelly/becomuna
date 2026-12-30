import type { FastifyInstance } from 'fastify';
import {
  requireOperationWorkspace,
  withCommandAttributionBoundary,
  withSessionSql,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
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
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { exitReasons, type ExitReason } from '../../foundation/exit-reasons.js';

/**
 * The record behind an application: its answers and signature, an applicant
 * the school enters itself, and leaving a program.
 */

/** What the applicant or their guardian agrees to by signing. */
export const applicationStatement =
  'The details in this application are true and complete, and I am the applicant or have the right to apply for them. Typing my name is my signature.';

const answers = {
  yearLevel: 80,
  previousSchool: 200,
  homeAddress: 500,
  contactPhone: 40,
  emergencyName: 160,
  emergencyPhone: 40,
  message: 4000,
} as const;
type Answer = keyof typeof answers;
const answerKeys = Object.keys(answers) as Answer[];

interface DetailsRow {
  application_id: string;
  revision: number;
  year_level: string | null;
  previous_school: string | null;
  home_address: string | null;
  contact_phone: string | null;
  emergency_name: string | null;
  emergency_phone: string | null;
  message: string | null;
  signed_name: string | null;
  signed_statement: string | null;
  signed_at: Date | null;
  editable: boolean;
  may_sign: boolean;
}

interface DetailsBody extends Record<Answer, string | null> {
  expectedRevision: number;
  signedName: string | null;
  answers?: { questionId: string; answer: string | null }[];
}

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;
const security = [{ bearerAuth: [] }];
const nullableText = { type: 'string', nullable: true } as const;
const text = { type: 'string' } as const;
const standardReason = { type: 'string', enum: exitReasons } as const;
/** One or the other; a code brings its own standard reason. */
const exitReason = { standardReason, exitCodeId: uuidSchema } as const;
const revision = { type: 'integer', minimum: 0 } as const;

const applicationParams = recordSchemaOf({ applicationId: uuidSchema });
const answerSchemas = Object.fromEntries(
  answerKeys.map((name) => [
    name,
    { type: 'string', maxLength: answers[name], nullable: true },
  ]),
) as Record<Answer, { type: 'string'; maxLength: number; nullable: true }>;

export function createAdmissionRecordService(database: Database) {
  /** One command that answers with a single row. */
  const command = <T extends object>(
    credential: string,
    query: string,
    values: unknown[],
  ) =>
    withCommandAttributionBoundary(
      database,
      credential,
      false,
      async (sql, principal) =>
        requireVisibleResult(
          (
            await sql.query<T>(query, [
              principal.sessionId,
              principal.digest,
              ...values,
            ])
          ).rows,
        ),
    );

  return {
    async details(credential: string, applicationId: string) {
      const row = await withSessionSql(
        database,
        credential,
        true,
        async (sql) =>
          requireVisibleResult(
            (
              await sql.query<DetailsRow>(
                'SELECT * FROM becomuna_auth.application_details_readback($1)',
                [applicationId],
              )
            ).rows,
          ),
      );
      return {
        applicationId: row.application_id,
        revision: row.revision,
        yearLevel: row.year_level,
        previousSchool: row.previous_school,
        homeAddress: row.home_address,
        contactPhone: row.contact_phone,
        emergencyName: row.emergency_name,
        emergencyPhone: row.emergency_phone,
        message: row.message,
        signedName: row.signed_name,
        signedAt: instant(row.signed_at),
        // What was signed, or what signing now would agree to.
        statement: row.signed_statement ?? applicationStatement,
        editable: row.editable,
        maySign: row.may_sign,
      };
    },

    async saveDetails(
      credential: string,
      applicationId: string,
      body: DetailsBody,
    ) {
      const row = await command<{
        application_id: string;
        revision: number;
        signed_at: Date | null;
      }>(
        credential,
        body.answers
          ? `SELECT * FROM becomuna_auth.save_application_with_answers(
               $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`
          : `SELECT * FROM becomuna_auth.save_application_details(
               $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          applicationId,
          body.expectedRevision,
          ...answerKeys.map((name) => body[name]),
          body.signedName,
          body.signedName?.trim() ? applicationStatement : null,
          ...(body.answers ? [JSON.stringify(body.answers)] : []),
        ],
      );
      return {
        applicationId: row.application_id,
        revision: row.revision,
        signedAt: instant(row.signed_at),
      };
    },

    enterApplicant(
      credential: string,
      operationId: string,
      body: {
        deploymentId: string;
        givenName: string;
        familyName: string;
        birthDate: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperationWorkspace(principal, operationId);
          const idOf = (kind: string) =>
            deterministicId([
              kind,
              operationId.toLowerCase(),
              body.deploymentId.toLowerCase(),
              body.idempotencyKey,
            ]);
          const row = requireVisibleResult(
            (
              await sql.query<{
                application_id: string;
                person_id: string;
                state: string;
              }>(
                'SELECT * FROM becomuna_auth.enter_applicant($1,$2,$3,$4,$5,$6,$7,$8,$9)',
                [
                  principal.sessionId,
                  principal.digest,
                  operationId,
                  body.deploymentId,
                  idOf('entered-applicant'),
                  idOf('entered-application'),
                  body.givenName,
                  body.familyName,
                  body.birthDate,
                ],
              )
            ).rows,
          );
          return {
            applicationId: row.application_id,
            personId: row.person_id,
            state: row.state,
          };
        },
      );
    },

    async enrollmentExit(credential: string, enrollmentId: string) {
      const row = await withSessionSql(
        database,
        credential,
        true,
        async (sql) =>
          requireVisibleResult(
            (
              await sql.query<{
                enrollment_id: string;
                kind: string;
                reason: string;
                destination: string | null;
                classes_ended: number;
                recorded_by_name: string;
                recorded_at: Date;
                standard_reason: ExitReason | null;
                exit_code_id: string | null;
                code: string | null;
                code_name: string | null;
              }>(
                `SELECT * FROM becomuna_auth.enrollment_exit_readback($1)
                  CROSS JOIN becomuna_auth.enrollment_exit_reason($1)`,
                [enrollmentId],
              )
            ).rows,
          ),
      );
      return {
        enrollmentId: row.enrollment_id,
        kind: row.kind,
        reason: row.reason,
        standardReason: row.standard_reason,
        code:
          row.exit_code_id && row.code && row.code_name
            ? { codeId: row.exit_code_id, code: row.code, name: row.code_name }
            : null,
        destination: row.destination,
        classesEnded: row.classes_ended,
        recordedBy: row.recorded_by_name,
        recordedAt: instant(row.recorded_at),
      };
    },

    async endEnrollment(
      credential: string,
      enrollmentId: string,
      body: {
        kind?: string;
        standardReason?: ExitReason;
        exitCodeId?: string;
        reason: string;
        destination: string | null;
        idempotencyKey: string;
      },
    ) {
      const exitId = deterministicId([
        'enrollment-exit',
        enrollmentId.toLowerCase(),
        body.idempotencyKey,
      ]);
      const { kind, standardReason: why, exitCodeId: code } = body;
      if (kind && (why ?? code))
        throw new ApiError(
          422,
          'invalid_request',
          'Give a standard reason or a code without a kind. It already says whether they transferred.',
        );
      const { reason, destination } = body;
      const call: [string, unknown[]] = kind
        ? [
            'SELECT * FROM becomuna_auth.end_program_enrollment($1,$2,$3,$4,$5,$6,$7)',
            [enrollmentId, exitId, kind, reason, destination],
          ]
        : [
            'SELECT * FROM becomuna_auth.end_program_enrollment_with_reason($1,$2,$3,$4,$5,$6,$7,$8)',
            [
              enrollmentId,
              exitId,
              why ?? null,
              code ?? null,
              reason,
              destination,
            ],
          ];
      const row = await command<{
        enrollment_id: string;
        state: string;
        classes_ended: number;
        ended_at: Date;
      }>(credential, ...call);
      return {
        enrollmentId: row.enrollment_id,
        state: row.state,
        classesEnded: row.classes_ended,
        endedAt: instant(row.ended_at),
      };
    },

    async setExitReason(
      credential: string,
      enrollmentId: string,
      body: { standardReason?: ExitReason; exitCodeId?: string },
    ) {
      await command<{ id: string }>(
        credential,
        'SELECT becomuna_auth.set_enrollment_exit_reason($1,$2,$3,$4,$5) AS id',
        [enrollmentId, body.standardReason ?? null, body.exitCodeId ?? null],
      );
      return { enrollmentId };
    },
  };
}

export function registerAdmissionRecordRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createAdmissionRecordService(database);
  const details = '/api/v1/applications/:applicationId/details';

  app.get(
    details,
    {
      schema: {
        operationId: 'getApplicationDetails',
        tags: ['Programs'],
        security,
        params: applicationParams,
        response: {
          200: recordSchemaOf({
            applicationId: uuidSchema,
            revision,
            ...Object.fromEntries(
              answerKeys.map((name) => [name, nullableText]),
            ),
            signedName: nullableText,
            signedAt: { ...nullableText, format: 'date-time' },
            statement: text,
            editable: { type: 'boolean' },
            maySign: { type: 'boolean' },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.details(
        bearerCredential(request.headers.authorization),
        request.params.applicationId,
      ),
  );

  app.put(
    details,
    {
      schema: {
        operationId: 'saveApplicationDetails',
        description:
          'Saves the answers of a draft application. A signed name signs the statement and covers these answers; any later change removes it.',
        tags: ['Programs'],
        security,
        params: applicationParams,
        body: recordSchemaOf(
          {
            expectedRevision: revision,
            ...answerSchemas,
            signedName: { type: 'string', maxLength: 160, nullable: true },
            answers: {
              type: 'array',
              maxItems: 40,
              description:
                'Every answer to the questions of this program; one left out is cleared. Leave the list out to keep the answers as they are.',
              items: recordSchemaOf({
                questionId: uuidSchema,
                answer: { type: 'string', maxLength: 4000, nullable: true },
              }),
            },
          },
          ['answers'],
        ),
        response: {
          200: recordSchemaOf({
            applicationId: uuidSchema,
            revision,
            signedAt: { ...nullableText, format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.saveDetails(
        bearerCredential(request.headers.authorization),
        request.params.applicationId,
        request.body,
      ),
  );

  app.post(
    '/api/v1/operations/:operationId/applicants',
    {
      schema: {
        operationId: 'enterApplicant',
        description:
          'Enrollment staff start a draft application for a person with no record here. Someone with the same name and birth date on record is a conflict.',
        tags: ['Programs'],
        security,
        params: recordSchemaOf({ operationId: uuidSchema }),
        body: recordSchemaOf({
          deploymentId: uuidSchema,
          givenName: { type: 'string', minLength: 1, maxLength: 80 },
          familyName: { type: 'string', minLength: 1, maxLength: 80 },
          birthDate: { type: 'string', format: 'date' },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: recordSchemaOf({
            applicationId: uuidSchema,
            personId: uuidSchema,
            state: text,
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.enterApplicant(
        bearerCredential(request.headers.authorization),
        request.params.operationId,
        request.body,
      ),
  );

  app.get(
    '/api/v1/enrollments/:enrollmentId/exit',
    {
      schema: {
        operationId: 'getProgramEnrollmentExit',
        description:
          'Why and how an enrollment ended, for enrollment staff. Not found when none is recorded.',
        tags: ['Programs'],
        security,
        params: recordSchemaOf({ enrollmentId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            enrollmentId: uuidSchema,
            kind: { type: 'string', enum: ['withdrawn', 'transferred'] },
            reason: text,
            standardReason: { ...standardReason, nullable: true },
            code: {
              ...recordSchemaOf({ codeId: uuidSchema, code: text, name: text }),
              nullable: true,
            },
            destination: nullableText,
            classesEnded: { type: 'integer' },
            recordedBy: text,
            recordedAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.enrollmentExit(
        bearerCredential(request.headers.authorization),
        request.params.enrollmentId,
      ),
  );

  app.post(
    '/api/v1/enrollments/:enrollmentId/exit',
    {
      schema: {
        operationId: 'endProgramEnrollment',
        description:
          "Enrollment staff record that a learner left the program. Class places end with it and all records are kept. Give a standard reason or one of the school's codes, which says whether they transferred; kind alone is for callers that have neither.",
        tags: ['Programs'],
        security,
        params: recordSchemaOf({ enrollmentId: uuidSchema }),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['reason', 'destination', 'idempotencyKey'],
          properties: {
            kind: { type: 'string', enum: ['withdrawn', 'transferred'] },
            ...exitReason,
            reason: { type: 'string', minLength: 1, maxLength: 2000 },
            destination: { type: 'string', maxLength: 200, nullable: true },
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: {
          200: recordSchemaOf({
            enrollmentId: uuidSchema,
            state: text,
            classesEnded: { type: 'integer' },
            endedAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.endEnrollment(
        bearerCredential(request.headers.authorization),
        request.params.enrollmentId,
        request.body,
      ),
  );

  app.put(
    '/api/v1/enrollments/:enrollmentId/exit/reason',
    {
      schema: {
        operationId: 'setProgramEnrollmentExitReason',
        description:
          'Sets or corrects the standard reason or state code of someone who left. It cannot turn a transfer into a withdrawal.',
        tags: ['Programs'],
        security,
        params: recordSchemaOf({ enrollmentId: uuidSchema }),
        body: {
          type: 'object',
          additionalProperties: false,
          properties: exitReason,
        },
        response: {
          200: recordSchemaOf({ enrollmentId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request) =>
      service.setExitReason(
        bearerCredential(request.headers.authorization),
        request.params.enrollmentId,
        request.body,
      ),
  );
}
