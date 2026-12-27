import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import { bearerCredential } from '../../foundation/identity.js';
import { registerAdmissionReadRoutes } from './admission-routes.js';
import { registerCurriculumLibraryRoutes } from './curriculum-library-routes.js';
import { registerProgramConfigurationRoutes } from './program-configuration-routes.js';
import {
  errorSchema,
  idempotencyKeySchema as key,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { createProgramsService } from './service.js';
import { programResponses } from './contracts.js';

const text = { type: 'string', minLength: 1, maxLength: 200 } as const;
const instant = { type: 'string', minLength: 1, maxLength: 64 } as const;
const classParams = {
  type: 'object',
  additionalProperties: false,
  required: ['classId'],
  properties: { classId: uuidSchema },
} as const;
const bearer = [{ bearerAuth: [] }] as const;

export function registerProgramsRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createProgramsService(database);
  const credential = (header: string | undefined) => bearerCredential(header);

  app.get(
    '/api/v1/programs',
    {
      schema: {
        operationId: 'listPrograms',
        tags: ['Programs'],
        security: bearer,
        querystring: pageQuerySchema,
        response: { 200: programResponses.listPrograms, 401: errorSchema },
      },
    },
    async (request) =>
      service.programs(
        credential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );
  app.get(
    '/api/v1/offerings',
    {
      schema: {
        operationId: 'listOfferings',
        tags: ['Programs'],
        security: bearer,
        querystring: pageQuerySchema,
        response: { 200: programResponses.listOfferings, 401: errorSchema },
      },
    },
    async (request) =>
      service.offerings(
        credential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );
  app.get(
    '/api/v1/deployments',
    {
      schema: {
        operationId: 'listDeployments',
        tags: ['Programs'],
        security: bearer,
        querystring: pageQuerySchema,
        response: { 200: programResponses.listDeployments, 401: errorSchema },
      },
    },
    async (request) =>
      service.deployments(
        credential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );
  app.get(
    '/api/v1/deployments/:deploymentId',
    {
      schema: {
        operationId: 'getDeployment',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['deploymentId'],
          properties: { deploymentId: uuidSchema },
        },
        response: {
          200: programResponses.getDeployment,
          401: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { deploymentId: string };
      return service.deployment(
        credential(request.headers.authorization),
        params.deploymentId,
      );
    },
  );
  app.get(
    '/api/v1/classes/:classId/registration',
    {
      schema: {
        operationId: 'getClassRegistration',
        tags: ['Programs'],
        security: bearer,
        params: classParams,
        response: {
          200: programResponses.getClassRegistration,
          401: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { classId: string };
      return service.registration(
        credential(request.headers.authorization),
        params.classId,
      );
    },
  );
  app.get(
    '/api/v1/classes/:classId/registration/people/:personId',
    {
      schema: {
        operationId: 'getClassRegistrationReadback',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId', 'personId'],
          properties: { classId: uuidSchema, personId: uuidSchema },
        },
        response: {
          200: programResponses.getClassRegistrationReadback,
          401: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { classId: string; personId: string };
      return service.registrationReadback(
        credential(request.headers.authorization),
        params.classId,
        params.personId,
      );
    },
  );
  app.get(
    '/api/v1/classes/:classId/curriculum',
    {
      schema: {
        operationId: 'getClassCurriculum',
        tags: ['Programs'],
        security: bearer,
        params: classParams,
        response: {
          200: programResponses.getClassCurriculum,
          401: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { classId: string };
      return service.curriculum(
        credential(request.headers.authorization),
        params.classId,
      );
    },
  );
  app.get(
    '/api/v1/enrollments',
    {
      schema: {
        operationId: 'listEnrollmentPlacements',
        tags: ['Programs'],
        security: bearer,
        querystring: pageQuerySchema,
        response: {
          200: programResponses.listEnrollmentPlacements,
          401: errorSchema,
        },
      },
    },
    async (request) =>
      service.placements(
        credential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.get(
    '/api/v1/enrollments/:enrollmentId/lifecycle-events',
    {
      schema: {
        operationId: 'listProgramEnrollmentLifecycleEvents',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['enrollmentId'],
          properties: { enrollmentId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: programResponses.listProgramEnrollmentLifecycleEvents,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { enrollmentId: string };
      return service.programEnrollmentLifecycle(
        credential(request.headers.authorization),
        params.enrollmentId,
        request.query as { limit?: number; cursor?: string },
      );
    },
  );

  app.get(
    '/api/v1/class-enrollments/:classEnrollmentId/lifecycle-events',
    {
      schema: {
        operationId: 'listClassEnrollmentLifecycleEvents',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classEnrollmentId'],
          properties: { classEnrollmentId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: programResponses.listClassEnrollmentLifecycleEvents,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { classEnrollmentId: string };
      return service.classEnrollmentLifecycle(
        credential(request.headers.authorization),
        params.classEnrollmentId,
        request.query as { limit?: number; cursor?: string },
      );
    },
  );

  app.get(
    '/api/v1/offering-versions/:offeringVersionId/learning-requirements',
    {
      schema: {
        operationId: 'listLearningRequirements',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['offeringVersionId'],
          properties: { offeringVersionId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: programResponses.listLearningRequirements,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { offeringVersionId: string };
      return service.listLearningRequirements(
        credential(request.headers.authorization),
        params.offeringVersionId,
        request.query as { limit?: number; cursor?: string },
      );
    },
  );

  app.post(
    '/api/v1/learning-requirements',
    {
      schema: {
        operationId: 'defineLearningRequirement',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'offeringVersionId',
            'rule',
            'idempotencyKey',
          ],
          properties: {
            operationId: uuidSchema,
            offeringVersionId: uuidSchema,
            courseVersionId: uuidSchema,
            competencyVersionId: uuidSchema,
            requiredCourseVersionId: uuidSchema,
            refreshAfterDays: { type: 'integer', minimum: 1, maximum: 36500 },
            rule: { type: 'object', additionalProperties: true },
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.defineLearningRequirement,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      if (request.headers['x-becomuna-site'] !== undefined) {
        throw new ApiError(
          403,
          'context_required',
          'Choose the operation workspace to define learning requirements.',
        );
      }
      return service.defineLearningRequirement(
        credential(request.headers.authorization),
        request.body as {
          operationId: string;
          offeringVersionId: string;
          courseVersionId?: string;
          competencyVersionId?: string;
          requiredCourseVersionId?: string;
          refreshAfterDays?: number;
          rule: Record<string, unknown>;
          idempotencyKey: string;
        },
      );
    },
  );

  app.get(
    '/api/v1/enrollments/:enrollmentId/learner-requirement-assignments',
    {
      schema: {
        operationId: 'listLearnerRequirementAssignments',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['enrollmentId'],
          properties: { enrollmentId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: programResponses.listLearnerRequirementAssignments,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { enrollmentId: string };
      return service.listLearnerRequirementAssignments(
        credential(request.headers.authorization),
        params.enrollmentId,
        request.query as { limit?: number; cursor?: string },
      );
    },
  );

  app.post(
    '/api/v1/enrollments/:enrollmentId/learning-requirement-provisions',
    {
      schema: {
        operationId: 'provisionEnrollmentLearningRequirements',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['enrollmentId'],
          properties: { enrollmentId: uuidSchema },
        },
        response: {
          200: programResponses.provisionEnrollmentLearningRequirements,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      if (request.headers['x-becomuna-site'] !== undefined) {
        throw new ApiError(
          403,
          'context_required',
          'Choose the operation workspace to provision enrollment learning requirements.',
        );
      }
      const params = request.params as { enrollmentId: string };
      return service.provisionEnrollmentLearningRequirements(
        credential(request.headers.authorization),
        params.enrollmentId,
      );
    },
  );

  app.post(
    '/api/v1/enrollments/:enrollmentId/learner-requirement-assignments',
    {
      schema: {
        operationId: 'assignLearnerRequirement',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['enrollmentId'],
          properties: { enrollmentId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['requirementId', 'idempotencyKey'],
          properties: {
            requirementId: uuidSchema,
            dueAt: text,
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.assignLearnerRequirement,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      if (request.headers['x-becomuna-site'] !== undefined) {
        throw new ApiError(
          403,
          'context_required',
          'Choose the operation workspace to assign learner requirements.',
        );
      }
      const params = request.params as { enrollmentId: string };
      return service.assignLearnerRequirement(
        credential(request.headers.authorization),
        params.enrollmentId,
        request.body as {
          requirementId: string;
          dueAt?: string;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/learner-requirement-assignments/:assignmentId/transitions',
    {
      schema: {
        operationId: 'transitionLearnerRequirementAssignment',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['assignmentId'],
          properties: { assignmentId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['expectedState', 'nextState'],
          properties: {
            expectedState: {
              type: 'string',
              enum: ['assigned', 'satisfied', 'waived', 'expired', 'cancelled'],
            },
            nextState: {
              type: 'string',
              enum: ['assigned', 'satisfied', 'waived', 'expired', 'cancelled'],
            },
            outcomeId: uuidSchema,
          },
        },
        response: {
          200: programResponses.transitionLearnerRequirementAssignment,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { assignmentId: string };
      return service.transitionLearnerRequirementAssignment(
        credential(request.headers.authorization),
        params.assignmentId,
        request.body as {
          expectedState: string;
          nextState: string;
          outcomeId?: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/class-outcomes/:outcomeId/learner-requirement-reconciliations',
    {
      schema: {
        operationId: 'reconcileLearnerRequirementsForOutcome',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['outcomeId'],
          properties: { outcomeId: uuidSchema },
        },
        response: {
          200: programResponses.reconcileLearnerRequirementsForOutcome,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { outcomeId: string };
      return service.reconcileLearnerRequirementsForOutcome(
        credential(request.headers.authorization),
        params.outcomeId,
      );
    },
  );

  app.post(
    '/api/v1/offerings/publications',
    {
      schema: {
        operationId: 'publishOffering',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'programTitle',
            'offeringTitle',
            'description',
            'revision',
            'creditEligible',
            'idempotencyKey',
          ],
          properties: {
            operationId: uuidSchema,
            programId: {
              ...uuidSchema,
              description:
                'Adds the offering to this program of the operation organization. Its title must match. Omit to create a program.',
            },
            programTitle: text,
            offeringTitle: text,
            description: text,
            revision: { type: 'integer', minimum: 1, maximum: 1000 },
            creditEligible: { type: 'boolean' },
            courseVersionIds: {
              type: 'array',
              items: uuidSchema,
              minItems: 1,
              maxItems: 100,
              uniqueItems: true,
            },
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.publishOffering,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.publishOffering(
        credential(request.headers.authorization),
        request.body as {
          operationId: string;
          programId?: string;
          programTitle: string;
          offeringTitle: string;
          description: string;
          revision: number;
          creditEligible: boolean;
          courseVersionIds?: string[];
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/deployments',
    {
      schema: {
        operationId: 'deployOffering',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'offeringVersionId',
            'name',
            'startsAt',
            'endsAt',
            'idempotencyKey',
          ],
          properties: {
            operationId: uuidSchema,
            offeringVersionId: uuidSchema,
            authorizationId: uuidSchema,
            name: text,
            startsAt: instant,
            endsAt: instant,
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.deployOffering,
          400: errorSchema,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.deployOffering(
        credential(request.headers.authorization),
        request.body as {
          operationId: string;
          offeringVersionId: string;
          authorizationId?: string;
          name: string;
          startsAt: string;
          endsAt: string;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/classes',
    {
      schema: {
        operationId: 'placeClass',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'deploymentId',
            'title',
            'deliveryMode',
            'sessionCount',
            'idempotencyKey',
          ],
          properties: {
            deploymentId: uuidSchema,
            title: text,
            deliveryMode: {
              type: 'string',
              enum: [
                'onsite',
                'online_live',
                'self_paced',
                'blended',
                'facilitated',
              ],
            },
            capacity: { type: 'integer', minimum: 1, nullable: true },
            startsAt: { ...instant, nullable: true },
            endsAt: { ...instant, nullable: true },
            sessionCount: { type: 'integer', minimum: 0, maximum: 12 },
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.placeClass,
          400: errorSchema,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.placeClass(
        credential(request.headers.authorization),
        request.body as {
          deploymentId: string;
          title: string;
          deliveryMode: string;
          capacity: number | null;
          startsAt: string | null;
          endsAt: string | null;
          sessionCount: number;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/classes/:classId/registration',
    {
      schema: {
        operationId: 'setClassRegistration',
        tags: ['Programs'],
        security: bearer,
        params: classParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['open', 'audience', 'idempotencyKey'],
          properties: {
            open: { type: 'boolean' },
            audience: { type: 'string', enum: ['enrolled', 'invited', 'open'] },
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.setClassRegistration,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { classId: string };
      return service.setRegistration(
        credential(request.headers.authorization),
        params.classId,
        request.body as {
          open: boolean;
          audience: string;
          idempotencyKey: string;
        },
      );
    },
  );

  const ageClassification = {
    type: 'string',
    enum: ['adult_only', 'minor_only', 'all_ages'],
  } as const;
  app.get(
    '/api/v1/classes/:classId/age-policy',
    {
      schema: {
        operationId: 'getClassAgePolicy',
        tags: ['Programs'],
        security: bearer,
        params: classParams,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: [
              'classId',
              'ageClassification',
              'authorizedPickupRequired',
              'canManage',
            ],
            properties: {
              classId: uuidSchema,
              // Both null: the Class has no designation and keeps the
              // existing adult rule for room departure.
              ageClassification: { ...ageClassification, nullable: true },
              authorizedPickupRequired: { type: 'boolean', nullable: true },
              canManage: { type: 'boolean' },
            },
          },
          401: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { classId: string };
      return service.agePolicy(
        credential(request.headers.authorization),
        params.classId,
      );
    },
  );

  app.put(
    '/api/v1/classes/:classId/age-policy',
    {
      schema: {
        operationId: 'setClassAgePolicy',
        tags: ['Programs'],
        security: bearer,
        params: classParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'ageClassification',
            'authorizedPickupRequired',
            'idempotencyKey',
          ],
          properties: {
            ageClassification,
            // An 18+ Class never requires pickup; the database refuses it.
            authorizedPickupRequired: { type: 'boolean' },
            idempotencyKey: key,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: [
              'classId',
              'ageClassification',
              'authorizedPickupRequired',
              'idempotencyKey',
            ],
            properties: {
              classId: uuidSchema,
              ageClassification,
              authorizedPickupRequired: { type: 'boolean' },
              idempotencyKey: { type: 'string' },
            },
          },
          400: errorSchema,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { classId: string };
      return service.setAgePolicy(
        credential(request.headers.authorization),
        params.classId,
        request.body as {
          ageClassification: 'adult_only' | 'minor_only' | 'all_ages';
          authorizedPickupRequired: boolean;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/classes/:classId/registration/consent-policy',
    {
      schema: {
        operationId: 'publishRegistrationConsentPolicy',
        tags: ['Programs'],
        security: bearer,
        params: classParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'consentVersion',
            'consentText',
            'consentDigest',
            'idempotencyKey',
          ],
          properties: {
            consentVersion: { type: 'string', minLength: 3, maxLength: 80 },
            consentText: { type: 'string', minLength: 25, maxLength: 4000 },
            consentDigest: {
              type: 'string',
              pattern: '^[a-f0-9]{64}$',
            },
            idempotencyKey: key,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: [
              'windowId',
              'classId',
              'consentVersion',
              'consentDigest',
              'idempotencyKey',
            ],
            properties: {
              windowId: uuidSchema,
              classId: uuidSchema,
              consentVersion: { type: 'string' },
              consentDigest: { type: 'string' },
              idempotencyKey: { type: 'string' },
            },
          },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { classId: string };
      return service.publishRegistrationConsentPolicy(
        credential(request.headers.authorization),
        params.classId,
        request.body as {
          consentVersion: string;
          consentText: string;
          consentDigest: string;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/enrollment-consents',
    {
      schema: {
        operationId: 'acceptEnrollmentConsent',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'personId',
            'classId',
            'consentVersion',
            'consentDigest',
            'acceptedConsent',
            'idempotencyKey',
          ],
          properties: {
            personId: uuidSchema,
            classId: uuidSchema,
            consentVersion: { type: 'string', minLength: 3, maxLength: 80 },
            consentDigest: {
              type: 'string',
              pattern: '^[a-f0-9]{64}$',
            },
            acceptedConsent: { type: 'boolean', const: true },
            idempotencyKey: key,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: [
              'consentId',
              'consentScopeId',
              'subjectId',
              'actorId',
              'policyRevision',
              'decision',
              'recordedAt',
            ],
            properties: {
              consentId: uuidSchema,
              consentScopeId: uuidSchema,
              subjectId: uuidSchema,
              actorId: uuidSchema,
              policyRevision: { type: 'string' },
              decision: { type: 'string' },
              recordedAt: { type: 'string', format: 'date-time' },
            },
          },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.acceptEnrollmentConsent(
        credential(request.headers.authorization),
        request.body as {
          personId: string;
          classId: string;
          consentVersion: string;
          consentDigest: string;
          acceptedConsent: boolean;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/enrollment-consents/:consentId/revocation',
    {
      schema: {
        operationId: 'revokeEnrollmentConsent',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['consentId'],
          properties: { consentId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['idempotencyKey'],
          properties: { idempotencyKey: key },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: [
              'consentId',
              'priorConsentId',
              'subjectId',
              'decision',
              'isCurrent',
            ],
            properties: {
              consentId: uuidSchema,
              priorConsentId: uuidSchema,
              subjectId: uuidSchema,
              decision: { type: 'string' },
              isCurrent: { type: 'boolean' },
            },
          },
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.revokeEnrollmentConsent(
        credential(request.headers.authorization),
        (request.params as { consentId: string }).consentId,
        request.body as { idempotencyKey: string },
      ),
  );

  app.post(
    '/api/v1/application-drafts',
    {
      schema: {
        operationId: 'saveApplicationDraft',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['deploymentId', 'personId', 'idempotencyKey'],
          properties: {
            deploymentId: uuidSchema,
            personId: uuidSchema,
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.saveApplicationDraft,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.saveApplicationDraft(
        credential(request.headers.authorization),
        request.body as {
          deploymentId: string;
          personId: string;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/applications',
    {
      schema: {
        operationId: 'submitApplication',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['deploymentId', 'personId', 'idempotencyKey'],
          properties: {
            deploymentId: uuidSchema,
            personId: uuidSchema,
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.submitApplication,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.submitApplication(
        credential(request.headers.authorization),
        request.body as {
          deploymentId: string;
          personId: string;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/applications/:applicationId/decisions',
    {
      schema: {
        operationId: 'decideApplication',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['applicationId'],
          properties: { applicationId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['decision', 'reason', 'idempotencyKey'],
          properties: {
            decision: {
              type: 'string',
              enum: ['admit', 'deny', 'waitlist', 'defer'],
            },
            reason: text,
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.decideApplication,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { applicationId: string };
      return service.decideApplication(
        credential(request.headers.authorization),
        params.applicationId,
        request.body as {
          decision: string;
          reason: string;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/applications/:applicationId/withdrawal',
    {
      schema: {
        operationId: 'withdrawApplication',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['applicationId'],
          properties: { applicationId: uuidSchema },
        },
        response: {
          200: programResponses.withdrawApplication,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { applicationId: string };
      return service.withdrawApplication(
        credential(request.headers.authorization),
        params.applicationId,
      );
    },
  );

  app.post(
    '/api/v1/applications/:applicationId/submission',
    {
      schema: {
        operationId: 'resubmitApplication',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['applicationId'],
          properties: { applicationId: uuidSchema },
        },
        response: {
          200: programResponses.resubmitApplication,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { applicationId: string };
      return service.resubmitApplication(
        credential(request.headers.authorization),
        params.applicationId,
      );
    },
  );

  app.post(
    '/api/v1/applications/:applicationId/reviews',
    {
      schema: {
        operationId: 'markApplicationUnderReview',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['applicationId'],
          properties: { applicationId: uuidSchema },
        },
        response: {
          200: programResponses.markApplicationUnderReview,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      if (request.headers['x-becomuna-site'] !== undefined) {
        throw new ApiError(
          403,
          'context_required',
          'Choose the operation workspace to review deployment-level applications.',
        );
      }
      const params = request.params as { applicationId: string };
      return service.markApplicationUnderReview(
        credential(request.headers.authorization),
        params.applicationId,
      );
    },
  );

  app.get(
    '/api/v1/applications/:applicationId/review-items',
    {
      schema: {
        operationId: 'listAdmissionApplicationReviewItems',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['applicationId'],
          properties: { applicationId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: programResponses.listAdmissionApplicationReviewItems,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { applicationId: string };
      return service.listAdmissionApplicationReviewItems(
        credential(request.headers.authorization),
        params.applicationId,
        request.query as { limit?: number; cursor?: string },
      );
    },
  );

  app.post(
    '/api/v1/applications/:applicationId/information-requests',
    {
      schema: {
        operationId: 'requestAdmissionApplicationInformation',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['applicationId'],
          properties: { applicationId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['message', 'idempotencyKey'],
          properties: {
            message: text,
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.requestAdmissionApplicationInformation,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      if (request.headers['x-becomuna-site'] !== undefined) {
        throw new ApiError(
          403,
          'context_required',
          'Choose the operation workspace to request admission application information.',
        );
      }
      const params = request.params as { applicationId: string };
      return service.requestAdmissionApplicationInformation(
        credential(request.headers.authorization),
        params.applicationId,
        request.body as { message: string; idempotencyKey: string },
      );
    },
  );

  app.post(
    '/api/v1/admission-application-review-items/:requestId/cancellation',
    {
      schema: {
        operationId: 'cancelAdmissionApplicationInformationRequest',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['requestId'],
          properties: { requestId: uuidSchema },
        },
        response: {
          200: programResponses.cancelAdmissionApplicationInformationRequest,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      if (request.headers['x-becomuna-site'] !== undefined) {
        throw new ApiError(
          403,
          'context_required',
          'Choose the operation workspace to cancel an admission information request.',
        );
      }
      const params = request.params as { requestId: string };
      return service.cancelAdmissionApplicationInformationRequest(
        credential(request.headers.authorization),
        params.requestId,
      );
    },
  );

  app.post(
    '/api/v1/applications/:applicationId/review-notes',
    {
      schema: {
        operationId: 'recordAdmissionApplicationReviewNote',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['applicationId'],
          properties: { applicationId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['audience', 'body', 'idempotencyKey'],
          properties: {
            audience: {
              type: 'string',
              enum: ['applicant', 'registrar_internal'],
            },
            body: text,
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.recordAdmissionApplicationReviewNote,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      if (request.headers['x-becomuna-site'] !== undefined) {
        throw new ApiError(
          403,
          'context_required',
          'Choose the operation workspace to record admission review notes.',
        );
      }
      const params = request.params as { applicationId: string };
      return service.recordAdmissionApplicationReviewNote(
        credential(request.headers.authorization),
        params.applicationId,
        request.body as {
          audience: string;
          body: string;
          idempotencyKey: string;
        },
      );
    },
  );

  app.get(
    '/api/v1/admission-offers/:offerId/conditions',
    {
      schema: {
        operationId: 'listAdmissionOfferConditions',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['offerId'],
          properties: { offerId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: programResponses.listAdmissionOfferConditions,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { offerId: string };
      return service.listAdmissionOfferConditions(
        credential(request.headers.authorization),
        params.offerId,
        request.query as { limit?: number; cursor?: string },
      );
    },
  );

  app.post(
    '/api/v1/admission-offers/:offerId/conditions',
    {
      schema: {
        operationId: 'recordAdmissionOfferCondition',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['offerId'],
          properties: { offerId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['description', 'idempotencyKey'],
          properties: {
            description: text,
            dueAt: text,
            learningRequirementId: uuidSchema,
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.recordAdmissionOfferCondition,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      if (request.headers['x-becomuna-site'] !== undefined) {
        throw new ApiError(
          403,
          'context_required',
          'Choose the operation workspace to record admission offer conditions.',
        );
      }
      const params = request.params as { offerId: string };
      return service.recordAdmissionOfferCondition(
        credential(request.headers.authorization),
        params.offerId,
        request.body as {
          description: string;
          dueAt?: string;
          learningRequirementId?: string;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/admission-offer-conditions/:conditionId/transitions',
    {
      schema: {
        operationId: 'transitionAdmissionOfferCondition',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['conditionId'],
          properties: { conditionId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['expectedState', 'nextState'],
          properties: {
            expectedState: {
              type: 'string',
              enum: ['open', 'satisfied', 'waived', 'expired', 'cancelled'],
            },
            nextState: {
              type: 'string',
              enum: ['open', 'satisfied', 'waived', 'expired', 'cancelled'],
            },
          },
        },
        response: {
          200: programResponses.transitionAdmissionOfferCondition,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { conditionId: string };
      return service.transitionAdmissionOfferCondition(
        credential(request.headers.authorization),
        params.conditionId,
        request.body as { expectedState: string; nextState: string },
      );
    },
  );

  app.post(
    '/api/v1/admission-offers/:offerId/expiry-extensions',
    {
      schema: {
        operationId: 'extendAdmissionOfferExpiry',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['offerId'],
          properties: { offerId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['expiresAt'],
          properties: { expiresAt: text },
        },
        response: {
          200: programResponses.extendAdmissionOfferExpiry,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      if (request.headers['x-becomuna-site'] !== undefined) {
        throw new ApiError(
          403,
          'context_required',
          'Choose the operation workspace to extend admission offer expiry.',
        );
      }
      const params = request.params as { offerId: string };
      return service.extendAdmissionOfferExpiry(
        credential(request.headers.authorization),
        params.offerId,
        request.body as { expiresAt: string },
      );
    },
  );

  app.post(
    '/api/v1/admission-offers/:offerId/responses',
    {
      schema: {
        operationId: 'respondAdmissionOffer',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['offerId'],
          properties: { offerId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['response'],
          properties: {
            response: { type: 'string', enum: ['accept', 'decline'] },
          },
        },
        response: {
          200: programResponses.respondAdmissionOffer,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { offerId: string };
      return service.respondAdmissionOffer(
        credential(request.headers.authorization),
        params.offerId,
        request.body as { response: 'accept' | 'decline' },
      );
    },
  );

  app.post(
    '/api/v1/class-enrollments',
    {
      schema: {
        operationId: 'enrollInClass',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['personId', 'classId', 'creditMode', 'idempotencyKey'],
          properties: {
            personId: uuidSchema,
            classId: uuidSchema,
            creditMode: {
              type: 'string',
              enum: ['credit', 'noncredit', 'audit'],
            },
            admissionOfferId: { ...uuidSchema, nullable: true },
            repeatAuthorizationId: { ...uuidSchema, nullable: true },
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.enrollInClass,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.enroll(
        credential(request.headers.authorization),
        request.body as {
          personId: string;
          classId: string;
          creditMode: string;
          admissionOfferId?: string | null;
          repeatAuthorizationId?: string | null;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/seat-reservations',
    {
      schema: {
        operationId: 'holdClassSeat',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['personId', 'classId', 'creditMode', 'idempotencyKey'],
          properties: {
            personId: uuidSchema,
            classId: uuidSchema,
            creditMode: {
              type: 'string',
              enum: ['credit', 'noncredit', 'audit'],
            },
            admissionOfferId: uuidSchema,
            repeatAuthorizationId: uuidSchema,
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.holdClassSeat,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.holdSeat(
        credential(request.headers.authorization),
        request.body as {
          personId: string;
          classId: string;
          creditMode: string;
          admissionOfferId?: string;
          repeatAuthorizationId?: string;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/waitlist-entries',
    {
      schema: {
        operationId: 'joinClassWaitlist',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['personId', 'classId', 'creditMode', 'idempotencyKey'],
          properties: {
            personId: uuidSchema,
            classId: uuidSchema,
            creditMode: {
              type: 'string',
              enum: ['credit', 'noncredit', 'audit'],
            },
            admissionOfferId: uuidSchema,
            repeatAuthorizationId: uuidSchema,
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.joinClassWaitlist,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.joinWaitlist(
        credential(request.headers.authorization),
        request.body as {
          personId: string;
          classId: string;
          creditMode: string;
          admissionOfferId?: string;
          repeatAuthorizationId?: string;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/seat-reservations/:reservationId/claim',
    {
      schema: {
        operationId: 'claimClassSeat',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['reservationId'],
          properties: { reservationId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['personId', 'creditMode', 'idempotencyKey'],
          properties: {
            personId: uuidSchema,
            creditMode: {
              type: 'string',
              enum: ['credit', 'noncredit', 'audit'],
            },
            admissionOfferId: uuidSchema,
            repeatAuthorizationId: uuidSchema,
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.claimClassSeat,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { reservationId: string };
      return service.claimSeat(
        credential(request.headers.authorization),
        params.reservationId,
        request.body as {
          personId: string;
          creditMode: string;
          admissionOfferId?: string;
          repeatAuthorizationId?: string;
          idempotencyKey: string;
        },
      );
    },
  );

  app.post(
    '/api/v1/seat-reservations/:reservationId/release',
    {
      schema: {
        operationId: 'releaseClassSeat',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['reservationId'],
          properties: { reservationId: uuidSchema },
        },
        response: {
          200: programResponses.releaseClassSeat,
          401: errorSchema,
          404: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { reservationId: string };
      return service.releaseSeat(
        credential(request.headers.authorization),
        params.reservationId,
      );
    },
  );

  app.post(
    '/api/v1/class-enrollments/:classEnrollmentId/withdrawal',
    {
      schema: {
        operationId: 'withdrawClassEnrollment',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classEnrollmentId'],
          properties: { classEnrollmentId: uuidSchema },
        },
        response: {
          200: programResponses.withdrawClassEnrollment,
          401: errorSchema,
          404: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { classEnrollmentId: string };
      return service.withdraw(
        credential(request.headers.authorization),
        params.classEnrollmentId,
      );
    },
  );

  app.post(
    '/api/v1/class-enrollments/:classEnrollmentId/transfer',
    {
      schema: {
        operationId: 'transferClassEnrollment',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classEnrollmentId'],
          properties: { classEnrollmentId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['targetClassId', 'idempotencyKey'],
          properties: { targetClassId: uuidSchema, idempotencyKey: key },
        },
        response: {
          200: programResponses.transferClassEnrollment,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { classEnrollmentId: string };
      return service.transfer(
        credential(request.headers.authorization),
        params.classEnrollmentId,
        request.body as { targetClassId: string; idempotencyKey: string },
      );
    },
  );

  app.post(
    '/api/v1/class-repeat-authorizations',
    {
      schema: {
        operationId: 'authorizeClassRepeat',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['priorClassEnrollmentId', 'idempotencyKey'],
          properties: {
            priorClassEnrollmentId: uuidSchema,
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.authorizeClassRepeat,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.authorizeRepeat(
        credential(request.headers.authorization),
        request.body as {
          priorClassEnrollmentId: string;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/cohorts',
    {
      schema: {
        operationId: 'openCohort',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['deploymentId', 'code', 'title', 'idempotencyKey'],
          properties: {
            deploymentId: uuidSchema,
            code: text,
            title: text,
            capacity: { type: 'integer', minimum: 1, nullable: true },
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.openCohort,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.openCohort(
        credential(request.headers.authorization),
        request.body as {
          deploymentId: string;
          code: string;
          title: string;
          capacity: number | null;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/cohorts/:cohortId/members',
    {
      schema: {
        operationId: 'joinCohort',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['cohortId'],
          properties: { cohortId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['enrollmentId', 'idempotencyKey'],
          properties: { enrollmentId: uuidSchema, idempotencyKey: key },
        },
        response: {
          200: programResponses.joinCohort,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { cohortId: string };
      return service.joinCohort(
        credential(request.headers.authorization),
        params.cohortId,
        request.body as { enrollmentId: string; idempotencyKey: string },
      );
    },
  );

  app.post(
    '/api/v1/cohorts/:cohortId/classes',
    {
      schema: {
        operationId: 'associateCohortClass',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['cohortId'],
          properties: { cohortId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['classId', 'idempotencyKey'],
          properties: { classId: uuidSchema, idempotencyKey: key },
        },
        response: {
          200: programResponses.associateCohortClass,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { cohortId: string };
      return service.associateCohortClass(
        credential(request.headers.authorization),
        params.cohortId,
        request.body as { classId: string; idempotencyKey: string },
      );
    },
  );

  app.post(
    '/api/v1/curriculum/assets',
    {
      schema: {
        operationId: 'registerContentAsset',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'storageKey',
            'mimeType',
            'digest',
            'idempotencyKey',
          ],
          properties: {
            operationId: uuidSchema,
            storageKey: text,
            mimeType: text,
            digest: { type: 'string', pattern: '^[0-9a-f]{64}$' },
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.registerContentAsset,
          400: errorSchema,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.registerContentAsset(
        credential(request.headers.authorization),
        request.body as {
          operationId: string;
          storageKey: string;
          mimeType: string;
          digest: string;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/curriculum/rights',
    {
      schema: {
        operationId: 'grantContentRights',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'assetId', 'idempotencyKey'],
          properties: {
            operationId: uuidSchema,
            assetId: uuidSchema,
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.grantContentRights,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.grantContentRights(
        credential(request.headers.authorization),
        request.body as {
          operationId: string;
          assetId: string;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/curriculum/drafts',
    {
      schema: {
        operationId: 'authorCurriculum',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'title',
            'code',
            'revision',
            'units',
            'idempotencyKey',
          ],
          properties: {
            operationId: uuidSchema,
            title: text,
            code: text,
            revision: { type: 'integer', minimum: 1 },
            units: { type: 'array', minItems: 1 },
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.authorCurriculum,
          400: errorSchema,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.authorCurriculum(
        credential(request.headers.authorization),
        request.body as {
          operationId: string;
          title: string;
          code: string;
          revision: number;
          units: Array<{
            title: string;
            lessons: Array<{
              title: string;
              activities: Array<{
                title: string;
                kind: string;
                assetId?: string;
              }>;
            }>;
          }>;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/curriculum/reviews',
    {
      schema: {
        operationId: 'reviewCurriculum',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'courseVersionId',
            'decision',
            'idempotencyKey',
          ],
          properties: {
            operationId: uuidSchema,
            courseVersionId: uuidSchema,
            decision: { type: 'string', enum: ['approved', 'rejected'] },
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.reviewCurriculum,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.reviewCurriculum(
        credential(request.headers.authorization),
        request.body as {
          operationId: string;
          courseVersionId: string;
          decision: string;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/curriculum/publications',
    {
      schema: {
        operationId: 'publishCurriculum',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'courseVersionId', 'idempotencyKey'],
          properties: {
            operationId: uuidSchema,
            courseVersionId: uuidSchema,
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.publishCurriculum,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.publishCurriculum(
        credential(request.headers.authorization),
        request.body as {
          operationId: string;
          courseVersionId: string;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/classes/:classId/curriculum-adoptions',
    {
      schema: {
        operationId: 'adoptCurriculum',
        tags: ['Programs'],
        security: bearer,
        params: classParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['courseVersionId', 'idempotencyKey'],
          properties: { courseVersionId: uuidSchema, idempotencyKey: key },
        },
        response: {
          200: programResponses.adoptCurriculum,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { classId: string };
      return service.adoptCurriculum(
        credential(request.headers.authorization),
        params.classId,
        request.body as { courseVersionId: string; idempotencyKey: string },
      );
    },
  );

  app.post(
    '/api/v1/curriculum/withdrawals',
    {
      schema: {
        operationId: 'withdrawCurriculum',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['courseVersionId', 'reason', 'idempotencyKey'],
          properties: {
            courseVersionId: uuidSchema,
            reason: text,
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.withdrawCurriculum,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.withdrawCurriculum(
        credential(request.headers.authorization),
        request.body as {
          courseVersionId: string;
          reason: string;
          idempotencyKey: string;
        },
      ),
  );

  app.get(
    '/api/v1/classes/:classId/instructional-tracks',
    {
      schema: {
        operationId: 'listInstructionalTracks',
        tags: ['Programs'],
        security: bearer,
        params: classParams,
        response: {
          200: programResponses.listInstructionalTracks,
          401: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) =>
      service.listTracks(
        credential(request.headers.authorization),
        (request.params as { classId: string }).classId,
      ),
  );

  app.post(
    '/api/v1/classes/:classId/instructional-tracks',
    {
      schema: {
        operationId: 'publishInstructionalTrack',
        tags: ['Programs'],
        security: bearer,
        params: classParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'title',
            'learnerChoiceEnabled',
            'switchingEnabled',
            'idempotencyKey',
          ],
          properties: {
            title: text,
            learnerChoiceEnabled: { type: 'boolean' },
            switchingEnabled: { type: 'boolean' },
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.publishInstructionalTrack,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.publishTrack(
        credential(request.headers.authorization),
        (request.params as { classId: string }).classId,
        request.body as {
          title: string;
          learnerChoiceEnabled: boolean;
          switchingEnabled: boolean;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/class-enrollments/:classEnrollmentId/track-selections',
    {
      schema: {
        operationId: 'chooseInstructionalTrack',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classEnrollmentId'],
          properties: { classEnrollmentId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['trackAdoptionId', 'idempotencyKey'],
          properties: { trackAdoptionId: uuidSchema, idempotencyKey: key },
        },
        response: {
          200: programResponses.chooseInstructionalTrack,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { classEnrollmentId: string };
      return service.chooseTrack(
        credential(request.headers.authorization),
        params.classEnrollmentId,
        request.body as { trackAdoptionId: string; idempotencyKey: string },
      );
    },
  );

  app.post(
    '/api/v1/curriculum/supplements',
    {
      schema: {
        operationId: 'publishCurriculumSupplement',
        tags: ['Programs'],
        security: bearer,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['classId', 'courseVersionId', 'title', 'idempotencyKey'],
          properties: {
            classId: uuidSchema,
            courseVersionId: uuidSchema,
            title: text,
            idempotencyKey: key,
          },
        },
        response: {
          200: programResponses.publishCurriculumSupplement,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.publishSupplement(
        credential(request.headers.authorization),
        request.body as {
          classId: string;
          courseVersionId: string;
          title: string;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/class-enrollments/:classEnrollmentId/course-attempts',
    {
      schema: {
        operationId: 'startCourseAttempt',
        tags: ['Programs'],
        security: bearer,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classEnrollmentId'],
          properties: { classEnrollmentId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['idempotencyKey'],
          properties: { idempotencyKey: key },
        },
        response: {
          200: programResponses.startCourseAttempt,
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { classEnrollmentId: string };
      return service.startCourseAttempt(
        credential(request.headers.authorization),
        params.classEnrollmentId,
        request.body as { idempotencyKey: string },
      );
    },
  );

  registerAdmissionReadRoutes(app, database);
  registerCurriculumLibraryRoutes(app, database);
  registerProgramConfigurationRoutes(app, database);
}
