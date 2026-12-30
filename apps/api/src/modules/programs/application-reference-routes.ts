import type { FastifyInstance } from 'fastify';
import {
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

/**
 * What a program asks its applicants beyond the shared details: its own
 * questions, and references from people who know them, such as a pastor. The
 * person asked needs no account; the emailed link is their only authority.
 */

const publicErrors = {
  400: errorSchema,
  404: errorSchema,
  422: errorSchema,
} as const;
const errors = {
  ...publicErrors,
  401: errorSchema,
  403: errorSchema,
  409: errorSchema,
} as const;
const security = [{ bearerAuth: [] }];
const text = { type: 'string' } as const;
const nullableText = { type: 'string', nullable: true } as const;
const flag = { type: 'boolean' } as const;
const deploymentParams = recordSchemaOf({ deploymentId: uuidSchema });
const applicationParams = recordSchemaOf({ applicationId: uuidSchema });
const referenceParams = recordSchemaOf({
  applicationId: uuidSchema,
  referenceId: uuidSchema,
});
const tokenParams = recordSchemaOf({ token: uuidSchema });

const questionKind = {
  type: 'string',
  enum: ['short', 'long', 'choice'],
} as const;
const relationship = {
  type: 'string',
  enum: ['pastor', 'church_leader', 'teacher', 'employer', 'other'],
} as const;
const recommendations = ['strongly', 'yes', 'with_reservations', 'no'] as const;
const referencesRequired = {
  type: 'integer',
  minimum: 0,
  maximum: 5,
} as const;
const revision = { type: 'integer', minimum: 0 } as const;

const requirementList = recordSchemaOf({
  revision,
  questions: {
    type: 'array',
    items: recordSchemaOf({
      id: uuidSchema,
      prompt: text,
      kind: questionKind,
      options: { type: 'array', items: text },
      required: flag,
    }),
  },
  referencesRequired,
  referenceGuidance: nullableText,
});

const questionList = recordSchemaOf({
  items: {
    type: 'array',
    items: recordSchemaOf({
      questionId: uuidSchema,
      prompt: text,
      kind: questionKind,
      options: { type: 'array', items: text },
      required: flag,
      answer: nullableText,
      asked: {
        ...flag,
        description:
          'False for an answer to a question the program no longer asks.',
      },
    }),
  },
});

const referenceList = recordSchemaOf({
  referencesRequired,
  mayRequest: {
    ...flag,
    description: 'The application is still undecided.',
  },
  items: {
    type: 'array',
    items: recordSchemaOf({
      referenceId: uuidSchema,
      name: text,
      email: text,
      relationship,
      state: { type: 'string', enum: ['requested', 'received', 'declined'] },
      requestedAt: { type: 'string', format: 'date-time' },
      respondedAt: { ...nullableText, format: 'date-time' },
      emailState: {
        type: 'string',
        enum: ['queued', 'sent', 'not_delivered'],
        description: 'The latest email that carries the link.',
      },
      open: { ...flag, description: 'The link still accepts an answer.' },
      mayRemind: flag,
      response: {
        type: 'object',
        nullable: true,
        additionalProperties: false,
        required: ['name', 'role', 'knownFor', 'recommendation', 'statement'],
        description:
          'What was written. Only for enrollment staff who are not the applicant or their guardian.',
        properties: {
          name: text,
          role: text,
          knownFor: text,
          recommendation: { type: 'string', enum: recommendations },
          statement: text,
        },
      },
    }),
  },
});

const requestView = recordSchemaOf({
  applicantName: text,
  programName: text,
  organizationName: text,
  refereeName: text,
  guidance: nullableText,
  state: { type: 'string', enum: ['requested', 'received', 'declined'] },
  canRespond: flag,
});

interface ReferenceRow {
  reference_id: string;
  name: string;
  email: string;
  relationship: string;
  state: string;
  requested_at: Date;
  responded_at: Date | null;
  email_state: string;
  may_remind: boolean;
  open: boolean;
  respondent_name: string | null;
  respondent_role: string | null;
  known_for: string | null;
  recommendation: string | null;
  statement: string | null;
}

export function registerApplicationReferenceRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const notFound = () =>
    new ApiError(404, 'not_found', 'The resource was not found.');

  /** One command on behalf of the signed-in person. */
  const command = (credential: string, query: string, values: unknown[]) =>
    withCommandAttributionBoundary(
      database,
      credential,
      false,
      (sql, principal) =>
        sql.query(query, [principal.sessionId, principal.digest, ...values]),
    );

  const requirements = (credential: string, deploymentId: string) =>
    withSessionSql(database, credential, true, async (sql) => {
      const row = requireVisibleResult(
        (
          await sql.query<{
            revision: number;
            references_required: number;
            reference_guidance: string | null;
            questions: {
              id: string;
              prompt: string;
              kind: string;
              options: string[];
              required: boolean;
            }[];
          }>(
            'SELECT * FROM becomuna_auth.admission_requirements_readback($1)',
            [deploymentId],
          )
        ).rows,
      );
      return {
        revision: row.revision,
        questions: row.questions,
        referencesRequired: row.references_required,
        referenceGuidance: row.reference_guidance,
      };
    });

  const references = (credential: string, applicationId: string) =>
    withSessionSql(database, credential, true, async (sql) => {
      const rules = requireVisibleResult(
        (
          await sql.query<{
            references_required: number;
            may_request: boolean;
          }>('SELECT * FROM becomuna_auth.application_reference_rules($1)', [
            applicationId,
          ])
        ).rows,
      );
      const { rows } = await sql.query<ReferenceRow>(
        'SELECT * FROM becomuna_auth.application_references_readback($1)',
        [applicationId],
      );
      return {
        referencesRequired: rules.references_required,
        mayRequest: rules.may_request,
        items: rows.map((row) => ({
          referenceId: row.reference_id,
          name: row.name,
          email: row.email,
          relationship: row.relationship,
          state: row.state,
          requestedAt: instant(row.requested_at),
          respondedAt: instant(row.responded_at),
          emailState: row.email_state,
          open: row.open,
          mayRemind: row.may_remind,
          response:
            row.statement === null
              ? null
              : {
                  name: row.respondent_name,
                  role: row.respondent_role,
                  knownFor: row.known_for,
                  recommendation: row.recommendation,
                  statement: row.statement,
                },
        })),
      };
    });

  /** Public: the emailed token is the only authority. */
  const requested = (token: string) =>
    database.run({ readOnly: true }, async (sql) => {
      const row = requireVisibleResult(
        (
          await sql.query<{
            applicant_name: string;
            program_name: string;
            organization_name: string;
            referee_name: string;
            guidance: string | null;
            state: string;
            can_respond: boolean;
          }>('SELECT * FROM becomuna_auth.application_reference_request($1)', [
            token,
          ])
        ).rows,
      );
      return {
        applicantName: row.applicant_name,
        programName: row.program_name,
        organizationName: row.organization_name,
        refereeName: row.referee_name,
        guidance: row.guidance,
        state: row.state,
        canRespond: row.can_respond,
      };
    });

  app.get(
    '/api/v1/deployments/:deploymentId/admission-requirements',
    {
      schema: {
        operationId: 'getAdmissionRequirements',
        tags: ['Programs'],
        description:
          'The questions a program asks its applicants and how many references it wants. For enrollment staff.',
        security,
        params: deploymentParams,
        response: { 200: requirementList, ...errors },
      },
    },
    async (request) =>
      requirements(
        bearerCredential(request.headers.authorization),
        request.params.deploymentId,
      ),
  );

  app.put(
    '/api/v1/deployments/:deploymentId/admission-requirements',
    {
      schema: {
        operationId: 'setAdmissionRequirements',
        tags: ['Programs'],
        description:
          'Replaces the questions and the reference settings. A question whose words, kind or choices change is asked anew. Answers already given stay with their applications, and submitted applications are not asked again.',
        security,
        params: deploymentParams,
        body: recordSchemaOf({
          expectedRevision: revision,
          questions: {
            type: 'array',
            maxItems: 40,
            items: recordSchemaOf({
              prompt: { type: 'string', minLength: 1, maxLength: 500 },
              kind: questionKind,
              options: {
                type: 'array',
                maxItems: 30,
                items: { type: 'string', minLength: 1, maxLength: 200 },
                description: 'The choices, for a choice question only.',
              },
              required: flag,
            }),
          },
          referencesRequired,
          referenceGuidance: {
            type: 'string',
            maxLength: 1000,
            nullable: true,
            description:
              'What the person giving a reference should write about.',
          },
        }),
        response: { 200: requirementList, ...errors },
      },
    },
    async (request) => {
      const credential = bearerCredential(request.headers.authorization);
      const { deploymentId } = request.params;
      const { body } = request;
      await command(
        credential,
        'SELECT becomuna_auth.set_admission_requirements($1,$2,$3,$4,$5,$6,$7)',
        [
          deploymentId,
          body.expectedRevision,
          JSON.stringify(body.questions),
          body.referencesRequired,
          body.referenceGuidance,
        ],
      );
      return requirements(credential, deploymentId);
    },
  );

  app.get(
    '/api/v1/applications/:applicationId/questions',
    {
      schema: {
        operationId: 'getApplicationQuestions',
        tags: ['Programs'],
        description:
          'The questions this program asks, with the answers in the application. Answers are saved with the application details.',
        security,
        params: applicationParams,
        response: { 200: questionList, ...errors },
      },
    },
    async (request) =>
      withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          const id = [request.params.applicationId];
          const access = await sql.query(
            'SELECT 1 FROM becomuna_auth.application_details_readback($1)',
            id,
          );
          if (!access.rows.length) throw notFound();
          const { rows } = await sql.query<{
            question_id: string;
            prompt: string;
            kind: string;
            options: string[];
            required: boolean;
            answer: string | null;
            asked: boolean;
          }>('SELECT * FROM becomuna_auth.application_questions($1)', id);
          return {
            items: rows.map(({ question_id: questionId, ...row }) => ({
              questionId,
              ...row,
            })),
          };
        },
      ),
  );

  app.get(
    '/api/v1/applications/:applicationId/references',
    {
      schema: {
        operationId: 'listApplicationReferences',
        tags: ['Programs'],
        description:
          'Who was asked for a reference and whether they answered. Only enrollment staff read what was written.',
        security,
        params: applicationParams,
        response: { 200: referenceList, ...errors },
      },
    },
    async (request) =>
      references(
        bearerCredential(request.headers.authorization),
        request.params.applicationId,
      ),
  );

  app.post(
    '/api/v1/applications/:applicationId/references',
    {
      schema: {
        operationId: 'requestApplicationReference',
        tags: ['Programs'],
        description:
          'Emails someone who knows the applicant a private link to write a reference. They need no account.',
        security,
        params: applicationParams,
        body: recordSchemaOf({
          name: { type: 'string', minLength: 1, maxLength: 160 },
          email: { type: 'string', minLength: 3, maxLength: 254 },
          relationship,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: referenceList, ...errors },
      },
    },
    async (request) => {
      const credential = bearerCredential(request.headers.authorization);
      const { applicationId } = request.params;
      const { body } = request;
      await command(
        credential,
        'SELECT becomuna_auth.request_application_reference($1,$2,$3,$4,$5,$6,$7)',
        [
          applicationId,
          deterministicId([
            'application-reference',
            applicationId.toLowerCase(),
            body.idempotencyKey,
          ]),
          body.name,
          body.email,
          body.relationship,
        ],
      );
      return references(credential, applicationId);
    },
  );

  app.post(
    '/api/v1/applications/:applicationId/references/:referenceId/reminder',
    {
      schema: {
        operationId: 'remindApplicationReference',
        tags: ['Programs'],
        description:
          'Sends the link again, at least three days after the last email and twice at most.',
        security,
        params: referenceParams,
        response: { 200: referenceList, ...errors },
      },
    },
    async (request) => {
      const credential = bearerCredential(request.headers.authorization);
      const { applicationId, referenceId } = request.params;
      await command(
        credential,
        'SELECT becomuna_auth.remind_application_reference($1,$2,$3,$4)',
        [applicationId, referenceId],
      );
      return references(credential, applicationId);
    },
  );

  app.post(
    '/api/v1/applications/:applicationId/references/:referenceId/withdrawal',
    {
      schema: {
        operationId: 'withdrawApplicationReference',
        tags: ['Programs'],
        description:
          'Takes back a request nobody answered. Its link stops working.',
        security,
        params: referenceParams,
        response: { 200: referenceList, ...errors },
      },
    },
    async (request) => {
      const credential = bearerCredential(request.headers.authorization);
      const { applicationId, referenceId } = request.params;
      await command(
        credential,
        'SELECT becomuna_auth.withdraw_application_reference($1,$2,$3,$4)',
        [applicationId, referenceId],
      );
      return references(credential, applicationId);
    },
  );

  app.get(
    '/api/v1/public/application-references/:token',
    {
      schema: {
        operationId: 'getPublicApplicationReference',
        tags: ['Programs'],
        summary: 'Read an emailed request for a reference',
        security: [],
        params: tokenParams,
        response: { 200: requestView, ...publicErrors },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      return requested(request.params.token);
    },
  );

  app.put(
    '/api/v1/public/application-references/:token/response',
    {
      schema: {
        operationId: 'answerPublicApplicationReference',
        tags: ['Programs'],
        summary: 'Write or decline a reference',
        description:
          'One answer for each request. Send null for reference to decline. What was written is never shown again here.',
        security: [],
        params: tokenParams,
        body: recordSchemaOf({
          reference: {
            type: 'object',
            nullable: true,
            additionalProperties: false,
            required: [
              'name',
              'role',
              'knownFor',
              'recommendation',
              'statement',
            ],
            properties: {
              name: { type: 'string', minLength: 1, maxLength: 160 },
              role: { type: 'string', minLength: 1, maxLength: 200 },
              knownFor: { type: 'string', minLength: 1, maxLength: 200 },
              recommendation: { type: 'string', enum: recommendations },
              statement: { type: 'string', minLength: 1, maxLength: 6000 },
            },
          },
        }),
        response: { 200: requestView, ...publicErrors },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      const { token } = request.params;
      const { reference } = request.body;
      const answered = await database.run({ readOnly: false }, (sql) =>
        sql.query<{ answered: boolean }>(
          'SELECT becomuna_auth.answer_application_reference($1,$2,$3,$4,$5,$6,$7) AS answered',
          [
            token,
            reference === null,
            reference?.name ?? null,
            reference?.role ?? null,
            reference?.knownFor ?? null,
            reference?.recommendation ?? null,
            reference?.statement ?? null,
          ],
        ),
      );
      if (!answered.rows[0]?.answered) throw notFound();
      return requested(token);
    },
  );
}
