import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  errorSchema,
  idempotencyKeySchema as idempotency,
  pageQuerySchema,
  uuidSchema,
  learnerIdSchema,
} from '../../foundation/http.js';
import {
  awardTermsInput,
  credentialNameChoiceSchema,
  learningProjections,
  publicCredentialSchema,
} from './contracts.js';
import { registerGradebookRoutes } from './gradebook-routes.js';
import { registerPublishedWorkRoutes } from './published-work-routes.js';
import { registerClassFollowUpRoutes } from './class-follow-up-routes.js';
import { registerLessonPlanRoutes } from './lesson-plan-routes.js';
import { rubricScoresSchema } from './rubric-scores.js';
import { createLearningService } from './service.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const learnerGrantReceipt = {
  type: 'object',
  additionalProperties: false,
  required: ['grantId'],
  properties: { grantId: uuidSchema },
} as const;

export function registerLearningRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createLearningService(database);
  registerGradebookRoutes(server, database);
  registerPublishedWorkRoutes(server, database);
  registerClassFollowUpRoutes(server, database);
  registerLessonPlanRoutes(server, database);

  const awardErrors = {
    400: errorSchema,
    401: errorSchema,
    403: errorSchema,
    404: errorSchema,
    409: errorSchema,
    422: errorSchema,
  } as const;
  const awardClassParams = {
    type: 'object',
    additionalProperties: false,
    required: ['classId'],
    properties: { classId: uuidSchema },
  } as const;
  const teacherCheckpointParams = {
    type: 'object',
    additionalProperties: false,
    required: ['classId', 'checkpointId'],
    properties: { classId: uuidSchema, checkpointId: uuidSchema },
  } as const;
  app.get(
    '/api/v1/classes/:classId/teacher-grade-checkpoints',
    {
      schema: {
        operationId: 'listTeacherGradeCheckpoints',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: awardClassParams,
        querystring: pageQuerySchema,
        response: {
          200: learningProjections.teacherPeriodCheckpoints,
          ...awardErrors,
        },
      },
    },
    async (request) =>
      service.teacherPeriodCheckpoints(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.query,
      ),
  );
  app.get(
    '/api/v1/classes/:classId/teacher-grade-checkpoints/:checkpointId/preview',
    {
      schema: {
        operationId: 'previewTeacherPeriodGrades',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: teacherCheckpointParams,
        querystring: pageQuerySchema,
        response: {
          200: learningProjections.teacherPeriodPreview,
          ...awardErrors,
        },
      },
    },
    async (request) => {
      const path = request.params;
      return service.teacherPeriodPreview(
        bearerCredential(request.headers.authorization),
        path.classId,
        path.checkpointId,
        request.query,
      );
    },
  );
  app.post(
    '/api/v1/classes/:classId/teacher-grade-checkpoints/:checkpointId/finalization',
    {
      schema: {
        operationId: 'finalizeTeacherPeriodGrades',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: teacherCheckpointParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['rows', 'idempotencyKey'],
          properties: {
            idempotencyKey: idempotency,
            rows: {
              type: 'array',
              minItems: 1,
              maxItems: 100,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['enrollmentId', 'previewToken'],
                properties: {
                  enrollmentId: uuidSchema,
                  previewToken: { type: 'string', pattern: '^[a-f0-9]{32}$' },
                  reason: { type: 'string', nullable: true, maxLength: 1000 },
                },
              },
            },
          },
        },
        response: {
          200: learningProjections.teacherPeriodFinalization,
          ...awardErrors,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const path = request.params;
      return service.finalizeTeacherPeriodGrades(
        bearerCredential(request.headers.authorization),
        path.classId,
        path.checkpointId,
        request.body,
      );
    },
  );

  const awardStates = {
    type: 'string',
    enum: ['published', 'retired'],
  } as const;
  const issuanceReceipt = {
    type: 'object',
    additionalProperties: false,
    required: ['issuanceId'],
    properties: { issuanceId: uuidSchema },
  } as const;

  app.get(
    '/api/v1/classes/:classId/credential-versions',
    {
      schema: {
        operationId: 'listClassAwardVersions',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: awardClassParams,
        querystring: {
          ...pageQuerySchema,
          required: ['permission'],
          properties: {
            ...pageQuerySchema.properties,
            permission: {
              type: 'string',
              enum: [
                'author_learning_credential',
                'approve_learning_credential',
                'issue_learning_credential',
                'revoke_learning_credential',
              ],
            },
          },
        },
        response: { 200: learningProjections.awardVersions, ...awardErrors },
      },
    },
    async (request) => {
      const { classId } = request.params;
      return service.awardVersions(
        bearerCredential(request.headers.authorization),
        classId,
        request.query,
      );
    },
  );

  app.get(
    '/api/v1/classes/:classId/credential-eligible-outcomes',
    {
      schema: {
        operationId: 'listClassAwardEligibleOutcomes',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: awardClassParams,
        querystring: pageQuerySchema,
        response: {
          200: learningProjections.awardEligibleOutcomes,
          ...awardErrors,
        },
      },
    },
    async (request) => {
      const { classId } = request.params;
      return service.awardEligibleOutcomes(
        bearerCredential(request.headers.authorization),
        classId,
        request.query,
      );
    },
  );

  app.get(
    '/api/v1/classes/:classId/credential-issuances',
    {
      schema: {
        operationId: 'listClassAwardIssuances',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: awardClassParams,
        querystring: {
          ...pageQuerySchema,
          required: ['permission'],
          properties: {
            ...pageQuerySchema.properties,
            permission: {
              type: 'string',
              enum: ['issue_learning_credential', 'revoke_learning_credential'],
            },
          },
        },
        response: { 200: learningProjections.awardIssuances, ...awardErrors },
      },
    },
    async (request) => {
      const { classId } = request.params;
      return service.awardIssuances(
        bearerCredential(request.headers.authorization),
        classId,
        request.query,
      );
    },
  );

  app.post(
    '/api/v1/classes/:classId/credential-versions',
    {
      schema: {
        operationId: 'createClassAwardDraft',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: awardClassParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['revision', 'title', 'kind', 'idempotencyKey'],
          properties: {
            definitionId: uuidSchema,
            revision: { type: 'integer', minimum: 1, maximum: 2147483647 },
            title: { type: 'string', minLength: 1, maxLength: 200 },
            kind: {
              type: 'string',
              enum: ['completion_certificate', 'digital_badge'],
            },
            ...awardTermsInput,
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: {
            type: 'object',
            additionalProperties: false,
            required: ['definitionId', 'versionId'],
            properties: { definitionId: uuidSchema, versionId: uuidSchema },
          },
          ...awardErrors,
        },
      },
    },
    async (request, reply) => {
      const { classId } = request.params;
      const body = request.body;
      const result = await service.createAwardDraft(
        bearerCredential(request.headers.authorization),
        classId,
        body,
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/classes/:classId/credential-versions/:versionId/transition',
    {
      schema: {
        operationId: 'transitionClassAwardVersion',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId', 'versionId'],
          properties: { classId: uuidSchema, versionId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['state'],
          properties: { state: awardStates },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['versionId', 'state'],
            properties: { versionId: uuidSchema, state: awardStates },
          },
          ...awardErrors,
        },
      },
    },
    async (request) => {
      const { classId, versionId } = request.params;
      const { state } = request.body;
      return service.transitionAwardVersion(
        bearerCredential(request.headers.authorization),
        classId,
        versionId,
        state,
      );
    },
  );

  app.post(
    '/api/v1/classes/:classId/credential-issuances',
    {
      schema: {
        operationId: 'issueClassCompletionAward',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: awardClassParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['versionId', 'outcomeId', 'idempotencyKey'],
          properties: {
            versionId: uuidSchema,
            outcomeId: uuidSchema,
            priorIssuanceId: { ...uuidSchema, nullable: true },
            idempotencyKey: idempotency,
          },
        },
        response: { 201: issuanceReceipt, ...awardErrors },
      },
    },
    async (request, reply) => {
      const { classId } = request.params;
      const result = await service.issueAward(
        bearerCredential(request.headers.authorization),
        classId,
        request.body,
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/classes/:classId/credential-issuances/:issuanceId/revoke',
    {
      schema: {
        operationId: 'revokeClassCompletionAward',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId', 'issuanceId'],
          properties: { classId: uuidSchema, issuanceId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['reason'],
          properties: {
            reason: { type: 'string', minLength: 1, maxLength: 1000 },
          },
        },
        response: { 200: issuanceReceipt, ...awardErrors },
      },
    },
    async (request) => {
      const { classId, issuanceId } = request.params;
      const { reason } = request.body;
      return service.revokeAward(
        bearerCredential(request.headers.authorization),
        classId,
        issuanceId,
        reason,
      );
    },
  );

  const awardDeploymentParams = {
    type: 'object',
    additionalProperties: false,
    required: ['deploymentId'],
    properties: { deploymentId: uuidSchema },
  } as const;

  app.get(
    '/api/v1/deployments/:deploymentId/credential-versions',
    {
      schema: {
        operationId: 'listDeploymentAwardVersions',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: awardDeploymentParams,
        querystring: {
          ...pageQuerySchema,
          required: ['permission'],
          properties: {
            ...pageQuerySchema.properties,
            permission: {
              type: 'string',
              enum: [
                'author_learning_credential',
                'approve_learning_credential',
                'issue_learning_credential',
                'revoke_learning_credential',
              ],
            },
          },
        },
        response: {
          200: learningProjections.deploymentAwardVersions,
          ...awardErrors,
        },
      },
    },
    async (request) => {
      const { deploymentId } = request.params;
      return service.deploymentAwardVersions(
        bearerCredential(request.headers.authorization),
        deploymentId,
        request.query,
      );
    },
  );

  app.get(
    '/api/v1/deployments/:deploymentId/credential-classes',
    {
      schema: {
        operationId: 'listDeploymentAwardClasses',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: awardDeploymentParams,
        querystring: {
          ...pageQuerySchema,
          required: ['permission'],
          properties: {
            ...pageQuerySchema.properties,
            permission: {
              type: 'string',
              enum: [
                'author_learning_credential',
                'approve_learning_credential',
                'issue_learning_credential',
                'revoke_learning_credential',
              ],
            },
          },
        },
        response: {
          200: learningProjections.deploymentAwardClasses,
          ...awardErrors,
        },
      },
    },
    async (request) => {
      const { deploymentId } = request.params;
      return service.deploymentAwardClasses(
        bearerCredential(request.headers.authorization),
        deploymentId,
        request.query,
      );
    },
  );

  app.get(
    '/api/v1/deployments/:deploymentId/credential-eligible-enrollments',
    {
      schema: {
        operationId: 'listDeploymentAwardEligibleEnrollments',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: awardDeploymentParams,
        querystring: {
          ...pageQuerySchema,
          required: ['versionId'],
          properties: { ...pageQuerySchema.properties, versionId: uuidSchema },
        },
        response: {
          200: learningProjections.deploymentAwardEligibleEnrollments,
          ...awardErrors,
        },
      },
    },
    async (request) => {
      const { deploymentId } = request.params;
      return service.deploymentAwardEligibleEnrollments(
        bearerCredential(request.headers.authorization),
        deploymentId,
        request.query,
      );
    },
  );

  app.get(
    '/api/v1/deployments/:deploymentId/credential-issuances',
    {
      schema: {
        operationId: 'listDeploymentAwardIssuances',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: awardDeploymentParams,
        querystring: {
          ...pageQuerySchema,
          required: ['permission'],
          properties: {
            ...pageQuerySchema.properties,
            permission: {
              type: 'string',
              enum: ['issue_learning_credential', 'revoke_learning_credential'],
            },
          },
        },
        response: { 200: learningProjections.awardIssuances, ...awardErrors },
      },
    },
    async (request) => {
      const { deploymentId } = request.params;
      return service.deploymentAwardIssuances(
        bearerCredential(request.headers.authorization),
        deploymentId,
        request.query,
      );
    },
  );

  app.post(
    '/api/v1/deployments/:deploymentId/credential-versions',
    {
      schema: {
        operationId: 'createDeploymentAwardDraft',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: awardDeploymentParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['revision', 'title', 'kind', 'idempotencyKey'],
          properties: {
            definitionId: uuidSchema,
            followsPathway: {
              type: 'boolean',
              description:
                'Earned by finishing the program pathway, electives included. Otherwise name the required classes.',
            },
            requiredClassIds: {
              type: 'array',
              items: uuidSchema,
              minItems: 1,
              maxItems: 200,
              uniqueItems: true,
            },
            minimumVerifiedMinutes: {
              type: 'number',
              exclusiveMinimum: 0,
              maximum: 1000000,
              nullable: true,
            },
            revision: { type: 'integer', minimum: 1, maximum: 2147483647 },
            title: { type: 'string', minLength: 1, maxLength: 200 },
            kind: {
              type: 'string',
              enum: ['completion_certificate', 'digital_badge'],
            },
            ...awardTermsInput,
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: {
            type: 'object',
            additionalProperties: false,
            required: ['definitionId', 'versionId'],
            properties: { definitionId: uuidSchema, versionId: uuidSchema },
          },
          ...awardErrors,
        },
      },
    },
    async (request, reply) => {
      const { deploymentId } = request.params;
      const body = request.body;
      const result = await service.createDeploymentAwardDraft(
        bearerCredential(request.headers.authorization),
        deploymentId,
        body,
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/deployments/:deploymentId/credential-versions/:versionId/transition',
    {
      schema: {
        operationId: 'transitionDeploymentAwardVersion',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['deploymentId', 'versionId'],
          properties: { deploymentId: uuidSchema, versionId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['state'],
          properties: { state: awardStates },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['versionId', 'state'],
            properties: { versionId: uuidSchema, state: awardStates },
          },
          ...awardErrors,
        },
      },
    },
    async (request) => {
      const { deploymentId, versionId } = request.params;
      const { state } = request.body;
      return service.transitionDeploymentAwardVersion(
        bearerCredential(request.headers.authorization),
        deploymentId,
        versionId,
        state,
      );
    },
  );

  app.post(
    '/api/v1/deployments/:deploymentId/credential-issuances',
    {
      schema: {
        operationId: 'issueDeploymentAward',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: awardDeploymentParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['versionId', 'enrollmentId', 'idempotencyKey'],
          properties: {
            versionId: uuidSchema,
            enrollmentId: uuidSchema,
            priorIssuanceId: { ...uuidSchema, nullable: true },
            idempotencyKey: idempotency,
          },
        },
        response: { 201: issuanceReceipt, ...awardErrors },
      },
    },
    async (request, reply) => {
      const { deploymentId } = request.params;
      const result = await service.issueDeploymentAward(
        bearerCredential(request.headers.authorization),
        deploymentId,
        request.body,
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/deployments/:deploymentId/credential-issuances/:issuanceId/revoke',
    {
      schema: {
        operationId: 'revokeDeploymentAward',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['deploymentId', 'issuanceId'],
          properties: { deploymentId: uuidSchema, issuanceId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['reason'],
          properties: {
            reason: { type: 'string', minLength: 1, maxLength: 1000 },
          },
        },
        response: { 200: issuanceReceipt, ...awardErrors },
      },
    },
    async (request) => {
      const { deploymentId, issuanceId } = request.params;
      const { reason } = request.body;
      return service.revokeDeploymentAward(
        bearerCredential(request.headers.authorization),
        deploymentId,
        issuanceId,
        reason,
      );
    },
  );

  app.get(
    '/api/v1/my-learning/credentials',
    {
      schema: {
        operationId: 'listMySourceBackedCredentials',
        tags: ['Learning'],
        summary: "The learner's own certificates and badges, or a child's",
        description:
          'Without issuerId, everything any school issued to the signed-in person. Reading for a child names the issuer and operation.',
        security: [{ bearerAuth: [] }],
        querystring: {
          ...pageQuerySchema,
          properties: {
            ...pageQuerySchema.properties,
            issuerId: uuidSchema,
            operationId: uuidSchema,
            learnerId: learnerIdSchema,
          },
        },
        response: {
          200: learningProjections.sourceBackedCredentials,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const query = request.query;
      return service.sourceBackedCredentials(
        bearerCredential(request.headers.authorization),
        query.issuerId,
        query,
      );
    },
  );

  app.put(
    '/api/v1/my-learning/credentials/:issuanceId/name-choice',
    {
      schema: {
        operationId: 'setCredentialNameChoice',
        tags: ['Learning'],
        summary: "Show or hide the learner's name when an award is checked",
        description:
          'The learner decides for themself. For a minor, a guardian the school verified for credentials decides. Until then the name does not show.',
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['issuanceId'],
          properties: { issuanceId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['showsName'],
          properties: { showsName: { type: 'boolean' } },
        },
        response: {
          200: credentialNameChoiceSchema,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) =>
      service.setCredentialNameChoice(
        bearerCredential(request.headers.authorization),
        request.params.issuanceId,
        request.body.showsName,
      ),
  );

  app.get(
    '/api/v1/public/credentials/:code',
    {
      schema: {
        operationId: 'verifyPublicCredential',
        tags: ['Learning'],
        summary: 'Check a certificate or badge by its code',
        description:
          'Current status, issuer, dates and what the award shows. The learner is named only when they or their guardian allow it. Any other code is not found.',
        security: [],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['code'],
          properties: { code: { type: 'string' } },
        },
        response: { 200: publicCredentialSchema, 404: errorSchema },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.publicCredential(request.params.code);
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/operations/:operationId/learner-gradebook-grants',
    {
      schema: {
        operationId: 'grantLearnerGradebookAccess',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'operationId'],
          properties: { organizationId: uuidSchema, operationId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'classEnrollmentId',
            'granteeId',
            'roleAssignmentId',
            'permission',
            'evidenceVersionId',
            'validTo',
            'attestation',
            'idempotencyKey',
          ],
          properties: {
            classEnrollmentId: uuidSchema,
            granteeId: uuidSchema,
            roleAssignmentId: uuidSchema,
            permission: {
              type: 'string',
              enum: ['read_gradebook', 'write_gradebook'],
            },
            evidenceVersionId: uuidSchema,
            validTo: { type: 'string', format: 'date-time' },
            attestation: { type: 'string', minLength: 20, maxLength: 1000 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: learnerGrantReceipt,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) =>
      service.grantLearnerGradebookAccess(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/operations/:operationId/learner-gradebook-grants/:grantId/revocation',
    {
      schema: {
        operationId: 'revokeLearnerGradebookAccess',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'operationId', 'grantId'],
          properties: {
            organizationId: uuidSchema,
            operationId: uuidSchema,
            grantId: uuidSchema,
          },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['reason'],
          properties: {
            reason: { type: 'string', minLength: 1, maxLength: 1000 },
          },
        },
        response: {
          200: learnerGrantReceipt,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) =>
      service.revokeLearnerGradebookAccess(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/operations/:operationId/learner-credential-grants',
    {
      schema: {
        operationId: 'listLearnerCredentialGrants',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'operationId'],
          properties: { organizationId: uuidSchema, operationId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: learningProjections.learnerCredentialGrants,
          ...awardErrors,
        },
      },
    },
    async (request) =>
      service.listLearnerCredentialGrants(
        bearerCredential(request.headers.authorization),
        request.params,
        request.query,
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/operations/:operationId/learner-credential-grants',
    {
      schema: {
        operationId: 'grantLearnerCredentialAccess',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'operationId'],
          properties: { organizationId: uuidSchema, operationId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'classEnrollmentId',
            'granteeId',
            'roleAssignmentId',
            'permission',
            'evidenceVersionId',
            'validTo',
            'attestation',
            'idempotencyKey',
          ],
          properties: {
            classEnrollmentId: uuidSchema,
            granteeId: uuidSchema,
            roleAssignmentId: uuidSchema,
            permission: {
              type: 'string',
              enum: ['issue_learning_credential', 'revoke_learning_credential'],
            },
            evidenceVersionId: uuidSchema,
            validTo: { type: 'string', format: 'date-time' },
            attestation: { type: 'string', minLength: 20, maxLength: 1000 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: learnerGrantReceipt,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) =>
      service.grantLearnerCredentialAccess(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/operations/:operationId/learner-credential-grants/:grantId/revocation',
    {
      schema: {
        operationId: 'revokeLearnerCredentialAccess',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'operationId', 'grantId'],
          properties: {
            organizationId: uuidSchema,
            operationId: uuidSchema,
            grantId: uuidSchema,
          },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['reason'],
          properties: {
            reason: { type: 'string', minLength: 1, maxLength: 1000 },
          },
        },
        response: {
          200: learnerGrantReceipt,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) =>
      service.revokeLearnerCredentialAccess(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );

  app.post(
    '/api/v1/classes/:classId/assignments',
    {
      schema: {
        operationId: 'createClassAssignment',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'instructions', 'idempotencyKey'],
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 200 },
            instructions: { type: 'string', minLength: 1, maxLength: 12000 },
            dueAt: { type: 'string', format: 'date-time', nullable: true },
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: learningProjections.createClassAssignment,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { classId } = request.params;
      const result = await service.createAssignment(
        bearerCredential(request.headers.authorization),
        classId,
        request.body,
      );
      return reply.status(201).send(result);
    },
  );

  app.patch(
    '/api/v1/assignments/:assignmentId',
    {
      schema: {
        operationId: 'updateDraftAssignment',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['assignmentId'],
          properties: { assignmentId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['expectedRevision', 'title', 'instructions'],
          properties: {
            expectedRevision: { type: 'integer', minimum: 1 },
            title: { type: 'string', minLength: 1, maxLength: 200 },
            instructions: { type: 'string', minLength: 1, maxLength: 12000 },
            dueAt: { type: 'string', format: 'date-time', nullable: true },
          },
        },
        response: {
          200: learningProjections.updateDraftAssignment,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const { assignmentId } = request.params;
      return service.updateAssignment(
        bearerCredential(request.headers.authorization),
        assignmentId,
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/assignments/:assignmentId/publish',
    {
      schema: {
        operationId: 'publishClassAssignment',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['assignmentId'],
          properties: { assignmentId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['revisionId', 'maxPoints', 'idempotencyKey'],
          properties: {
            revisionId: uuidSchema,
            maxPoints: {
              type: 'string',
              pattern: '^(?:0|[1-9]\\d{0,11})(?:\\.\\d{1,6})?$',
            },
            recipientEnrollmentIds: {
              type: 'array',
              minItems: 1,
              uniqueItems: true,
              items: uuidSchema,
            },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: learningProjections.publishClassAssignment,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const { assignmentId } = request.params;
      return service.publishAssignment(
        bearerCredential(request.headers.authorization),
        assignmentId,
        request.body,
      );
    },
  );

  app.get(
    '/api/v1/classes/:classId/curriculum/activities',
    {
      schema: {
        operationId: 'listClassCurriculumActivities',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: learningProjections.curriculumActivities,
          401: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const { classId } = request.params;
      return service.curriculum(
        bearerCredential(request.headers.authorization),
        classId,
        request.query,
      );
    },
  );

  app.get(
    '/api/v1/classes/:classId/learning-progress',
    {
      schema: {
        operationId: 'getClassLearningProgress',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        response: {
          200: learningProjections.progress,
          401: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const { classId } = request.params;
      return service.progress(
        bearerCredential(request.headers.authorization),
        classId,
      );
    },
  );

  app.get(
    '/api/v1/classes/:classId/lesson-notes',
    {
      schema: {
        operationId: 'listPrivateLessonNotes',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...pageQuerySchema.properties,
            lessonId: uuidSchema,
          },
        },
        response: {
          200: learningProjections.privateNotes,
          401: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const { classId } = request.params;
      return service.notes(
        bearerCredential(request.headers.authorization),
        classId,
        request.query,
      );
    },
  );

  app.put(
    '/api/v1/class-enrollments/:enrollmentId/lessons/:lessonId/note',
    {
      schema: {
        operationId: 'savePrivateLessonNote',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['enrollmentId', 'lessonId'],
          properties: {
            enrollmentId: uuidSchema,
            lessonId: uuidSchema,
          },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['expectedRevision', 'body', 'idempotencyKey'],
          properties: {
            expectedRevision: { type: 'integer', minimum: 0 },
            body: { type: 'string', minLength: 1, maxLength: 16000 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: learningProjections.savePrivateLessonNote,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const { enrollmentId, lessonId } = request.params;
      return service.saveNote(
        bearerCredential(request.headers.authorization),
        enrollmentId,
        lessonId,
        request.body,
      );
    },
  );

  app.get(
    '/api/v1/classes/:classId/assignments',
    {
      schema: {
        operationId: 'listClassAssignments',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: learningProjections.assignments,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.assignments(
        bearerCredential(request.headers.authorization),
        params.classId,
        request.query,
      );
    },
  );

  app.post(
    '/api/v1/assignments/:assignmentId/submissions',
    {
      schema: {
        operationId: 'createAssignmentSubmission',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['assignmentId'],
          properties: { assignmentId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['response', 'idempotencyKey'],
          properties: {
            response: { type: 'object', additionalProperties: true },
            uploadIds: {
              type: 'array',
              maxItems: 20,
              uniqueItems: true,
              items: uuidSchema,
            },
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: learningProjections.createAssignmentSubmission,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const params = request.params;
      const body = request.body;
      const result = await service.submit(
        bearerCredential(request.headers.authorization),
        params.assignmentId,
        body,
      );
      return reply.status(201).send(result);
    },
  );

  app.get(
    '/api/v1/classes/:classId/my-submissions',
    {
      schema: {
        operationId: 'listMyClassSubmissions',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: learningProjections.ownSubmissions,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) =>
      service.mySubmissions(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.query,
      ),
  );

  app.get(
    '/api/v1/classes/:classId/staff-assignments',
    {
      schema: {
        operationId: 'listStaffClassAssignments',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: learningProjections.staffAssignments,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) =>
      service.staffAssignments(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.query,
      ),
  );

  app.get(
    '/api/v1/classes/:classId/staff-gradebook',
    {
      schema: {
        operationId: 'listStaffClassGradebook',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: learningProjections.staffGradebook,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) =>
      service.staffGradebook(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.query,
      ),
  );

  app.get(
    '/api/v1/classes/:classId/outstanding-work',
    {
      schema: {
        operationId: 'listStaffOutstandingWork',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: learningProjections.staffOutstandingWork,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) =>
      service.staffOutstandingWork(
        bearerCredential(request.headers.authorization),
        request.params.classId,
        request.query,
      ),
  );

  app.post(
    '/api/v1/classes/:classId/evaluations/:evaluationId/missing-work',
    {
      schema: {
        operationId: 'recordMissingWork',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId', 'evaluationId'],
          properties: { classId: uuidSchema, evaluationId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['expectedHead', 'idempotencyKey'],
          properties: {
            reason: { type: 'string', minLength: 1, maxLength: 1000 },
            expectedHead: { type: 'integer', minimum: 0 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: learningProjections.recordMissingWork,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.recordMissingWork(
        bearerCredential(request.headers.authorization),
        params.classId,
        params.evaluationId,
        request.body,
      );
    },
  );

  app.get(
    '/api/v1/classes/:classId/submissions',
    {
      schema: {
        operationId: 'listClassSubmissions',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: learningProjections.submissions,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.submissions(
        bearerCredential(request.headers.authorization),
        params.classId,
        request.query,
      );
    },
  );

  app.post(
    '/api/v1/submissions/:submissionId/grades',
    {
      schema: {
        operationId: 'recordSubmissionGrade',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['submissionId'],
          properties: { submissionId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['points', 'feedback', 'expectedHead', 'idempotencyKey'],
          properties: {
            points: {
              type: 'string',
              pattern: '^(?:0|[1-9]\\d{0,11})(?:\\.\\d{1,6})?$',
            },
            feedback: { type: 'string', maxLength: 4000 },
            reason: { type: 'string', minLength: 1, maxLength: 1000 },
            rubricScores: rubricScoresSchema,
            expectedHead: { type: 'integer', minimum: 0 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: learningProjections.recordSubmissionGrade,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.grade(
        bearerCredential(request.headers.authorization),
        params.submissionId,
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/grade-revisions/:revisionId/release',
    {
      schema: {
        operationId: 'releaseGradeRevision',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['revisionId'],
          properties: { revisionId: uuidSchema },
        },
        response: {
          200: learningProjections.releaseGradeRevision,
          401: errorSchema,
          403: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.release(
        bearerCredential(request.headers.authorization),
        params.revisionId,
      );
    },
  );

  app.get(
    '/api/v1/classes/:classId/gradebook',
    {
      schema: {
        operationId: 'listClassGradebook',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: learningProjections.releasedGradebook,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.gradebook(
        bearerCredential(request.headers.authorization),
        params.classId,
        request.query,
      );
    },
  );

  app.post(
    '/api/v1/assessment-scoring-assignments/:scoringAssignmentId/key-scores',
    {
      schema: {
        operationId: 'scoreKeyedResponses',
        tags: ['Learning'],
        description:
          'Scores every submitted choice and number answer that has a clear key and no score, as the appointed scorer. A score a person gave is never replaced.',
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['scoringAssignmentId'],
          properties: { scoringAssignmentId: uuidSchema },
        },

        response: {
          200: learningProjections.scoreKeyedResponses,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.scoreKeyedResponses(
        bearerCredential(request.headers.authorization),
        params.scoringAssignmentId,
      );
    },
  );

  app.post(
    '/api/v1/classes/:classId/evaluations/:evaluationId/reopenings',
    {
      schema: {
        operationId: 'reopenAssignedWork',
        tags: ['Learning'],
        description:
          'Lets one learner submit again until a time the teacher sets: work returned for revision, or, without a submission, work accepted late. The learner is notified.',
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId', 'evaluationId'],
          properties: { classId: uuidSchema, evaluationId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['note', 'submitBy', 'idempotencyKey'],
          properties: {
            submissionId: {
              ...uuidSchema,
              description:
                'The latest submission being returned; omit when nothing was submitted.',
            },
            note: {
              type: 'string',
              minLength: 1,
              maxLength: 2000,
              pattern: '\\S',
            },
            submitBy: { type: 'string', format: 'date-time' },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: learningProjections.reopenAssignedWork,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.reopenAssignedWork(
        bearerCredential(request.headers.authorization),
        params.classId,
        params.evaluationId,
        request.body,
      );
    },
  );

  app.get(
    '/api/v1/assignments/:assignmentId/my-work',
    {
      schema: {
        operationId: 'getMyAssignmentWork',
        tags: ['Learning'],
        description:
          'The caller’s own submissions for one assignment with what they wrote, what the teacher said when returning them, and whether another can be sent.',
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['assignmentId'],
          properties: { assignmentId: uuidSchema },
        },

        response: {
          200: learningProjections.myAssignmentWork,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.myAssignmentWork(
        bearerCredential(request.headers.authorization),
        params.assignmentId,
      );
    },
  );

  app.get(
    '/api/v1/classes/:classId/missing-work-rule',
    {
      schema: {
        operationId: 'getMissingWorkRule',
        tags: ['Learning'],
        description:
          'Whether unsubmitted work in this Class is recorded as missing on its own.',
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },

        response: {
          200: learningProjections.missingWorkRule,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.missingWorkRule(
        bearerCredential(request.headers.authorization),
        params.classId,
      );
    },
  );

  app.put(
    '/api/v1/classes/:classId/missing-work-rule',
    {
      schema: {
        operationId: 'setMissingWorkRule',
        tags: ['Learning'],
        description:
          'Turns automatic missing work on or off for a Class. It covers work due after it is turned on and is recorded in the name of the teacher who set it.',
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['active', 'afterHours'],
          properties: {
            active: { type: 'boolean' },
            afterHours: { type: 'integer', minimum: 0, maximum: 336 },
          },
        },
        response: {
          200: learningProjections.missingWorkRule,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.setMissingWorkRule(
        bearerCredential(request.headers.authorization),
        params.classId,
        request.body,
      );
    },
  );

  app.get(
    '/api/v1/learners/:learnerId/classes/:classId/assignments',
    {
      schema: {
        operationId: 'listLearnerClassAssignments',
        tags: ['Learning'],
        description:
          'What was assigned to a learner in one Class and whether it was submitted, for a guardian who may read the learner’s grades. Never what the learner wrote.',
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['learnerId', 'classId'],
          properties: { learnerId: uuidSchema, classId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: learningProjections.learnerClassAssignments,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.learnerClassAssignments(
        bearerCredential(request.headers.authorization),
        params.learnerId,
        params.classId,
        request.query,
      );
    },
  );

  app.get(
    '/api/v1/learners/:learnerId/classes/:classId/gradebook',
    {
      schema: {
        operationId: 'listAuthorizedLearnerGradebook',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['learnerId', 'classId'],
          properties: { learnerId: uuidSchema, classId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: learningProjections.releasedGradebook,
          401: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const { learnerId, classId } = request.params;
      return service.guardianGradebook(
        bearerCredential(request.headers.authorization),
        learnerId,
        classId,
        request.query,
      );
    },
  );

  app.post(
    '/api/v1/class-enrollments/:enrollmentId/study-sessions',
    {
      schema: {
        operationId: 'startLearnerStudy',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['enrollmentId'],
          properties: { enrollmentId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['clientId', 'idempotencyKey'],
          properties: {
            clientId: uuidSchema,
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: {
            type: 'object',
            additionalProperties: false,
            required: ['studyId'],
            properties: { studyId: uuidSchema },
          },
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { enrollmentId } = request.params;
      const result = await service.startStudy(
        bearerCredential(request.headers.authorization),
        enrollmentId,
        request.body,
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/study-sessions/:studyId/activities',
    {
      schema: {
        operationId: 'recordLearnerStudyActivity',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['studyId'],
          properties: { studyId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['activityId', 'eventKey', 'kind', 'occurredAt', 'payload'],
          properties: {
            activityId: uuidSchema,
            eventKey: { type: 'string', minLength: 1, maxLength: 200 },
            kind: { type: 'string', minLength: 1, maxLength: 64 },
            occurredAt: { type: 'string', format: 'date-time' },
            payload: { type: 'object', additionalProperties: true },
          },
        },
        response: {
          201: learningProjections.recordLearnerStudyActivity,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { studyId } = request.params;
      const result = await service.recordStudyActivity(
        bearerCredential(request.headers.authorization),
        studyId,
        request.body,
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/study-sessions/:studyId/end',
    {
      schema: {
        operationId: 'endLearnerStudy',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['studyId'],
          properties: { studyId: uuidSchema },
        },
        response: {
          200: learningProjections.endLearnerStudy,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const { studyId } = request.params;
      return service.endStudy(
        bearerCredential(request.headers.authorization),
        studyId,
      );
    },
  );

  app.post(
    '/api/v1/study-sessions/:studyId/activities/:activityId/completion',
    {
      schema: {
        operationId: 'completeLearnerActivity',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['studyId', 'activityId'],
          properties: { studyId: uuidSchema, activityId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['idempotencyKey'],
          properties: { idempotencyKey: idempotency },
        },
        response: {
          201: learningProjections.completeLearnerActivity,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { studyId, activityId } = request.params;
      const result = await service.completeActivity(
        bearerCredential(request.headers.authorization),
        studyId,
        activityId,
        request.body,
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/assessment-administrations/:administrationId/attempts',
    {
      schema: {
        operationId: 'startFixedAssessment',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['administrationId'],
          properties: { administrationId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['enrollmentId', 'idempotencyKey'],
          properties: {
            enrollmentId: uuidSchema,
            grantId: uuidSchema,
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: {
            type: 'object',
            additionalProperties: false,
            required: ['attemptId'],
            properties: { attemptId: uuidSchema },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { administrationId } = request.params;
      const result = await service.startAssessment(
        bearerCredential(request.headers.authorization),
        administrationId,
        request.body,
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/assessment-item-banks/:bankId/items',
    {
      schema: {
        operationId: 'authorAssessmentItem',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['bankId'],
          properties: { bankId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'kind',
            'prompt',
            'maxPoints',
            'scoringKey',
            'idempotencyKey',
          ],
          properties: {
            kind: {
              type: 'string',
              enum: [
                'single_choice',
                'multiple_choice',
                'text',
                'numeric',
                'file',
                'practical',
                'other',
              ],
            },
            prompt: { type: 'object', additionalProperties: true },
            maxPoints: {
              type: 'string',
              pattern: '^(?:0|[1-9]\\d{0,11})(?:\\.\\d{1,6})?$',
            },
            scoringKey: { type: 'object', additionalProperties: true },
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: learningProjections.authorAssessmentItem,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { bankId } = request.params;
      const result = await service.authorAssessmentItem(
        bearerCredential(request.headers.authorization),
        bankId,
        request.body,
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/assessment-item-versions/:versionId/publish',
    {
      schema: {
        operationId: 'publishAssessmentItem',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['versionId'],
          properties: { versionId: uuidSchema },
        },
        response: {
          200: learningProjections.publishAssessmentItem,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const { versionId } = request.params;
      return service.publishAssessmentItem(
        bearerCredential(request.headers.authorization),
        versionId,
      );
    },
  );

  app.post(
    '/api/v1/assessments',
    {
      schema: {
        operationId: 'authorAssessmentForm',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'ownerId',
            'title',
            'configuration',
            'itemVersionIds',
            'idempotencyKey',
          ],
          properties: {
            ownerId: uuidSchema,
            title: { type: 'string', minLength: 1, maxLength: 200 },
            configuration: { type: 'object', additionalProperties: true },
            itemVersionIds: {
              type: 'array',
              minItems: 1,
              uniqueItems: true,
              items: uuidSchema,
            },
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: learningProjections.authorAssessmentForm,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await service.authorAssessmentForm(
        bearerCredential(request.headers.authorization),
        request.body,
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/assessment-versions/:versionId/publish',
    {
      schema: {
        operationId: 'publishAssessmentForm',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['versionId'],
          properties: { versionId: uuidSchema },
        },
        response: {
          200: learningProjections.publishAssessmentForm,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const { versionId } = request.params;
      return service.publishAssessmentForm(
        bearerCredential(request.headers.authorization),
        versionId,
      );
    },
  );

  app.post(
    '/api/v1/classes/:classId/assessment-administrations',
    {
      schema: {
        operationId: 'createAssessmentAdministration',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'assessmentVersionId',
            'opensAt',
            'purpose',
            'requiresAccessGrant',
            'requiresResultReview',
            'idempotencyKey',
          ],
          properties: {
            assessmentVersionId: uuidSchema,
            opensAt: { type: 'string', format: 'date-time' },
            closesAt: { type: 'string', format: 'date-time' },
            purpose: { type: 'string', enum: ['formative', 'assessed'] },
            requiresAccessGrant: { type: 'boolean' },
            requiresResultReview: { type: 'boolean' },
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: learningProjections.createAssessmentAdministration,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { classId } = request.params;
      const result = await service.createAssessmentAdministration(
        bearerCredential(request.headers.authorization),
        classId,
        request.body,
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/assessment-administrations/:administrationId/open',
    {
      schema: {
        operationId: 'openAssessmentAdministration',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['administrationId'],
          properties: { administrationId: uuidSchema },
        },
        response: {
          200: learningProjections.openAssessmentAdministration,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const { administrationId } = request.params;
      return service.openAssessmentAdministration(
        bearerCredential(request.headers.authorization),
        administrationId,
      );
    },
  );

  app.get(
    '/api/v1/classes/:classId/role-candidates',
    {
      schema: {
        operationId: 'listClassRoleCandidates',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: learningProjections.classRoleCandidates,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const { classId } = request.params;
      return service.classRoleCandidates(
        bearerCredential(request.headers.authorization),
        classId,
        request.query,
      );
    },
  );

  app.post(
    '/api/v1/assessment-administrations/:administrationId/scorers',
    {
      schema: {
        operationId: 'appointAssessmentScorer',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['administrationId'],
          properties: { administrationId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'scorerId',
            'roleAssignmentId',
            'validFrom',
            'idempotencyKey',
          ],
          properties: {
            scorerId: uuidSchema,
            roleAssignmentId: uuidSchema,
            validFrom: { type: 'string', format: 'date-time' },
            validTo: { type: 'string', format: 'date-time' },
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: learningProjections.appointAssessmentScorer,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { administrationId } = request.params;
      const result = await service.appointAssessmentScorer(
        bearerCredential(request.headers.authorization),
        administrationId,
        request.body,
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/assessment-administrations/:administrationId/access-grants',
    {
      schema: {
        operationId: 'grantAssessmentAccess',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['administrationId'],
          properties: { administrationId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['enrollmentId', 'validFrom', 'validTo', 'idempotencyKey'],
          properties: {
            enrollmentId: uuidSchema,
            validFrom: { type: 'string', format: 'date-time' },
            validTo: { type: 'string', format: 'date-time' },
            evidenceId: uuidSchema,
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: learningProjections.grantAssessmentAccess,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { administrationId } = request.params;
      const result = await service.grantAssessmentAccess(
        bearerCredential(request.headers.authorization),
        administrationId,
        request.body,
      );
      return reply.status(201).send(result);
    },
  );

  app.get(
    '/api/v1/assessment-scoring-assignments/:scoringAssignmentId/responses',
    {
      schema: {
        operationId: 'listAssessmentScoringResponses',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['scoringAssignmentId'],
          properties: { scoringAssignmentId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: learningProjections.scoringResponses,
          401: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const { scoringAssignmentId } = request.params;
      return service.scoringResponses(
        bearerCredential(request.headers.authorization),
        scoringAssignmentId,
        request.query,
      );
    },
  );

  app.post(
    '/api/v1/assessment-responses/:responseId/scores',
    {
      schema: {
        operationId: 'scoreAssessmentResponse',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['responseId'],
          properties: { responseId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'scoringAssignmentId',
            'expectedRevision',
            'points',
            'idempotencyKey',
          ],
          properties: {
            scoringAssignmentId: uuidSchema,
            expectedRevision: { type: 'integer', minimum: 0 },
            points: {
              type: 'string',
              pattern: '^(?:0|[1-9]\\d{0,11})(?:\\.\\d{1,6})?$',
            },
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: learningProjections.scoreAssessmentResponse,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { responseId } = request.params;
      const result = await service.scoreAssessmentResponse(
        bearerCredential(request.headers.authorization),
        responseId,
        request.body,
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/assessment-attempts/:attemptId/results',
    {
      schema: {
        operationId: 'finalizeAssessmentResult',
        summary: 'Make the scores of an attempt final',
        description:
          'expectedRevision is the attemptResult revision that was read with the answers, or 0 before the first result. A result that changed since is refused with 409.',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['attemptId'],
          properties: { attemptId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['expectedRevision', 'idempotencyKey'],
          properties: {
            expectedRevision: { type: 'integer', minimum: 0 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: learningProjections.finalizeAssessmentResult,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { attemptId } = request.params;
      const result = await service.finalizeAssessment(
        bearerCredential(request.headers.authorization),
        attemptId,
        request.body,
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/assessment-results/:resultId/reviews',
    {
      schema: {
        operationId: 'reviewAssessmentResult',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['resultId'],
          properties: { resultId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['roleAssignmentId', 'decision', 'idempotencyKey'],
          properties: {
            roleAssignmentId: uuidSchema,
            decision: {
              type: 'string',
              enum: ['accepted', 'returned', 'rejected'],
            },
            reason: { type: 'string', minLength: 1, maxLength: 2000 },
            evidenceId: uuidSchema,
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: learningProjections.reviewAssessmentResult,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { resultId } = request.params;
      const result = await service.reviewAssessment(
        bearerCredential(request.headers.authorization),
        resultId,
        request.body,
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/assessment-results/:resultId/adopt',
    {
      schema: {
        operationId: 'adoptAssessmentResultIntoGradebook',
        summary: 'Put an accepted result in the gradebook, once',
        description:
          'Asked again, by anyone, it answers with the grade that is already there. A result that is no longer the newest, or was returned since, is refused with 409.',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['resultId'],
          properties: { resultId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['reviewId', 'expectedHead', 'idempotencyKey'],
          properties: {
            reviewId: uuidSchema,
            expectedHead: { type: 'integer', minimum: 0 },
            feedback: { type: 'string', maxLength: 4000 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: learningProjections.adoptAssessmentResultIntoGradebook,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const { resultId } = request.params;
      return service.adoptAssessment(
        bearerCredential(request.headers.authorization),
        resultId,
        request.body,
      );
    },
  );

  app.get(
    '/api/v1/classes/:classId/my-assessments',
    {
      schema: {
        operationId: 'listMyOpenAssessments',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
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
                    'administrationId',
                    'title',
                    'purpose',
                    'opensAt',
                    'closesAt',
                    'accessGrantId',
                    'classEnrollmentId',
                    'attemptId',
                  ],
                  properties: {
                    administrationId: uuidSchema,
                    title: { type: 'string' },
                    purpose: {
                      type: 'string',
                      enum: ['formative', 'assessed'],
                    },
                    opensAt: { type: 'string', format: 'date-time' },
                    closesAt: { type: ['string', 'null'], format: 'date-time' },
                    accessGrantId: { ...uuidSchema, type: ['string', 'null'] },
                    classEnrollmentId: uuidSchema,
                    /** The attempt already started, to go on with. */
                    attemptId: { ...uuidSchema, type: ['string', 'null'] },
                  },
                },
              },
              nextCursor: { type: ['string', 'null'] },
            },
          },
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const { classId } = request.params;
      return service.myOpenAssessments(
        bearerCredential(request.headers.authorization),
        classId,
      );
    },
  );

  app.get(
    '/api/v1/assessment-attempts/:attemptId/items',
    {
      schema: {
        operationId: 'listFixedAssessmentItems',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['attemptId'],
          properties: { attemptId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: learningProjections.assessmentItems,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const { attemptId } = request.params;
      return service.assessmentItems(
        bearerCredential(request.headers.authorization),
        attemptId,
        request.query,
      );
    },
  );

  app.post(
    '/api/v1/assessment-attempts/:attemptId/items/:itemId/responses',
    {
      schema: {
        operationId: 'saveAssessmentResponse',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['attemptId', 'itemId'],
          properties: { attemptId: uuidSchema, itemId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['expectedRevision', 'response', 'idempotencyKey'],
          properties: {
            expectedRevision: { type: 'integer', minimum: 0 },
            response: { type: 'object', additionalProperties: true },
            idempotencyKey: idempotency,
          },
        },
        response: {
          201: {
            type: 'object',
            additionalProperties: false,
            required: ['responseId', 'attemptId', 'itemId'],
            properties: {
              responseId: uuidSchema,
              attemptId: uuidSchema,
              itemId: uuidSchema,
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { attemptId, itemId } = request.params;
      const result = await service.saveAssessment(
        bearerCredential(request.headers.authorization),
        attemptId,
        itemId,
        request.body,
      );
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/api/v1/assessment-attempts/:attemptId/submit',
    {
      schema: {
        operationId: 'submitFixedAssessment',
        tags: ['Learning'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['attemptId'],
          properties: { attemptId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['attemptId', 'state'],
            properties: {
              attemptId: uuidSchema,
              state: { type: 'string', enum: ['submitted'] },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const { attemptId } = request.params;
      return service.submitAssessment(
        bearerCredential(request.headers.authorization),
        attemptId,
      );
    },
  );
}
