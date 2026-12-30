import type { FastifyInstance, FastifyRequest } from 'fastify';
import { readOrganizationHeader } from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import {
  actorSchema,
  collectionSchemaOf,
  contextGrantSchema,
  errorSchema,
  guardianAuthorityScopeSchema,
  idempotencyKeySchema,
  organizationSchema,
  recordSchemaOf,
  representationSchema,
  uuidSchema,
  workspaceSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { IdentityService } from './service.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const sessionSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'accountId',
    'personId',
    'givenName',
    'familyName',
    'sessionId',
    'expiresAt',
    'authenticationMethod',
    'context',
    'actor',
    'representation',
    'workspace',
    'organizations',
  ],
  properties: {
    credential: { type: 'string' },
    accountId: uuidSchema,
    personId: uuidSchema,
    givenName: { type: 'string' },
    familyName: { type: 'string' },
    sessionId: uuidSchema,
    expiresAt: { type: 'string' },
    authenticationMethod: { type: 'string' },
    context: contextGrantSchema,
    actor: actorSchema,
    representation: representationSchema,
    workspace: workspaceSchema,
    organizations: {
      type: 'array',
      items: organizationSchema,
    },
  },
} as const;

/** Random per-browser marker the web client sends at sign-in. Only its digest
 * is stored, to recognize a device the account has used before. */
function deviceMarker(request: FastifyRequest): string | undefined {
  const value = request.headers['x-becomuna-device'];
  return typeof value === 'string' ? value : undefined;
}

const confirmationStateSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['confirmed', 'confirmedUntil', 'canConfirmWithPassword'],
  properties: {
    confirmed: { type: 'boolean' },
    confirmedUntil: { type: 'string' },
    canConfirmWithPassword: { type: 'boolean' },
  },
} as const;

const confirmationErrors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  409: errorSchema,
  429: errorSchema,
  500: errorSchema,
  503: errorSchema,
} as const;

const confirmationReceiptSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['confirmedUntil'],
  properties: { confirmedUntil: { type: 'string' } },
} as const;

/** The sign-in error for an account with two-step verification: the
 * password was accepted and a code was emailed. It extends the common error
 * body, so the success contract of createAuthSession is unchanged. */
const signInRefusalSchema = {
  ...errorSchema,
  properties: {
    ...errorSchema.properties,
    twoStep: {
      type: 'object',
      additionalProperties: false,
      required: ['challengeId', 'method', 'destination', 'expiresAt'],
      description:
        "Present only with code 'two_step_required'. Finish with createTwoStepSession.",
      properties: {
        challengeId: uuidSchema,
        method: { type: 'string', enum: ['email_otp'] },
        destination: {
          type: 'string',
          description: 'The masked sign-in email the code was sent to.',
        },
        expiresAt: { type: 'string' },
      },
    },
  },
} as const;

function selectedOrganization(request: FastifyRequest): string | undefined {
  return readOrganizationHeader(request.headers['x-becomuna-organization']);
}

