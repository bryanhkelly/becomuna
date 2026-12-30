import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import { CHILD_USERNAME } from '../../foundation/native-access.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { createMinorAccountService } from './minor-account-service.js';

const tags = ['People'];
const security = [{ bearerAuth: [] }];
const text = { type: 'string' } as const;
const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;
const relationship = {
  type: 'string',
  enum: ['parent', 'legal_guardian', 'foster_parent', 'grandparent', 'other'],
} as const;
const decision = { type: 'string', enum: ['approved', 'declined'] } as const;
const state = {
  type: 'string',
  enum: ['waiting', 'approved', 'declined'],
} as const;
const nullableText = { type: 'string', nullable: true } as const;

/** Accounts of people under 18: a parent's approval, a child's sign-in, and
 * a parent's approval of each program a minor joins themself. */
export function registerMinorAccountRoutes(
  server: FastifyInstance,
  database: Database,
) {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createMinorAccountService(database);
  const credential = (request: FastifyRequest) =>
    bearerCredential(request.headers.authorization);

  app.get(
    '/api/v1/me/guardian-requests',
    {
      schema: {
        operationId: 'listMyGuardianRequests',
        tags,
        security,
        description:
          "Children and teenagers who named the reader's confirmed email address as their parent or guardian and wait for an answer.",
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                requestId: uuidSchema,
                givenName: text,
                familyName: nullableText,
                birthDate: { type: 'string', format: 'date' },
                hasAccount: {
                  type: 'boolean',
                  description:
                    'True for a teenager who signed up; false for a child under 13, whose account opens only after approval.',
                },
                requestedAt: { type: 'string', format: 'date-time' },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    (request) => service.guardianRequests(credential(request)),
  );

  app.put(
    '/api/v1/me/guardian-requests/:requestId/decision',
    {
      schema: {
        operationId: 'decideMyGuardianRequest',
        tags,
        security,
        description:
          "Approves or declines being someone's parent or guardian. Approving a child under 13 adds the child, who then needs a sign-in. Declining a child's request deletes it. A school still confirms the relationship before the guardian sees any record. Repeating the same decision changes nothing.",
        params: recordSchemaOf({ requestId: uuidSchema }),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['decision'],
          properties: {
            decision,
            relationship,
            familyName: {
              type: 'string',
              minLength: 1,
              maxLength: 80,
              pattern: '^\\S(.*\\S)?$',
              description: "A child's last name, needed to approve a child.",
            },
          },
        },
        response: {
          200: recordSchemaOf({
            personId: { ...uuidSchema, nullable: true },
            decision,
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.decideGuardianRequest(
        credential(request),
        request.params.requestId,
        request.body,
      ),
  );

  app.get(
    '/api/v1/me/guardians',
    {
      schema: {
        operationId: 'listMyGuardians',
        tags,
        security,
        description:
          "The parent or guardian the reader named at sign-up, or who added the reader, while they act for them. A guardian the reader's school added is not listed.",
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                authorityId: uuidSchema,
                givenName: text,
                familyName: text,
                relationship,
                since: { type: 'string', format: 'date-time' },
                confirmed: {
                  type: 'boolean',
                  description: 'Whether a school confirmed the relationship.',
                },
                removable: {
                  type: 'boolean',
                  description:
                    'Whether the reader may end the relationship. Not once a school has confirmed it, nor when this guardian set up their sign-in.',
                },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    (request) => service.myGuardians(credential(request)),
  );

  app.get(
    '/api/v1/me/child-sign-ins',
    {
      schema: {
        operationId: 'listMyChildSignIns',
        tags,
        security,
        description:
          'The children under 18 the reader added or approved, and whether each can sign in.',
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                personId: uuidSchema,
                givenName: text,
                familyName: text,
                username: nullableText,
                managesOwn: {
                  type: 'boolean',
                  description:
                    'True for a teenager who signs in with their own email and password.',
                },
                active: { type: 'boolean' },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    (request) => service.childSignIns(credential(request)),
  );

  const childParams = recordSchemaOf({ personId: uuidSchema });
  app.put(
    '/api/v1/me/child-sign-ins/:personId',
    {
      schema: {
        operationId: 'setMyChildSignIn',
        tags,
        security,
        description:
          "Gives a child a username and password, or replaces the password and turns the sign-in back on. The username cannot change later. The child's open sessions end.",
        params: childParams,
        body: recordSchemaOf({
          username: {
            type: 'string',
            minLength: 3,
            maxLength: 30,
            pattern: CHILD_USERNAME,
          },
          accessCode: { type: 'string', minLength: 12, maxLength: 256 },
        }),
        response: { 200: recordSchemaOf({ username: text }), ...errors },
      },
    },
    (request) =>
      service.setChildSignIn(
        credential(request),
        request.params.personId,
        request.body,
      ),
  );
  app.delete(
    '/api/v1/me/child-sign-ins/:personId',
    {
      schema: {
        operationId: 'closeMyChildSignIn',
        tags,
        security,
        description:
          "Turns a child's sign-in off and signs them out everywhere. The child stays in the family. Repeating it changes nothing.",
        params: childParams,
        response: {
          200: recordSchemaOf({ closed: { type: 'boolean' } }),
          ...errors,
        },
      },
    },
    (request) =>
      service.closeChildSignIn(credential(request), request.params.personId),
  );

  app.get(
    '/api/v1/me/program-approvals',
    {
      schema: {
        operationId: 'listMyProgramApprovals',
        tags,
        security,
        description:
          "Programs a minor asked to join: the reader's own requests, and those of the children they decide for.",
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            classId: {
              ...uuidSchema,
              description: 'A class whose program to name in the answer.',
            },
          },
        },
        response: {
          200: recordSchemaOf({
            needsApproval: {
              type: 'boolean',
              description:
                'Whether the reader is under 18 and needs a parent or guardian to approve each program they join themself.',
            },
            guardianLinked: {
              type: 'boolean',
              description:
                "Whether a parent or guardian has accepted being the reader's.",
            },
            classDeploymentId: {
              ...uuidSchema,
              nullable: true,
              description:
                'The program of the class asked about, when it needs an approval and the reader may see the class.',
            },
            items: {
              type: 'array',
              items: recordSchemaOf({
                approvalId: uuidSchema,
                personId: uuidSchema,
                givenName: text,
                familyName: text,
                deploymentId: uuidSchema,
                programName: text,
                organizationName: text,
                state,
                own: { type: 'boolean' },
                requestedAt: { type: 'string', format: 'date-time' },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.programApprovals(credential(request), request.query.classId),
  );
  app.put(
    '/api/v1/me/program-approvals/programs/:deploymentId',
    {
      schema: {
        operationId: 'requestMyProgramApproval',
        tags,
        security,
        description:
          "Asks the reader's parent or guardian to approve a program. Only for someone under 18. Asking again after a refusal reopens the request.",
        params: recordSchemaOf({ deploymentId: uuidSchema }),
        response: { 200: recordSchemaOf({ state }), ...errors },
      },
    },
    (request) =>
      service.requestProgramApproval(
        credential(request),
        request.params.deploymentId,
      ),
  );
  app.put(
    '/api/v1/me/program-approvals/:approvalId/decision',
    {
      schema: {
        operationId: 'decideMyProgramApproval',
        tags,
        security,
        description:
          'A parent or guardian approves or declines a program their child asked to join. Declining later stops new applications and enrollments; it does not end one already made.',
        params: recordSchemaOf({ approvalId: uuidSchema }),
        body: recordSchemaOf({ decision }),
        response: { 200: recordSchemaOf({ decision }), ...errors },
      },
    },
    (request) =>
      service.decideProgramApproval(
        credential(request),
        request.params.approvalId,
        request.body.decision,
      ),
  );
}
