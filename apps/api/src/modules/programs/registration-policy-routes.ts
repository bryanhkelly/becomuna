import type { FastifyInstance } from 'fastify';
import {
  withCommandAttributionBoundary,
  withSessionSql,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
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
import {
  nextStepSchema,
  registrationPolicySchema,
  type NextStep,
  type RegistrationPolicy,
} from '../../foundation/registration-policy.js';

/**
 * How people get into an offered program: the rule staff choose, what one
 * person can do next, and the people invited by name and email. The database
 * holds every way in to the rule.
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
const tags = ['Programs'];
const text = { type: 'string' } as const;
const nullableText = { type: 'string', nullable: true } as const;
const flag = { type: 'boolean' } as const;
const count = { type: 'integer', minimum: 0 } as const;
const day = { type: 'string', format: 'date' } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;
const nullableTimestamp = { ...timestamp, nullable: true } as const;
const nullableId = { ...uuidSchema, nullable: true } as const;
const nullablePolicy = { ...registrationPolicySchema, nullable: true } as const;
const deploymentParams = recordSchemaOf({ deploymentId: uuidSchema });
const invitationParams = recordSchemaOf({ invitationId: uuidSchema });
const tokenParams = recordSchemaOf({ token: uuidSchema });
const reasonText = { type: 'string', minLength: 1, maxLength: 500 } as const;

const invitationStatuses = [
  'sent',
  'expired',
  'accepted',
  'joined',
  'declined',
  'withdrawn',
] as const;
type InvitationStatus = (typeof invitationStatuses)[number];
const invitationStatus = { type: 'string', enum: invitationStatuses } as const;

const policyView = recordSchemaOf({
  policy: nullablePolicy,
  chosenHere: flag,
  revision: count,
  history: {
    type: 'array',
    description: 'The latest 50 choices, newest first.',
    items: recordSchemaOf({
      revision: count,
      policy: registrationPolicySchema,
      reason: nullableText,
      chosenAt: timestamp,
      chosenBy: text,
    }),
  },
  seesPlacements: flag,
  placements: {
    type: 'array',
    description:
      'The latest 50 people staff placed past the rule, newest first. Empty for staff who do not work on enrollment.',
    items: recordSchemaOf({
      name: text,
      policy: registrationPolicySchema,
      reason: text,
      placedAt: timestamp,
      placedBy: text,
    }),
  },
});

const invitation = recordSchemaOf({
  invitationId: uuidSchema,
  name: text,
  email: text,
  status: invitationStatus,
  invitedAt: timestamp,
  invitedBy: text,
  expiresAt: timestamp,
  answeredAt: nullableTimestamp,
  acceptedBy: nullableText,
  personId: nullableId,
  personName: nullableText,
  emailState: { type: 'string', enum: ['queued', 'sent', 'not_delivered'] },
  mayResend: flag,
  mayWithdraw: flag,
  linkToken: {
    ...nullableId,
    description:
      'The token of the emailed link while it is open. Only someone signed in with the invited address can accept with it.',
  },
});

const publicInvitation = recordSchemaOf({
  deploymentId: uuidSchema,
  programId: nullableId,
  programName: text,
  organizationName: text,
  summary: nullableText,
  name: text,
  email: text,
  message: nullableText,
  status: invitationStatus,
  expiresAt: timestamp,
  startsAt: nullableTimestamp,
  endsAt: nullableTimestamp,
  timeZone: nullableText,
  siteNames: { type: 'array', items: text },
});

interface InvitationRow {
  invitation_id: string;
  name: string;
  email: string;
  status: InvitationStatus;
  invited_at: Date;
  invited_by: string;
  expires_at: Date;
  answered_at: Date | null;
  accepted_by: string | null;
  person_id: string | null;
  person_name: string | null;
  email_state: 'queued' | 'sent' | 'not_delivered';
  may_resend: boolean;
  may_withdraw: boolean;
  access_token: string | null;
}

export function registerRegistrationPolicyRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const read = <T>(
    authorization: string | undefined,
    work: (sql: Sql) => Promise<T>,
  ) =>
    withSessionSql(database, bearerCredential(authorization), true, (sql) =>
      work(sql),
    );
  /** One command on behalf of the signed-in person. */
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
        (
          await sql.query<Row>(query, [
            principal.sessionId,
            principal.digest,
            ...values,
          ])
        ).rows,
    );
  const requireEnrollmentStaff = async (sql: Sql, deploymentId: string) => {
    const { rows } = await sql.query<{ allowed: boolean }>(
      'SELECT becomuna_auth.may_write_enrollment($1) AS allowed',
      [deploymentId],
    );
    if (!rows[0]?.allowed)
      throw new ApiError(
        403,
        'forbidden',
        'Only enrollment staff of this program can see who is invited.',
      );
  };

  app.get(
    '/api/v1/deployments/:deploymentId/registration-policy',
    {
      schema: {
        operationId: 'getRegistrationPolicy',
        summary: 'How people get into a program, for the staff who choose it',
        description:
          'The policy is null while nobody chose one; the program then follows the rules it had before. chosenHere tells whether it was chosen for this offered program or came from Program Studio.',
        tags,
        security,
        params: deploymentParams,
        response: { 200: policyView, ...errors },
      },
    },
    async (request) =>
      read(request.headers.authorization, async (sql) => {
        const row = requireVisibleResult(
          (
            await sql.query<{
              policy: RegistrationPolicy | null;
              chosen_here: boolean;
              revision: number;
              history: {
                revision: number;
                policy: RegistrationPolicy;
                reason: string | null;
                chosenAt: string;
                chosenBy: string;
              }[];
              placements: {
                name: string;
                policy: RegistrationPolicy;
                reason: string;
                placedAt: string;
                placedBy: string;
              }[];
              sees_placements: boolean;
            }>('SELECT * FROM becomuna_auth.registration_policy_record($1)', [
              request.params.deploymentId,
            ])
          ).rows,
        );
        return {
          policy: row.policy,
          chosenHere: row.chosen_here,
          revision: row.revision,
          history: row.history.map((entry) => ({
            ...entry,
            chosenAt: instant(new Date(entry.chosenAt)),
          })),
          seesPlacements: row.sees_placements,
          placements: row.placements.map((entry) => ({
            ...entry,
            placedAt: instant(new Date(entry.placedAt)),
          })),
        };
      }),
  );

  app.put(
    '/api/v1/deployments/:deploymentId/registration-policy',
    {
      schema: {
        operationId: 'setRegistrationPolicy',
        summary: 'Choose how people get into a program',
        description:
          'Applies to everyone who has not joined yet, whichever way they come in. Whoever is already in, or was in line for a class before, keeps their place. Every choice is kept.',
        tags,
        security,
        params: deploymentParams,
        body: recordSchemaOf(
          {
            policy: registrationPolicySchema,
            reason: reasonText,
            expectedRevision: count,
          },
          ['reason'],
        ),
        response: { 200: recordSchemaOf({ revision: count }), ...errors },
      },
    },
    async (request) => {
      const { policy, reason, expectedRevision } = request.body;
      const row = requireVisibleResult(
        await command<{ revision: number }>(
          request.headers.authorization,
          'SELECT becomuna_auth.set_registration_policy($1,$2,$3,$4,$5,$6) AS revision',
          [
            request.params.deploymentId,
            expectedRevision,
            policy,
            reason ?? null,
          ],
        ),
      );
      return { revision: row.revision };
    },
  );

  app.get(
    '/api/v1/deployments/:deploymentId/access',
    {
      schema: {
        operationId: 'getProgramAccess',
        summary: 'What someone can do next to get into a program',
        description:
          'For the signed-in person, or a child whose enrollment they handle. offerId is the offer that lets them in, invitationToken an open invitation sent to an address they verified.',
        tags,
        security,
        params: deploymentParams,
        querystring: recordSchemaOf({ personId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            policy: nullablePolicy,
            step: nextStepSchema,
            opensAt: nullableTimestamp,
            closesAt: nullableTimestamp,
            timeZone: nullableText,
            offerId: nullableId,
            invitationToken: nullableId,
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      read(request.headers.authorization, async (sql) => {
        const row = requireVisibleResult(
          (
            await sql.query<{
              policy: RegistrationPolicy | null;
              step: NextStep;
              opens_at: Date | null;
              closes_at: Date | null;
              time_zone: string | null;
              offer_id: string | null;
              invitation_token: string | null;
            }>('SELECT * FROM becomuna_auth.program_access($1,$2)', [
              request.params.deploymentId,
              request.query.personId,
            ])
          ).rows,
        );
        return {
          policy: row.policy,
          step: row.step,
          opensAt: instant(row.opens_at),
          closesAt: instant(row.closes_at),
          timeZone: row.time_zone,
          offerId: row.offer_id,
          invitationToken: row.invitation_token,
        };
      }),
  );

  app.post(
    '/api/v1/deployments/:deploymentId/invitations',
    {
      schema: {
        operationId: 'inviteToProgram',
        summary: 'Invite people to a program by name and email',
        description:
          'Each person gets an email with a link of their own. Every line is answered on its own, so one wrong address does not stop the others. The program must be by invitation.',
        tags,
        security,
        params: deploymentParams,
        body: recordSchemaOf(
          {
            people: {
              type: 'array',
              minItems: 1,
              maxItems: 200,
              items: recordSchemaOf({
                name: { type: 'string', maxLength: 400 },
                email: { type: 'string', maxLength: 400 },
              }),
            },
            message: { type: 'string', minLength: 1, maxLength: 1000 },
            expiresOn: {
              ...day,
              description:
                'The last day of the invitation, where the program runs.',
            },
            idempotencyKey: idempotencyKeySchema,
          },
          ['message'],
        ),
        response: {
          200: recordSchemaOf({
            results: {
              type: 'array',
              items: recordSchemaOf({
                line: { type: 'integer', minimum: 1 },
                name: text,
                email: text,
                outcome: {
                  type: 'string',
                  enum: [
                    'invited',
                    'already_invited',
                    'already_accepted',
                    'not_valid',
                  ],
                },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { people, message, expiresOn, idempotencyKey } = request.body;
      const { deploymentId } = request.params;
      const results = await command<{
        line: number;
        name: string;
        email: string;
        outcome:
          'invited' | 'already_invited' | 'already_accepted' | 'not_valid';
      }>(
        request.headers.authorization,
        `SELECT line, name, email, outcome
           FROM becomuna_auth.invite_to_program($1,$2,$3,$4,$5::jsonb,$6,$7) ORDER BY line`,
        [
          deploymentId,
          deterministicId([
            'program-invitations',
            deploymentId.toLowerCase(),
            idempotencyKey,
          ]),
          JSON.stringify(people),
          message ?? null,
          expiresOn,
        ],
      );
      return { results };
    },
  );

  app.get(
    '/api/v1/deployments/:deploymentId/invitations',
    {
      schema: {
        operationId: 'listProgramInvitations',
        summary: 'Everyone invited to a program, newest first',
        tags,
        security,
        params: deploymentParams,
        querystring: recordSchemaOf(
          {
            ...pageQuerySchema.properties,
            status: invitationStatus,
            search: { type: 'string', maxLength: 200 },
          },
          ['limit', 'cursor', 'status', 'search'],
        ),
        response: { 200: collectionSchemaOf(invitation), ...errors },
      },
    },
    async (request) => {
      const input = pageInput(request.query);
      const { deploymentId } = request.params;
      return read(request.headers.authorization, async (sql) => {
        await requireEnrollmentStaff(sql, deploymentId);
        const { rows } = await sql.query<InvitationRow>(
          'SELECT * FROM becomuna_auth.list_program_invitations($1,$2,$3,$4,$5)',
          [
            deploymentId,
            request.query.status ?? null,
            request.query.search ?? null,
            input.fetchLimit,
            input.after,
          ],
        );
        return pageOf(
          rows.map((row) => ({
            invitationId: row.invitation_id,
            name: row.name,
            email: row.email,
            status: row.status,
            invitedAt: instant(row.invited_at),
            invitedBy: row.invited_by,
            expiresAt: instant(row.expires_at),
            answeredAt: instant(row.answered_at),
            acceptedBy: row.accepted_by || null,
            personId: row.person_id,
            personName: row.person_name || null,
            emailState: row.email_state,
            mayResend: row.may_resend,
            mayWithdraw: row.may_withdraw,
            linkToken: row.access_token,
          })),
          input.limit,
          (row) => row.invitationId,
        );
      });
    },
  );

  app.get(
    '/api/v1/deployments/:deploymentId/invitations/summary',
    {
      schema: {
        operationId: 'getProgramInvitationSummary',
        summary: 'How many people are invited to a program, by state',
        tags,
        security,
        params: deploymentParams,
        response: {
          200: recordSchemaOf(
            Object.fromEntries(
              invitationStatuses.map((status) => [status, count]),
            ) as Record<InvitationStatus, typeof count>,
          ),
          ...errors,
        },
      },
    },
    async (request) => {
      const { deploymentId } = request.params;
      return read(request.headers.authorization, async (sql) => {
        await requireEnrollmentStaff(sql, deploymentId);
        const { rows } = await sql.query<{
          status: InvitationStatus;
          people: number;
        }>('SELECT * FROM becomuna_auth.count_program_invitations($1)', [
          deploymentId,
        ]);
        const people = new Map(rows.map((row) => [row.status, row.people]));
        return {
          sent: people.get('sent') ?? 0,
          expired: people.get('expired') ?? 0,
          accepted: people.get('accepted') ?? 0,
          joined: people.get('joined') ?? 0,
          declined: people.get('declined') ?? 0,
          withdrawn: people.get('withdrawn') ?? 0,
        };
      });
    },
  );

  app.post(
    '/api/v1/program-invitations/:invitationId/resend',
    {
      schema: {
        operationId: 'resendProgramInvitation',
        summary: 'Send an invitation again, open until the day given',
        tags,
        security,
        params: invitationParams,
        body: recordSchemaOf({ expiresOn: day }),
        response: {
          200: recordSchemaOf({ invitationId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request) => {
      const row = requireVisibleResult(
        await command<{ id: string }>(
          request.headers.authorization,
          'SELECT becomuna_auth.resend_program_invitation($1,$2,$3,$4) AS id',
          [request.params.invitationId, request.body.expiresOn],
        ),
      );
      return { invitationId: row.id };
    },
  );

  app.post(
    '/api/v1/program-invitations/:invitationId/withdraw',
    {
      schema: {
        operationId: 'withdrawProgramInvitation',
        summary: 'Take an invitation back until the person has joined',
        tags,
        security,
        params: invitationParams,
        response: {
          200: recordSchemaOf({ invitationId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request) => {
      const row = requireVisibleResult(
        await command<{ id: string }>(
          request.headers.authorization,
          'SELECT becomuna_auth.withdraw_program_invitation($1,$2,$3) AS id',
          [request.params.invitationId],
        ),
      );
      return { invitationId: row.id };
    },
  );

  app.post(
    '/api/v1/program-invitations/accept',
    {
      schema: {
        operationId: 'acceptProgramInvitation',
        summary: 'Accept an invitation for yourself or your child',
        description:
          'The signed-in person must have verified the email address the invitation was sent to. Accepting opens registration; choosing a class is the next step.',
        tags,
        security,
        body: recordSchemaOf({ token: uuidSchema, personId: uuidSchema }),
        response: {
          200: recordSchemaOf({ invitationId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request) => {
      const row = requireVisibleResult(
        await command<{ id: string }>(
          request.headers.authorization,
          'SELECT becomuna_auth.accept_program_invitation($1,$2,$3,$4) AS id',
          [request.body.token, request.body.personId],
        ),
      );
      return { invitationId: row.id };
    },
  );

  /** What the emailed link shows. */
  const invited = async (token: string) => {
    const { rows } = await database.run({ readOnly: true }, (sql) =>
      sql.query<{
        deployment_id: string;
        program_id: string | null;
        program_name: string;
        organization_name: string;
        name: string;
        email: string;
        message: string | null;
        status: InvitationStatus;
        expires_at: Date;
        starts_at: Date | null;
        ends_at: Date | null;
        time_zone: string | null;
        site_names: string[];
        summary: string | null;
      }>('SELECT * FROM becomuna_auth.program_invitation_view($1)', [token]),
    );
    const row = requireVisibleResult(rows);
    return {
      deploymentId: row.deployment_id,
      programId: row.program_id,
      programName: row.program_name,
      organizationName: row.organization_name,
      summary: row.summary,
      name: row.name,
      email: row.email,
      message: row.message,
      status: row.status,
      expiresAt: instant(row.expires_at),
      startsAt: instant(row.starts_at),
      endsAt: instant(row.ends_at),
      timeZone: row.time_zone,
      siteNames: row.site_names,
    };
  };

  app.get(
    '/api/v1/public/program-invitations/:token',
    {
      schema: {
        operationId: 'getPublicProgramInvitation',
        summary: 'Read an emailed invitation to a program',
        tags,
        security: [],
        params: tokenParams,
        response: { 200: publicInvitation, ...publicErrors },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      return invited(request.params.token);
    },
  );

  app.post(
    '/api/v1/public/program-invitations/:token/decline',
    {
      schema: {
        operationId: 'declinePublicProgramInvitation',
        summary: 'Say no to an invitation to a program',
        tags,
        security: [],
        params: tokenParams,
        response: { 200: publicInvitation, ...publicErrors },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      const { token } = request.params;
      const { rows } = await database.run({ readOnly: false }, (sql) =>
        sql.query<{ declined: boolean }>(
          'SELECT becomuna_auth.decline_program_invitation($1) AS declined',
          [token],
        ),
      );
      if (!rows[0]?.declined)
        throw new ApiError(404, 'not_found', 'The resource was not found.');
      return invited(token);
    },
  );
}