export function registerIdentityRoutes(
  server: FastifyInstance,
  service: IdentityService,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  registerProfessionalProfileRoutes(app, service);
  const email = { type: 'string', format: 'email', maxLength: 254 } as const;
  const proof = {
    email,
    challengeId: uuidSchema,
    code: { type: 'string', pattern: '^[0-9]{8}$', maxLength: 8 },
  } as const;
  const errors = {
    400: errorSchema,
    401: errorSchema,
    429: errorSchema,
    503: errorSchema,
  } as const;
  app.post(
    '/api/v1/auth/email-codes',
    {
      schema: {
        operationId: 'requestEmailCode',
        tags: ['Identity'],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['email', 'purpose'],
          properties: {
            email,
            purpose: { type: 'string', enum: ['sign-in', 'reset'] },
          },
        },
        response: {
          202: {
            type: 'object',
            additionalProperties: false,
            required: ['challengeId'],
            properties: { challengeId: uuidSchema },
          },
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const { email, purpose } = request.body;
      return reply
        .header('Cache-Control', 'no-store')
        .status(202)
        .send(await service.requestEmailCode(email, purpose, request.ip));
    },
  );
  app.post(
    '/api/v1/auth/email-sessions',
    {
      schema: {
        operationId: 'signInByEmail',
        tags: ['Identity'],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['email', 'challengeId', 'code'],
          properties: proof,
        },
        response: { 201: sessionSchema, ...errors },
      },
    },
    async (request, reply) =>
      reply
        .header('Cache-Control', 'no-store')
        .status(201)
        .send(
          await service.signInByEmail(
            request.body,
            request.ip,
            deviceMarker(request),
          ),
        ),
  );
  const personName = {
    type: 'string',
    minLength: 1,
    maxLength: 80,
    pattern: '^\\S(.*\\S)?$',
  } as const;
  const siteName = {
    type: 'string',
    minLength: 2,
    maxLength: 160,
    pattern: '^\\S(.*\\S)?$',
  } as const;
  app.post(
    '/api/v1/site-signups',
    {
      schema: {
        operationId: 'requestSiteSignup',
        tags: ['Identity'],
        description:
          'Starts creating a site for a person without an account. A code is emailed only when the address can sign up; the answer is the same either way. Nothing is created until the code is redeemed.',
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'email',
            'givenName',
            'familyName',
            'siteName',
            'timezone',
            'siteKind',
          ],
          properties: {
            email,
            givenName: personName,
            familyName: personName,
            siteName,
            organizationName: siteName,
            timezone: { type: 'string', minLength: 1, maxLength: 80 },
            siteKind: {
              type: 'string',
              enum: ['physical', 'virtual'],
              description:
                'Whether learning happens in person (physical) or online (virtual).',
            },
          },
        },
        response: {
          202: {
            type: 'object',
            additionalProperties: false,
            required: ['challengeId'],
            properties: { challengeId: uuidSchema },
          },
          ...errors,
          422: errorSchema,
        },
      },
    },
    async (request, reply) =>
      reply
        .header('Cache-Control', 'no-store')
        .status(202)
        .send(await service.requestSiteSignup(request.body, request.ip)),
  );
  app.post(
    '/api/v1/site-signups/:challengeId/completion',
    {
      schema: {
        operationId: 'completeSiteSignup',
        tags: ['Identity'],
        description:
          'Redeems the emailed code: creates the person, their account and private access code, a new organization they administer, an operation and the site, and signs them in.',
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['challengeId'],
          properties: { challengeId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['email', 'code', 'accessCode'],
          properties: {
            email,
            code: proof.code,
            accessCode: { type: 'string', minLength: 12, maxLength: 256 },
          },
        },
        response: {
          201: {
            ...sessionSchema,
            required: [...sessionSchema.required, 'site'],
            properties: {
              ...sessionSchema.properties,
              site: {
                type: 'object',
                additionalProperties: false,
                required: ['organizationId', 'operationId', 'siteId'],
                properties: {
                  organizationId: uuidSchema,
                  operationId: uuidSchema,
                  siteId: uuidSchema,
                },
              },
            },
          },
          ...errors,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { challengeId } = request.params;
      const body = request.body;
      return reply
        .header('Cache-Control', 'no-store')
        .status(201)
        .send(
          await service.completeSiteSignup(
            { ...body, challengeId },
            request.ip,
            deviceMarker(request),
          ),
        );
    },
  );
  app.post(
    '/api/v1/account-signups',
    {
      schema: {
        operationId: 'requestAccountSignup',
        tags: ['Identity'],
        description:
          'Starts creating a personal account for someone 13 or older, to take part themself or, for an adult, for their children. Someone younger asks a parent with requestChildAccount. A code is emailed only when the address can sign up; the answer is the same either way. Nothing is created until the code is redeemed.',
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'email',
            'givenName',
            'familyName',
            'purpose',
            'birthDate',
          ],
          properties: {
            email,
            givenName: personName,
            familyName: personName,
            purpose: { type: 'string', enum: ['personal', 'family'] },
            birthDate: { type: 'string', format: 'date' },
            guardianEmail: {
              ...email,
              description:
                'Required from someone 13 to 17, and refused from anyone else: the parent or guardian who approves each program they join.',
            },
          },
        },
        response: {
          202: {
            type: 'object',
            additionalProperties: false,
            required: ['challengeId'],
            properties: { challengeId: uuidSchema },
          },
          ...errors,
          422: errorSchema,
        },
      },
    },
    async (request, reply) =>
      reply
        .header('Cache-Control', 'no-store')
        .status(202)
        .send(await service.requestAccountSignup(request.body, request.ip)),
  );
  app.post(
    '/api/v1/child-account-requests',
    {
      schema: {
        operationId: 'requestChildAccount',
        tags: ['Identity'],
        description:
          "A child under 13 asks a parent or guardian for an account. Keeps only the first name, the birth date and the parent's email, and emails the parent. The answer is the same whether or not an email was sent. Nothing opens until the parent approves; an unanswered request is deleted after 14 days.",
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['givenName', 'birthDate', 'guardianEmail'],
          properties: {
            givenName: personName,
            birthDate: { type: 'string', format: 'date' },
            guardianEmail: email,
          },
        },
        response: {
          202: {
            type: 'object',
            additionalProperties: false,
            required: ['asked'],
            properties: { asked: { type: 'boolean' } },
          },
          ...errors,
          422: errorSchema,
        },
      },
    },
    async (request, reply) =>
      reply
        .header('Cache-Control', 'no-store')
        .status(202)
        .send(await service.requestChildAccount(request.body, request.ip)),
  );
  app.get(
    '/api/v1/me/parent-request',
    {
      schema: {
        operationId: 'getMyParentRequest',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        description:
          "The parent's email a teenager gave at sign-up, until that parent agrees, and again once that parent no longer acts for them; `declined` then means someone else can be asked. Null for everyone else.",
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['request'],
            properties: {
              request: {
                type: 'object',
                nullable: true,
                additionalProperties: false,
                required: ['guardianEmail', 'declined'],
                properties: {
                  guardianEmail: { type: 'string' },
                  declined: { type: 'boolean' },
                },
              },
            },
          },
          ...errors,
        },
      },
    },
    (request) =>
      service.parentRequest(bearerCredential(request.headers.authorization)),
  );
  app.put(
    '/api/v1/me/parent-request',
    {
      schema: {
        operationId: 'changeMyParentEmail',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        description:
          "A teenager corrects their parent's email, or asks another parent after a refusal or after removing one. The new address is emailed and the earlier one can no longer answer. Refused while a parent who agreed still acts for them. Repeating the same address sends nothing.",
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['guardianEmail'],
          properties: { guardianEmail: email },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['guardianEmail'],
            properties: { guardianEmail: { type: 'string' } },
          },
          ...errors,
          422: errorSchema,
        },
      },
    },
    (request) =>
      service.changeParentEmail(
        bearerCredential(request.headers.authorization),
        request.body,
        request.ip,
      ),
  );
  app.post(
    '/api/v1/account-signups/:challengeId/completion',
    {
      schema: {
        operationId: 'completeAccountSignup',
        tags: ['Identity'],
        description:
          'Redeems the emailed code: creates the person, their account and private access code, and signs them in. The account belongs to no organization and enrolls nobody.',
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['challengeId'],
          properties: { challengeId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['email', 'code', 'accessCode'],
          properties: {
            email,
            code: proof.code,
            accessCode: { type: 'string', minLength: 12, maxLength: 256 },
          },
        },
        response: { 201: sessionSchema, ...errors, 422: errorSchema },
      },
    },
    async (request, reply) =>
      reply
        .header('Cache-Control', 'no-store')
        .status(201)
        .send(
          await service.completeAccountSignup(
            { ...request.body, challengeId: request.params.challengeId },
            request.ip,
            deviceMarker(request),
          ),
        ),
  );
  app.post(
    '/api/v1/auth/password-resets',
    {
      schema: {
        operationId: 'resetPassword',
        tags: ['Identity'],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['email', 'challengeId', 'code', 'accessCode'],
          properties: {
            ...proof,
            accessCode: { type: 'string', minLength: 12, maxLength: 256 },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['reset'],
            properties: { reset: { type: 'boolean' } },
          },
          ...errors,
        },
      },
    },
    async (request, reply) =>
      reply
        .header('Cache-Control', 'no-store')
        .send(await service.resetPassword(request.body, request.ip)),
  );

  app.post(
    '/api/v1/auth/sessions',
    {
      schema: {
        operationId: 'createAuthSession',
        tags: ['Identity'],
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            idToken: { type: 'string', minLength: 20, maxLength: 8192 },
            email: {
              type: 'string',
              minLength: 3,
              maxLength: 320,
              description:
                'The email address, or the username a parent chose for a child.',
            },
            accessCode: { type: 'string', minLength: 12, maxLength: 256 },
          },
          oneOf: [
            { required: ['idToken'] },
            { required: ['email', 'accessCode'] },
          ],
        },
        description:
          "Signs in. When the account has two-step verification and signs in with a password, the password is accepted but no session is opened: the answer is 401 with code 'two_step_required' and a twoStep challenge, a code is emailed to the sign-in address, and createTwoStepSession finishes the sign-in. Accounts without two-step verification are unaffected.",
        response: {
          201: sessionSchema,
          400: errorSchema,
          401: signInRefusalSchema,
          403: errorSchema,
          429: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      const result = await service.authenticate(
        body,
        request.ip,
        selectedOrganization(request),
        deviceMarker(request),
      );
      const twoStep = result['twoStep'];
      if (twoStep) {
        return reply.header('Cache-Control', 'no-store').status(401).send({
          code: 'two_step_required',
          message: 'Enter the code sent to your email to finish signing in.',
          correlationId: request.id,
          twoStep,
        });
      }
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/auth/two-step-sessions',
    {
      schema: {
        operationId: 'createTwoStepSession',
        tags: ['Identity'],
        description:
          "Finishes a password sign-in that answered 401 'two_step_required': redeems the code emailed to the sign-in address and opens the session.",
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['email', 'challengeId', 'code'],
          properties: proof,
        },
        response: { 201: sessionSchema, ...errors, 403: errorSchema },
      },
    },
    async (request, reply) =>
      reply
        .header('Cache-Control', 'no-store')
        .status(201)
        .send(
          await service.completeTwoStepSignIn(
            request.body,
            request.ip,
            selectedOrganization(request),
            deviceMarker(request),
          ),
        ),
  );

  app.post(
    '/api/v1/auth/registrations',
    {
      schema: {
        operationId: 'acceptAccessInvitation',
        tags: ['Identity'],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['email', 'invitationCode', 'accessCode'],
          properties: {
            email: { type: 'string', format: 'email', maxLength: 320 },
            invitationCode: { type: 'string', minLength: 24, maxLength: 128 },
            accessCode: { type: 'string', minLength: 12, maxLength: 256 },
          },
        },
        response: {
          201: sessionSchema,
          400: errorSchema,
          401: errorSchema,
          429: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      return reply
        .status(201)
        .send(
          await service.acceptInvitation(
            body,
            request.ip,
            deviceMarker(request),
          ),
        );
    },
  );

  app.get(
    '/api/v1/auth/sessions/current/confirmation',
    {
      schema: {
        operationId: 'getCurrentSessionConfirmation',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        response: { 200: confirmationStateSchema, ...confirmationErrors },
      },
    },
    async (request, reply) =>
      reply
        .header('Cache-Control', 'no-store')
        .send(
          await service.confirmation(
            bearerCredential(request.headers.authorization),
          ),
        ),
  );
  app.post(
    '/api/v1/auth/sessions/current/confirmation',
    {
      schema: {
        operationId: 'confirmCurrentSession',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            accessCode: { type: 'string', minLength: 12, maxLength: 256 },
            challengeId: uuidSchema,
            code: { type: 'string', pattern: '^[0-9]{8}$', maxLength: 8 },
          },
          oneOf: [
            { required: ['accessCode'] },
            { required: ['challengeId', 'code'] },
          ],
        },
        response: { 200: confirmationReceiptSchema, ...confirmationErrors },
      },
    },
    async (request, reply) => {
      const credential = bearerCredential(request.headers.authorization);
      const body = request.body;
      return reply
        .header('Cache-Control', 'no-store')
        .send(
          'accessCode' in body
            ? await service.confirmWithAccessCode(
                credential,
                body.accessCode,
                request.ip,
              )
            : await service.confirmWithEmailCode(credential, body, request.ip),
        );
    },
  );
  app.post(
    '/api/v1/auth/sessions/current/confirmation-codes',
    {
      schema: {
        operationId: 'requestSessionConfirmationCode',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        response: {
          202: {
            type: 'object',
            additionalProperties: false,
            required: ['challengeId'],
            properties: { challengeId: uuidSchema },
          },
          ...confirmationErrors,
        },
      },
    },
    async (request, reply) =>
      reply
        .header('Cache-Control', 'no-store')
        .status(202)
        .send(
          await service.requestConfirmationCode(
            bearerCredential(request.headers.authorization),
            request.ip,
          ),
        ),
  );

  app.get(
    '/api/v1/auth/sessions/current',
    {
      schema: {
        operationId: 'getCurrentSession',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        response: { 200: sessionSchema, 401: errorSchema },
      },
    },
    async (request) =>
      service.current(
        bearerCredential(request.headers.authorization),
        selectedOrganization(request),
      ),
  );

  app.get(
    '/api/v1/auth/contexts',
    {
      schema: {
        operationId: 'listAuthContexts',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items', 'nextCursor'],
            properties: {
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: [
                    'grantId',
                    'personId',
                    'givenName',
                    'familyName',
                    'grantKind',
                    'selected',
                  ],
                  properties: {
                    grantId: uuidSchema,
                    personId: uuidSchema,
                    givenName: { type: 'string' },
                    familyName: { type: 'string' },
                    grantKind: { type: 'string' },
                    purpose: { type: 'string', nullable: true },
                    validTo: { type: 'string', nullable: true },
                    selected: { type: 'boolean' },
                  },
                },
              },
              nextCursor: { type: 'string', nullable: true },
            },
          },
          401: errorSchema,
        },
      },
    },
    async (request) =>
      service.contexts(bearerCredential(request.headers.authorization)),
  );

  app.post(
    '/api/v1/auth/context',
    {
      schema: {
        operationId: 'selectAuthContext',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['grantId'],
          properties: { grantId: uuidSchema },
        },
        response: { 200: sessionSchema, 401: errorSchema, 404: errorSchema },
      },
    },
    async (request) => {
      const body = request.body;
      return service.select(
        bearerCredential(request.headers.authorization),
        body.grantId,
        selectedOrganization(request),
      );
    },
  );

  app.delete(
    '/api/v1/auth/sessions/current',
    {
      schema: {
        operationId: 'deleteCurrentSession',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        response: { 204: { type: 'null' }, 401: errorSchema },
      },
    },
    async (request, reply) => {
      await service.revoke(bearerCredential(request.headers.authorization));
      return reply.status(204).send();
    },
  );

  app.get(
    '/api/v1/guardian-authorities',
    {
      schema: {
        operationId: 'listGuardianAuthorities',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 99 },
            cursor: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              authorityId: uuidSchema,
              personId: uuidSchema,
              givenName: { type: 'string' },
              familyName: { type: 'string' },
              scope: guardianAuthorityScopeSchema,
              verifiedBy: uuidSchema,
              validFrom: { type: 'string', nullable: true },
              validTo: { type: 'string', nullable: true },
            }),
          ),
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
        },
      },
    },
    async (request) =>
      service.dependents(
        bearerCredential(request.headers.authorization),
        request.query,
      ),
  );

  app.post(
    '/api/v1/guardian-authorities/:authorityId/revocation',
    {
      schema: {
        operationId: 'revokeGuardianAuthority',
        tags: ['Identity'],
        security: [{ bearerAuth: [] }],
        description:
          "Ends a guardian's authority. Allowed to whoever verified it. For a guardian who added or approved the learner themselves, also to the learner until a school confirms it, unless that guardian set up the learner's sign-in, and to staff who may confirm it. When someone else removes such a guardian, programs they approved wait for a new answer and a sign-in they set up is turned off; enrollments already made stay. Repeating it changes nothing.",
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['authorityId'],
          properties: { authorityId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['authorityId', 'revokedAt'],
            properties: {
              authorityId: uuidSchema,
              revokedAt: { type: 'string' },
            },
          },
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.revokeGuardian(
        bearerCredential(request.headers.authorization),
        params.authorityId,
      );
    },
  );
}

