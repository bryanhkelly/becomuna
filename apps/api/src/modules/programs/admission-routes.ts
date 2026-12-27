import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import {
  errorSchema,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import { programResponses } from './contracts.js';
import { createProgramsService } from './service.js';

// Activate from registerProgramsRoutes only with the coordinated migration
// and regenerated canonical OpenAPI/SDK. No alternate endpoint or raw SQL.
export function registerAdmissionReadRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createProgramsService(database);
  const security = [{ bearerAuth: [] }];
  app.get(
    '/api/v1/applications/:applicationId',
    {
      schema: {
        operationId: 'getAdmissionApplication',
        tags: ['Programs'],
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['applicationId'],
          properties: { applicationId: uuidSchema },
        },
        response: {
          200: programResponses.getAdmissionApplication,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { applicationId: string };
      return service.admissionApplication(
        bearerCredential(request.headers.authorization),
        params.applicationId,
      );
    },
  );
  app.get(
    '/api/v1/deployments/:deploymentId/applications/people/:personId',
    {
      schema: {
        operationId: 'listAdmissionApplications',
        tags: ['Programs'],
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['deploymentId', 'personId'],
          properties: { deploymentId: uuidSchema, personId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: programResponses.listAdmissionApplications,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as {
        deploymentId: string;
        personId: string;
      };
      return service.admissionApplications(
        bearerCredential(request.headers.authorization),
        params.deploymentId,
        params.personId,
        request.query as { limit?: number; cursor?: string },
      );
    },
  );
  app.get(
    '/api/v1/operations/:operationId/applications',
    {
      schema: {
        operationId: 'listRegistrarAdmissionQueue',
        tags: ['Programs'],
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId'],
          properties: { operationId: uuidSchema },
        },
        querystring: {
          ...pageQuerySchema,
          properties: {
            ...pageQuerySchema.properties,
            deploymentId: uuidSchema,
          },
        },
        response: {
          200: programResponses.listRegistrarAdmissionQueue,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const credential = bearerCredential(request.headers.authorization);
      if (request.headers['x-becomuna-site'] !== undefined) {
        throw new ApiError(
          403,
          'context_required',
          'Choose the operation workspace to review deployment-level applications.',
        );
      }
      const params = request.params as { operationId: string };
      return service.registrarAdmissionQueue(
        credential,
        params.operationId,
        request.query as {
          deploymentId?: string;
          limit?: number;
          cursor?: string;
        },
      );
    },
  );
  app.get(
    '/api/v1/organizations/:organizationId/class-enrollments',
    {
      schema: {
        operationId: 'listStaffClassEnrollments',
        tags: ['Programs'],
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId'],
          properties: { organizationId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: programResponses.listStaffClassEnrollments,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) =>
      service.staffClassEnrollments(
        bearerCredential(request.headers.authorization),
        (request.params as { organizationId: string }).organizationId,
        request.query as { limit?: number; cursor?: string },
      ),
  );
  app.get(
    '/api/v1/me/applications',
    {
      schema: {
        operationId: 'listMyAdmissionApplications',
        tags: ['Programs'],
        security,
        querystring: pageQuerySchema,
        response: {
          200: programResponses.listMyAdmissionApplications,
          400: errorSchema,
          401: errorSchema,
        },
      },
    },
    async (request) =>
      service.myAdmissionApplications(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );
  app.get(
    '/api/v1/operations/:operationId/applications/:applicationId',
    {
      schema: {
        operationId: 'getRegistrarAdmissionApplication',
        tags: ['Programs'],
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'applicationId'],
          properties: { operationId: uuidSchema, applicationId: uuidSchema },
        },
        response: {
          200: programResponses.getRegistrarAdmissionApplication,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const credential = bearerCredential(request.headers.authorization);
      if (request.headers['x-becomuna-site'] !== undefined) {
        throw new ApiError(
          403,
          'context_required',
          'Choose the operation workspace to review deployment-level applications.',
        );
      }
      const params = request.params as {
        operationId: string;
        applicationId: string;
      };
      return service.registrarAdmissionApplication(
        credential,
        params.operationId,
        params.applicationId,
      );
    },
  );
  app.get(
    '/api/v1/me/program-enrollments',
    {
      schema: {
        operationId: 'listMyProgramEnrollments',
        tags: ['Programs'],
        security,
        querystring: pageQuerySchema,
        response: {
          200: programResponses.listMyProgramEnrollments,
          400: errorSchema,
          401: errorSchema,
        },
      },
    },
    async (request) =>
      service.myProgramEnrollments(
        bearerCredential(request.headers.authorization),
        request.query as { limit?: number; cursor?: string },
      ),
  );
  app.get(
    '/api/v1/enrollments/:enrollmentId/requirements',
    {
      schema: {
        operationId: 'listEnrollmentRequirements',
        tags: ['Programs'],
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['enrollmentId'],
          properties: { enrollmentId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: programResponses.listEnrollmentRequirements,
          400: errorSchema,
          401: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { enrollmentId: string };
      return service.enrollmentRequirements(
        bearerCredential(request.headers.authorization),
        params.enrollmentId,
        request.query as { limit?: number; cursor?: string },
      );
    },
  );
  app.get(
    '/api/v1/enrollments/:enrollmentId/outcome-options',
    {
      schema: {
        operationId: 'listEnrollmentOutcomeOptions',
        tags: ['Programs'],
        security,
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['enrollmentId'],
          properties: { enrollmentId: uuidSchema },
        },
        response: {
          200: programResponses.listEnrollmentOutcomeOptions,
          400: errorSchema,
          401: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params as { enrollmentId: string };
      return service.enrollmentOutcomeOptions(
        bearerCredential(request.headers.authorization),
        params.enrollmentId,
      );
    },
  );
}