/** Register with the owning Identity module when the SDK contract is generated. */
export function registerProfessionalProfileRoutes(
  server: FastifyInstance,
  service: IdentityService,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const tags = ['Identity'];
  const security = [{ bearerAuth: [] }];
  const errors = {
    400: errorSchema,
    401: errorSchema,
    403: errorSchema,
    404: errorSchema,
    409: errorSchema,
    422: errorSchema,
  } as const;
  const fields = {
    displayName: { type: 'string', minLength: 1, maxLength: 200 },
    title: { type: 'string', minLength: 1, maxLength: 200 },
    biography: { type: 'string', maxLength: 4000 },
    expertise: {
      type: 'array',
      maxItems: 20,
      items: { type: 'string', minLength: 1, maxLength: 100 },
    },
  } as const;
  const receipt = recordSchemaOf({
    id: uuidSchema,
    revision: { type: 'integer', minimum: 1 },
  });
  const consentReceipt = recordSchemaOf({ id: uuidSchema });
  const profile = recordSchemaOf({
    id: uuidSchema,
    revision: { type: 'integer', minimum: 1 },
    ...fields,
  });
  const base = '/api/v1/me/professional-profile';

  app.get(
    base,
    {
      schema: {
        operationId: 'getMyProfessionalProfile',
        tags,
        security,
        response: {
          200: recordSchemaOf({ profile: { ...profile, nullable: true } }),
          ...errors,
        },
      },
    },
    (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.professionalProfile(
        bearerCredential(request.headers.authorization),
      );
    },
  );

  app.post(
    base + '/versions',
    {
      schema: {
        operationId: 'saveMyProfessionalProfile',
        tags,
        security,
        body: recordSchemaOf({
          expectedVersionId: { ...uuidSchema, nullable: true },
          ...fields,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: receipt, ...errors },
      },
    },
    (request) =>
      service.saveProfessionalProfile(
        bearerCredential(request.headers.authorization),
        request.body,
      ),
  );

  app.post(
    base + '/publication-grants',
    {
      preValidation: (request, _reply, done) => {
        if (request.body?.accepted !== true) {
          throw new ApiError(
            422,
            'invalid_precondition',
            'Explicit publication consent is required.',
          );
        }
        done();
      },
      schema: {
        operationId: 'grantMyProfessionalProfilePublication',
        tags,
        security,
        body: recordSchemaOf({
          websiteId: uuidSchema,
          profileVersionId: uuidSchema,
          expectedConsentId: { ...uuidSchema, nullable: true },
          accepted: { type: 'boolean', enum: [true] },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: consentReceipt, ...errors },
      },
    },
    (request) =>
      service.grantProfessionalProfilePublication(
        bearerCredential(request.headers.authorization),
        request.body,
      ),
  );

  app.post(
    base + '/publication-grants/:consentId/revocation',
    {
      schema: {
        operationId: 'revokeMyProfessionalProfilePublication',
        tags,
        security,
        params: recordSchemaOf({ consentId: uuidSchema }),
        body: recordSchemaOf({ idempotencyKey: idempotencyKeySchema }),
        response: { 200: consentReceipt, ...errors },
      },
    },
    (request) =>
      service.revokeProfessionalProfilePublication(
        bearerCredential(request.headers.authorization),
        request.params.consentId,
        request.body.idempotencyKey,
      ),
  );
}
