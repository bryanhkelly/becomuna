import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  errorSchema,
  idempotencyKeySchema as key,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import type { LaunchScope, RequirementInput, SiteMediaInput } from './contracts.js';
import { createLaunchService } from './service.js';

const scope = {
  organizationId: uuidSchema,
  operationId: uuidSchema,
  siteId: uuidSchema,
} as const;
const record = (properties: Record<string, object>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const title = { type: 'string', minLength: 1, maxLength: 200 };
const nullableUuid = { ...uuidSchema, nullable: true };
const uuidArray = {
  type: 'array',
  maxItems: 50,
  uniqueItems: true,
  items: uuidSchema,
} as const;
const objectValue = { type: 'object', additionalProperties: true } as const;
const mediaSchema = {
  type: 'array',
  maxItems: 20,
  items: record({
    uploadId: uuidSchema,
    purpose: { type: 'string', pattern: '^[a-z][a-z0-9_-]{0,63}
const launch = record({ id: uuidSchema, state: { type: 'string' } });
const task = record({
  id: uuidSchema,
  state: { type: 'string' },
  title,
});
const base =
  '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/launches';
const security = [{ bearerAuth: [] }];
const previewSecurity = [{ websitePreviewToken: [] }];
const tags = ['Launch'];
const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
};

export function registerLaunchRoutes(app: FastifyInstance, database: Database) {
  const service = createLaunchService(database);
  app.post<{ Params: LaunchScope; Body: { idempotencyKey: string } }>(
    base,
    {
      schema: {
        operationId: 'createSiteLaunch',
        tags,
        security,
        params: record(scope),
        body: record({ idempotencyKey: key }),
        response: { 200: launch, ...errors },
      },
    },
    (request) =>
      service.createLaunch(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body.idempotencyKey,
      ),
  );
  app.post<{
    Params: LaunchScope & { launchId: string };
    Body: { title: string; idempotencyKey: string };
  }>(
    base + '/:launchId/tasks',
    {
      schema: {
        operationId: 'createLaunchTask',
        tags,
        security,
        params: record({ ...scope, launchId: uuidSchema }),
        body: record({ title, idempotencyKey: key }),
        response: { 200: task, ...errors },
      },
    },
    (request) =>
      service.createTask(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.launchId,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope & { launchId: string; taskId: string };
    Body: { prerequisiteId: string; idempotencyKey: string };
  }>(
    base + '/:launchId/tasks/:taskId/dependencies',
    {
      schema: {
        operationId: 'addLaunchTaskDependency',
        tags,
        security,
        params: record({ ...scope, launchId: uuidSchema, taskId: uuidSchema }),
        body: record({ prerequisiteId: uuidSchema, idempotencyKey: key }),
        response: {
          200: record({
            id: uuidSchema,
            taskId: uuidSchema,
            prerequisiteId: uuidSchema,
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.addTaskDependency(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.launchId,
        request.params.taskId,
        request.body,
      ),
  );
  app.post<{ Params: LaunchScope & { launchId: string; taskId: string } }>(
    base + '/:launchId/tasks/:taskId/completion',
    {
      schema: {
        operationId: 'completeLaunchTask',
        tags,
        security,
        params: record({ ...scope, launchId: uuidSchema, taskId: uuidSchema }),
        response: { 200: task, ...errors },
      },
    },
    (request) =>
      service.completeTask(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.launchId,
        request.params.taskId,
      ),
  );
  app.put<{
    Params: LaunchScope & { launchId: string; taskId: string };
    Body: { assigneeId: string | null; expectedAssigneeId: string | null };
  }>(
    base + '/:launchId/tasks/:taskId/assignee',
    {
      schema: {
        operationId: 'assignLaunchTask',
        tags,
        security,
        params: record({ ...scope, launchId: uuidSchema, taskId: uuidSchema }),
        body: record({
          assigneeId: { ...uuidSchema, nullable: true },
          expectedAssigneeId: { ...uuidSchema, nullable: true },
        }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            title,
            assigneeId: { ...uuidSchema, nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.assignTask(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.launchId,
        request.params.taskId,
        request.body,
      ),
  );
  app.post<{
    Params: { organizationId: string };
    Body: RequirementInput;
  }>(
    '/api/v1/organizations/:organizationId/requirements',
    {
      schema: {
        operationId: 'publishSiteRequirement',
        tags,
        security,
        params: record({ organizationId: uuidSchema }),
        body: record({
          code: { type: 'string', pattern: '^[a-z][a-z0-9_-]{1,79}$' },
          title,
          criterion: { type: 'string', minLength: 1, maxLength: 2000 },
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            versionId: uuidSchema,
            state: { type: 'string' },
            revision: { type: 'integer' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.publishRequirement(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope & { versionId: string };
    Body: {
      state: 'pending' | 'satisfied' | 'unsatisfied' | 'waived' | 'expired';
      documentVersionIds: string[];
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/requirements/:versionId/evaluations',
    {
      schema: {
        operationId: 'evaluateSiteRequirement',
        tags,
        security,
        params: record({ ...scope, versionId: uuidSchema }),
        body: record({
          state: {
            type: 'string',
            enum: ['pending', 'satisfied', 'unsatisfied', 'waived', 'expired'],
          },
          documentVersionIds: {
            type: 'array',
            maxItems: 50,
            uniqueItems: true,
            items: uuidSchema,
          },
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            requirementVersionId: uuidSchema,
            subjectId: uuidSchema,
            actorId: uuidSchema,
            state: { type: 'string' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.evaluateRequirement(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.versionId,
        request.body,
      ),
  );
  app.get<{ Params: LaunchScope & { launchId: string } }>(
    base + '/:launchId/readiness',
    {
      schema: {
        operationId: 'getLaunchReadiness',
        tags,
        security,
        params: record({ ...scope, launchId: uuidSchema }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            totalTasks: { type: 'integer', minimum: 0 },
            completedTasks: { type: 'integer', minimum: 0 },
            blockedTasks: { type: 'integer', minimum: 0 },
            nextTaskId: { ...uuidSchema, nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.launchReadiness(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.launchId,
      ),
  );
  app.get<{
    Params: LaunchScope & { versionId: string };
    Querystring: { limit?: number; cursor?: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/requirements/:versionId/evaluations',
    {
      schema: {
        operationId: 'listSiteRequirementEvaluations',
        tags,
        security,
        params: record({ ...scope, versionId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: record({
            items: {
              type: 'array',
              items: record({
                id: uuidSchema,
                requirementVersionId: uuidSchema,
                subjectId: uuidSchema,
                actorId: uuidSchema,
                state: { type: 'string' },
                evaluatedAt: { type: 'string', format: 'date-time' },
              }),
            },
            nextCursor: { type: 'string', nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.listRequirementEvaluations(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.versionId,
        request.query,
      ),
  );
  app.get<{
    Params: LaunchScope & { launchId: string };
    Querystring: { limit?: number; cursor?: string };
  }>(
    base + '/:launchId/tasks',
    {
      schema: {
        operationId: 'listLaunchTasks',
        tags,
        security,
        params: record({ ...scope, launchId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: record({
            items: { type: 'array', items: task },
            nextCursor: { type: 'string', nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.listTasks(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.launchId,
        request.query,
      ),
  );
  app.get<{
    Params: LaunchScope & { launchId: string };
    Querystring: { limit?: number; cursor?: string };
  }>(
    base + '/:launchId/task-history',
    {
      schema: {
        operationId: 'listLaunchTaskHistory',
        tags,
        security,
        params: record({ ...scope, launchId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: record({
            items: {
              type: 'array',
              items: record({
                id: uuidSchema,
                taskId: uuidSchema,
                action: { type: 'string' },
                actorId: uuidSchema,
                occurredAt: { type: 'string', format: 'date-time' },
                details: { type: 'object', additionalProperties: true },
              }),
            },
            nextCursor: { type: 'string', nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.listTaskHistory(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.launchId,
        request.query,
      ),
  );
  app.get<{ Params: LaunchScope & { launchId: string } }>(
    base + '/:launchId/overview',
    {
      schema: {
        operationId: 'getLaunchOverview',
        tags,
        security,
        params: record({ ...scope, launchId: uuidSchema }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            stages: record({
              overview: record({ state: { type: 'string' } }),
              establish: record({
                ready: { type: 'boolean' },
                qualified: { type: 'boolean' },
              }),
              introduce: record({
                ready: { type: 'boolean' },
                published: { type: 'boolean' },
              }),
              prepare: record({ ready: { type: 'boolean' } }),
              open: record({
                ready: { type: 'boolean' },
                enrollmentAvailable: { type: 'boolean' },
              }),
            }),
            blockers: { type: 'array', items: { type: 'string' } },
            nextTaskId: { ...uuidSchema, nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.launchOverview(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.launchId,
      ),
  );
  app.post<{
    Params: LaunchScope;
    Body: {
      name: string;
      tokens: Record<string, unknown>;
      parentVersionId: string | null;
      media?: SiteMediaInput[];
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/brands',
    {
      schema: {
        operationId: 'publishSiteBrand',
        tags,
        security,
        params: record(scope),
        body: {
          ...record({
            name: title,
            tokens: objectValue,
            parentVersionId: nullableUuid,
            idempotencyKey: key,
            media: mediaSchema,
          }),
          required: ['name', 'tokens', 'parentVersionId', 'idempotencyKey'],
        },
        response: {
          200: record({
            id: uuidSchema,
            versionId: uuidSchema,
            revision: { type: 'integer', minimum: 1 },
            state: { type: 'string' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.publishBrand(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.get<{
    Params: LaunchScope & { websiteId: string };
    Querystring: { limit?: number; cursor?: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/publications',
    {
      schema: {
        operationId: 'listWebsitePublicationHistory',
        tags,
        security,
        params: record({ ...scope, websiteId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: record({
            items: {
              type: 'array',
              items: record({
                id: uuidSchema,
                revisionId: uuidSchema,
                revision: { type: 'integer', minimum: 1 },
                content: objectValue,
                templateContract: objectValue,
                brandTokens: objectValue,
                publishedAt: { type: 'string', format: 'date-time' },
                withdrawnAt: {
                  type: 'string',
                  format: 'date-time',
                  nullable: true,
                },
              }),
            },
            nextCursor: { type: 'string', nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.listWebsitePublications(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.query,
      ),
  );
  app.post<{
    Params: LaunchScope & { websiteId: string };
    Body: {
      kind:
        | 'inquiry'
        | 'interest'
        | 'registration'
        | 'application'
        | 'contact'
        | 'other';
      configuration: Record<string, unknown>;
      consentText: string;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/forms',
    {
      schema: {
        operationId: 'publishWebsiteForm',
        tags,
        security,
        params: record({ ...scope, websiteId: uuidSchema }),
        body: record({
          kind: {
            type: 'string',
            enum: [
              'inquiry',
              'interest',
              'registration',
              'application',
              'contact',
              'other',
            ],
          },
          configuration: objectValue,
          consentText: { type: 'string', minLength: 1, maxLength: 5000 },
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            versionId: uuidSchema,
            revision: { type: 'integer', minimum: 1 },
            state: { type: 'string' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.publishWebsiteForm(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.body,
      ),
  );
  app.post<{
    Params: { formId: string; versionId: string };
    Body: {
      prospectId: string;
      consentId: string;
      response: Record<string, unknown>;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/public/website-forms/:formId/versions/:versionId/submissions',
    {
      schema: {
        operationId: 'captureWebsiteInterest',
        tags,
        security: [],
        params: record({ formId: uuidSchema, versionId: uuidSchema }),
        body: record({
          prospectId: uuidSchema,
          consentId: uuidSchema,
          response: objectValue,
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            submittedAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.captureWebsiteInterest(
        request.params.formId,
        request.params.versionId,
        request.body,
      ),
  );
  app.get(
    '/api/v1/website-templates',
    {
      schema: {
        operationId: 'listWebsiteTemplates',
        tags,
        security,
        response: {
          200: {
            type: 'array',
            items: record({
              id: uuidSchema,
              code: { type: 'string' },
              name: { type: 'string' },
              versionId: uuidSchema,
              contract: objectValue,
            }),
          },
          ...errors,
        },
      },
    },
    (request) =>
      service.listWebsiteTemplates(
        bearerCredential(request.headers.authorization),
      ),
  );
  app.post<{
    Params: LaunchScope;
    Body: { name: string; idempotencyKey: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites',
    {
      schema: {
        operationId: 'createLaunchWebsite',
        tags,
        security,
        params: record(scope),
        body: record({ name: title, idempotencyKey: key }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            siteId: uuidSchema,
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.createWebsite(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope & { websiteId: string };
    Body: {
      templateVersionId: string;
      brandVersionId: string;
      content: Record<string, unknown>;
      media?: SiteMediaInput[];
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/revisions',
    {
      schema: {
        operationId: 'createWebsiteRevision',
        tags,
        security,
        params: record({ ...scope, websiteId: uuidSchema }),
        body: {
          ...record({
            templateVersionId: uuidSchema,
            brandVersionId: uuidSchema,
            content: objectValue,
            idempotencyKey: key,
            media: mediaSchema,
          }),
          required: [
            'templateVersionId',
            'brandVersionId',
            'content',
            'idempotencyKey',
          ],
        },
        response: {
          200: record({
            id: uuidSchema,
            revision: { type: 'integer', minimum: 1 },
            state: { type: 'string' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.createWebsiteRevision(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope & { websiteId: string; revisionId: string };
    Body: { expiresAt: string; idempotencyKey: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/revisions/:revisionId/preview-grants',
    {
      schema: {
        operationId: 'createWebsitePreview',
        tags,
        security,
        params: record({
          ...scope,
          websiteId: uuidSchema,
          revisionId: uuidSchema,
        }),
        body: record({
          expiresAt: { type: 'string', format: 'date-time' },
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            token: { type: 'string', minLength: 32 },
            expiresAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.grantWebsitePreview(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.params.revisionId,
        request.body,
      ),
  );
  app.delete<{
    Params: LaunchScope & { websiteId: string; grantId: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/preview-grants/:grantId',
    {
      schema: {
        operationId: 'revokeWebsitePreview',
        tags,
        security,
        params: record({
          ...scope,
          websiteId: uuidSchema,
          grantId: uuidSchema,
        }),
        response: {
          200: record({
            id: uuidSchema,
            revokedAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.revokeWebsitePreview(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.params.grantId,
      ),
  );
  app.post<{
    Params: LaunchScope & { websiteId: string; revisionId: string };
    Body: { evidenceId: string | null; idempotencyKey: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/revisions/:revisionId/approval',
    {
      schema: {
        operationId: 'approveWebsiteRevision',
        tags,
        security,
        params: record({
          ...scope,
          websiteId: uuidSchema,
          revisionId: uuidSchema,
        }),
        body: record({ evidenceId: nullableUuid, idempotencyKey: key }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            reviewId: uuidSchema,
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.approveWebsiteRevision(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.params.revisionId,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope & { websiteId: string; revisionId: string };
    Body: { idempotencyKey: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/revisions/:revisionId/publication',
    {
      schema: {
        operationId: 'publishWebsiteRevision',
        tags,
        security,
        params: record({
          ...scope,
          websiteId: uuidSchema,
          revisionId: uuidSchema,
        }),
        body: record({ idempotencyKey: key }),
        response: {
          200: record({
            id: uuidSchema,
            websiteRevisionId: uuidSchema,
            publishedAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.publishWebsite(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.params.revisionId,
        request.body,
      ),
  );
  app.delete<{ Params: LaunchScope & { websiteId: string } }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/publication',
    {
      schema: {
        operationId: 'withdrawPublishedWebsite',
        tags,
        security,
        params: record({ ...scope, websiteId: uuidSchema }),
        response: {
          200: record({
            id: uuidSchema,
            withdrawnAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.withdrawWebsite(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
      ),
  );
  app.post<{
    Params: LaunchScope & { websiteId: string };
    Body: { hostname: string; idempotencyKey: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/domains',
    {
      schema: {
        operationId: 'requestWebsiteDomain',
        tags,
        security,
        params: record({ ...scope, websiteId: uuidSchema }),
        body: record({
          hostname: { type: 'string', minLength: 4, maxLength: 253 },
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            hostname: { type: 'string' },
            state: { type: 'string' },
            verifiedAt: { type: 'string', format: 'date-time', nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.requestWebsiteDomain(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope & { websiteId: string };
    Body: {
      code: string;
      destination: string;
      expiresAt: string | null;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/go-links',
    {
      schema: {
        operationId: 'createWebsiteGoLink',
        tags,
        security,
        params: record({ ...scope, websiteId: uuidSchema }),
        body: record({
          code: { type: 'string', pattern: '^[A-Za-z0-9_-]{6,80}$' },
          destination: { type: 'string', pattern: '^/' },
          expiresAt: { type: 'string', format: 'date-time', nullable: true },
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            code: { type: 'string' },
            destination: { type: 'string' },
            expiresAt: {
              type: 'string',
              format: 'date-time',
              nullable: true,
            },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.createGoLink(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.body,
      ),
  );
  app.delete<{
    Params: LaunchScope & { websiteId: string; linkId: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/go-links/:linkId',
    {
      schema: {
        operationId: 'revokeWebsiteGoLink',
        tags,
        security,
        params: record({ ...scope, websiteId: uuidSchema, linkId: uuidSchema }),
        response: {
          200: record({ id: uuidSchema, state: { type: 'string' } }),
          ...errors,
        },
      },
    },
    (request) =>
      service.revokeGoLink(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.params.linkId,
      ),
  );
  app.get(
    '/api/v1/public/website-preview',
    {
      schema: {
        operationId: 'resolveWebsitePreview',
        tags,
        security: previewSecurity,
        response: {
          200: record({
            grantId: uuidSchema,
            websiteId: uuidSchema,
            revisionId: uuidSchema,
            revision: { type: 'integer', minimum: 1 },
            content: objectValue,
            templateContract: objectValue,
            brandTokens: objectValue,
            expiresAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    (request) => {
      const value = request.headers['x-becomuna-preview-token'];
      if (typeof value !== 'string' || value.length < 32) {
        throw new ApiError(
          401,
          'unauthenticated',
          'A website preview token is required.',
        );
      }
      return service.resolveWebsitePreview(value);
    },
  );
  app.get<{ Params: { hostname: string } }>(
    '/api/v1/public/websites/:hostname',
    {
      schema: {
        operationId: 'resolvePublicWebsite',
        tags,
        security: [],
        params: record({
          hostname: { type: 'string', minLength: 4, maxLength: 253 },
        }),
        response: {
          200: record({
            websiteId: uuidSchema,
            publicationId: uuidSchema,
            revisionId: uuidSchema,
            revision: { type: 'integer', minimum: 1 },
            content: objectValue,
            templateContract: objectValue,
            brandTokens: objectValue,
            publishedAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    (request) => service.resolvePublicWebsite(request.params.hostname),
  );
  app.get<{ Params: { code: string } }>(
    '/api/v1/go/:code',
    {
      schema: {
        operationId: 'resolveWebsiteGoLink',
        tags,
        security: [],
        params: record({
          code: { type: 'string', pattern: '^[A-Za-z0-9_-]{6,80}$' },
        }),
        response: {
          200: record({
            id: uuidSchema,
            websiteId: uuidSchema,
            destination: { type: 'string', pattern: '^/' },
          }),
          ...errors,
        },
      },
    },
    (request) => service.resolveGoLink(request.params.code),
  );
  app.post<{
    Params: LaunchScope;
    Body: {
      code: string;
      title: string;
      purpose: 'base' | 'program_fit';
      surveyVersionId: string | null;
      requirementVersionIds: string[];
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/qualifications',
    {
      schema: {
        operationId: 'publishSiteQualification',
        tags,
        security,
        params: record(scope),
        body: record({
          code: { type: 'string', pattern: '^[a-z][a-z0-9_-]{1,79}$' },
          title,
          purpose: { type: 'string', enum: ['base', 'program_fit'] },
          surveyVersionId: nullableUuid,
          requirementVersionIds: uuidArray,
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            versionId: uuidSchema,
            revision: { type: 'integer', minimum: 1 },
            state: { type: 'string' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.publishQualification(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope;
    Body: {
      versionId: string;
      responseId: string | null;
      deploymentId: string | null;
      previousApplicationId: string | null;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/qualification-applications',
    {
      schema: {
        operationId: 'createSiteQualificationApplication',
        tags,
        security,
        params: record(scope),
        body: record({
          versionId: uuidSchema,
          responseId: nullableUuid,
          deploymentId: nullableUuid,
          previousApplicationId: nullableUuid,
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            versionId: uuidSchema,
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.createQualificationApplication(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.post<{ Params: LaunchScope & { applicationId: string } }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/qualification-applications/:applicationId/submission',
    {
      schema: {
        operationId: 'submitSiteQualificationApplication',
        tags,
        security,
        params: record({ ...scope, applicationId: uuidSchema }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            submittedAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.submitQualificationApplication(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.applicationId,
      ),
  );
  app.post<{
    Params: LaunchScope & { applicationId: string };
    Body: {
      requirementId: string;
      dueAt: string | null;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/qualification-applications/:applicationId/evidence-requests',
    {
      schema: {
        operationId: 'requestSiteQualificationEvidence',
        tags,
        security,
        params: record({ ...scope, applicationId: uuidSchema }),
        body: record({
          requirementId: uuidSchema,
          dueAt: { type: 'string', format: 'date-time', nullable: true },
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            requirementId: uuidSchema,
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.requestQualificationEvidence(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.applicationId,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope & { requestId: string };
    Body: {
      evaluationId: string | null;
      documentVersionId: string | null;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/qualification-evidence-requests/:requestId/evidence',
    {
      schema: {
        operationId: 'submitSiteQualificationEvidence',
        tags,
        security,
        params: record({ ...scope, requestId: uuidSchema }),
        body: record({
          evaluationId: nullableUuid,
          documentVersionId: nullableUuid,
          idempotencyKey: key,
        }),
        response: {
          200: record({ id: uuidSchema, state: { type: 'string' } }),
          ...errors,
        },
      },
    },
    (request) =>
      service.submitQualificationEvidence(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.requestId,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope & { applicationId: string };
    Body: {
      decision: 'approved' | 'conditional' | 'denied' | 'revoked';
      conditions: Record<string, unknown>;
      conditionRequirementIds: string[];
      validTo: string | null;
      evidenceIds: string[];
      supersedesId: string | null;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/qualification-applications/:applicationId/decision',
    {
      schema: {
        operationId: 'decideSiteQualification',
        tags,
        security,
        params: record({ ...scope, applicationId: uuidSchema }),
        body: record({
          decision: {
            type: 'string',
            enum: ['approved', 'conditional', 'denied', 'revoked'],
          },
          conditions: objectValue,
          conditionRequirementIds: uuidArray,
          validTo: {
            type: 'string',
            format: 'date-time',
            nullable: true,
          },
          evidenceIds: uuidArray,
          supersedesId: nullableUuid,
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            decision: { type: 'string' },
            isCurrent: { type: 'boolean' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.decideQualification(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.applicationId,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope;
    Body: {
      jurisdictionId: string | null;
      kind: 'institutional' | 'regulatory' | 'facility' | 'program' | 'other';
      deploymentId: string | null;
      qualificationDecisionId: string;
      validTo: string | null;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/operating-authorizations',
    {
      schema: {
        operationId: 'grantSiteOperatingAuthorization',
        tags,
        security,
        params: record(scope),
        body: record({
          jurisdictionId: nullableUuid,
          kind: {
            type: 'string',
            enum: [
              'institutional',
              'regulatory',
              'facility',
              'program',
              'other',
            ],
          },
          deploymentId: nullableUuid,
          qualificationDecisionId: uuidSchema,
          validTo: {
            type: 'string',
            format: 'date-time',
            nullable: true,
          },
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            qualificationDecisionId: uuidSchema,
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.grantOperatingAuthorization(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope;
    Body: {
      brandVersionId: string;
      title: string;
      content: Record<string, unknown>;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/launch-packages',
    {
      schema: {
        operationId: 'publishLaunchCommunicationPackage',
        tags,
        security,
        params: record(scope),
        body: record({
          brandVersionId: uuidSchema,
          title,
          content: objectValue,
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            releaseId: uuidSchema,
            revision: { type: 'integer', minimum: 1 },
            state: { type: 'string' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.publishLaunchPackage(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope;
    Body: {
      eventId: string;
      deploymentId: string | null;
      title: string;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/interest-events',
    {
      schema: {
        operationId: 'createLaunchInterestEvent',
        tags,
        security,
        params: record(scope),
        body: record({
          eventId: uuidSchema,
          deploymentId: nullableUuid,
          title,
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            eventId: uuidSchema,
            title: { type: 'string' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.createInterestEvent(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
}
 },
  }),
};
const launch = record({ id: uuidSchema, state: { type: 'string' } });
const task = record({
  id: uuidSchema,
  state: { type: 'string' },
  title,
});
const base =
  '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/launches';
const security = [{ bearerAuth: [] }];
const previewSecurity = [{ websitePreviewToken: [] }];
const tags = ['Launch'];
const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
};

export function registerLaunchRoutes(app: FastifyInstance, database: Database) {
  const service = createLaunchService(database);
  app.post<{ Params: LaunchScope; Body: { idempotencyKey: string } }>(
    base,
    {
      schema: {
        operationId: 'createSiteLaunch',
        tags,
        security,
        params: record(scope),
        body: record({ idempotencyKey: key }),
        response: { 200: launch, ...errors },
      },
    },
    (request) =>
      service.createLaunch(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body.idempotencyKey,
      ),
  );
  app.post<{
    Params: LaunchScope & { launchId: string };
    Body: { title: string; idempotencyKey: string };
  }>(
    base + '/:launchId/tasks',
    {
      schema: {
        operationId: 'createLaunchTask',
        tags,
        security,
        params: record({ ...scope, launchId: uuidSchema }),
        body: record({ title, idempotencyKey: key }),
        response: { 200: task, ...errors },
      },
    },
    (request) =>
      service.createTask(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.launchId,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope & { launchId: string; taskId: string };
    Body: { prerequisiteId: string; idempotencyKey: string };
  }>(
    base + '/:launchId/tasks/:taskId/dependencies',
    {
      schema: {
        operationId: 'addLaunchTaskDependency',
        tags,
        security,
        params: record({ ...scope, launchId: uuidSchema, taskId: uuidSchema }),
        body: record({ prerequisiteId: uuidSchema, idempotencyKey: key }),
        response: {
          200: record({
            id: uuidSchema,
            taskId: uuidSchema,
            prerequisiteId: uuidSchema,
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.addTaskDependency(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.launchId,
        request.params.taskId,
        request.body,
      ),
  );
  app.post<{ Params: LaunchScope & { launchId: string; taskId: string } }>(
    base + '/:launchId/tasks/:taskId/completion',
    {
      schema: {
        operationId: 'completeLaunchTask',
        tags,
        security,
        params: record({ ...scope, launchId: uuidSchema, taskId: uuidSchema }),
        response: { 200: task, ...errors },
      },
    },
    (request) =>
      service.completeTask(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.launchId,
        request.params.taskId,
      ),
  );
  app.put<{
    Params: LaunchScope & { launchId: string; taskId: string };
    Body: { assigneeId: string | null; expectedAssigneeId: string | null };
  }>(
    base + '/:launchId/tasks/:taskId/assignee',
    {
      schema: {
        operationId: 'assignLaunchTask',
        tags,
        security,
        params: record({ ...scope, launchId: uuidSchema, taskId: uuidSchema }),
        body: record({
          assigneeId: { ...uuidSchema, nullable: true },
          expectedAssigneeId: { ...uuidSchema, nullable: true },
        }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            title,
            assigneeId: { ...uuidSchema, nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.assignTask(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.launchId,
        request.params.taskId,
        request.body,
      ),
  );
  app.post<{
    Params: { organizationId: string };
    Body: RequirementInput;
  }>(
    '/api/v1/organizations/:organizationId/requirements',
    {
      schema: {
        operationId: 'publishSiteRequirement',
        tags,
        security,
        params: record({ organizationId: uuidSchema }),
        body: record({
          code: { type: 'string', pattern: '^[a-z][a-z0-9_-]{1,79}$' },
          title,
          criterion: { type: 'string', minLength: 1, maxLength: 2000 },
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            versionId: uuidSchema,
            state: { type: 'string' },
            revision: { type: 'integer' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.publishRequirement(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope & { versionId: string };
    Body: {
      state: 'pending' | 'satisfied' | 'unsatisfied' | 'waived' | 'expired';
      documentVersionIds: string[];
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/requirements/:versionId/evaluations',
    {
      schema: {
        operationId: 'evaluateSiteRequirement',
        tags,
        security,
        params: record({ ...scope, versionId: uuidSchema }),
        body: record({
          state: {
            type: 'string',
            enum: ['pending', 'satisfied', 'unsatisfied', 'waived', 'expired'],
          },
          documentVersionIds: {
            type: 'array',
            maxItems: 50,
            uniqueItems: true,
            items: uuidSchema,
          },
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            requirementVersionId: uuidSchema,
            subjectId: uuidSchema,
            actorId: uuidSchema,
            state: { type: 'string' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.evaluateRequirement(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.versionId,
        request.body,
      ),
  );
  app.get<{ Params: LaunchScope & { launchId: string } }>(
    base + '/:launchId/readiness',
    {
      schema: {
        operationId: 'getLaunchReadiness',
        tags,
        security,
        params: record({ ...scope, launchId: uuidSchema }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            totalTasks: { type: 'integer', minimum: 0 },
            completedTasks: { type: 'integer', minimum: 0 },
            blockedTasks: { type: 'integer', minimum: 0 },
            nextTaskId: { ...uuidSchema, nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.launchReadiness(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.launchId,
      ),
  );
  app.get<{
    Params: LaunchScope & { versionId: string };
    Querystring: { limit?: number; cursor?: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/requirements/:versionId/evaluations',
    {
      schema: {
        operationId: 'listSiteRequirementEvaluations',
        tags,
        security,
        params: record({ ...scope, versionId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: record({
            items: {
              type: 'array',
              items: record({
                id: uuidSchema,
                requirementVersionId: uuidSchema,
                subjectId: uuidSchema,
                actorId: uuidSchema,
                state: { type: 'string' },
                evaluatedAt: { type: 'string', format: 'date-time' },
              }),
            },
            nextCursor: { type: 'string', nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.listRequirementEvaluations(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.versionId,
        request.query,
      ),
  );
  app.get<{
    Params: LaunchScope & { launchId: string };
    Querystring: { limit?: number; cursor?: string };
  }>(
    base + '/:launchId/tasks',
    {
      schema: {
        operationId: 'listLaunchTasks',
        tags,
        security,
        params: record({ ...scope, launchId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: record({
            items: { type: 'array', items: task },
            nextCursor: { type: 'string', nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.listTasks(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.launchId,
        request.query,
      ),
  );
  app.get<{
    Params: LaunchScope & { launchId: string };
    Querystring: { limit?: number; cursor?: string };
  }>(
    base + '/:launchId/task-history',
    {
      schema: {
        operationId: 'listLaunchTaskHistory',
        tags,
        security,
        params: record({ ...scope, launchId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: record({
            items: {
              type: 'array',
              items: record({
                id: uuidSchema,
                taskId: uuidSchema,
                action: { type: 'string' },
                actorId: uuidSchema,
                occurredAt: { type: 'string', format: 'date-time' },
                details: { type: 'object', additionalProperties: true },
              }),
            },
            nextCursor: { type: 'string', nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.listTaskHistory(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.launchId,
        request.query,
      ),
  );
  app.get<{ Params: LaunchScope & { launchId: string } }>(
    base + '/:launchId/overview',
    {
      schema: {
        operationId: 'getLaunchOverview',
        tags,
        security,
        params: record({ ...scope, launchId: uuidSchema }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            stages: record({
              overview: record({ state: { type: 'string' } }),
              establish: record({
                ready: { type: 'boolean' },
                qualified: { type: 'boolean' },
              }),
              introduce: record({
                ready: { type: 'boolean' },
                published: { type: 'boolean' },
              }),
              prepare: record({ ready: { type: 'boolean' } }),
              open: record({
                ready: { type: 'boolean' },
                enrollmentAvailable: { type: 'boolean' },
              }),
            }),
            blockers: { type: 'array', items: { type: 'string' } },
            nextTaskId: { ...uuidSchema, nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.launchOverview(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.launchId,
      ),
  );
  app.post<{
    Params: LaunchScope;
    Body: {
      name: string;
      tokens: Record<string, unknown>;
      parentVersionId: string | null;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/brands',
    {
      schema: {
        operationId: 'publishSiteBrand',
        tags,
        security,
        params: record(scope),
        body: record({
          name: title,
          tokens: objectValue,
          parentVersionId: nullableUuid,
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            versionId: uuidSchema,
            revision: { type: 'integer', minimum: 1 },
            state: { type: 'string' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.publishBrand(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.get<{
    Params: LaunchScope & { websiteId: string };
    Querystring: { limit?: number; cursor?: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/publications',
    {
      schema: {
        operationId: 'listWebsitePublicationHistory',
        tags,
        security,
        params: record({ ...scope, websiteId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: record({
            items: {
              type: 'array',
              items: record({
                id: uuidSchema,
                revisionId: uuidSchema,
                revision: { type: 'integer', minimum: 1 },
                content: objectValue,
                templateContract: objectValue,
                brandTokens: objectValue,
                publishedAt: { type: 'string', format: 'date-time' },
                withdrawnAt: {
                  type: 'string',
                  format: 'date-time',
                  nullable: true,
                },
              }),
            },
            nextCursor: { type: 'string', nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.listWebsitePublications(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.query,
      ),
  );
  app.post<{
    Params: LaunchScope & { websiteId: string };
    Body: {
      kind:
        | 'inquiry'
        | 'interest'
        | 'registration'
        | 'application'
        | 'contact'
        | 'other';
      configuration: Record<string, unknown>;
      consentText: string;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/forms',
    {
      schema: {
        operationId: 'publishWebsiteForm',
        tags,
        security,
        params: record({ ...scope, websiteId: uuidSchema }),
        body: record({
          kind: {
            type: 'string',
            enum: [
              'inquiry',
              'interest',
              'registration',
              'application',
              'contact',
              'other',
            ],
          },
          configuration: objectValue,
          consentText: { type: 'string', minLength: 1, maxLength: 5000 },
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            versionId: uuidSchema,
            revision: { type: 'integer', minimum: 1 },
            state: { type: 'string' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.publishWebsiteForm(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.body,
      ),
  );
  app.post<{
    Params: { formId: string; versionId: string };
    Body: {
      prospectId: string;
      consentId: string;
      response: Record<string, unknown>;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/public/website-forms/:formId/versions/:versionId/submissions',
    {
      schema: {
        operationId: 'captureWebsiteInterest',
        tags,
        security: [],
        params: record({ formId: uuidSchema, versionId: uuidSchema }),
        body: record({
          prospectId: uuidSchema,
          consentId: uuidSchema,
          response: objectValue,
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            submittedAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.captureWebsiteInterest(
        request.params.formId,
        request.params.versionId,
        request.body,
      ),
  );
  app.get(
    '/api/v1/website-templates',
    {
      schema: {
        operationId: 'listWebsiteTemplates',
        tags,
        security,
        response: {
          200: {
            type: 'array',
            items: record({
              id: uuidSchema,
              code: { type: 'string' },
              name: { type: 'string' },
              versionId: uuidSchema,
              contract: objectValue,
            }),
          },
          ...errors,
        },
      },
    },
    (request) =>
      service.listWebsiteTemplates(
        bearerCredential(request.headers.authorization),
      ),
  );
  app.post<{
    Params: LaunchScope;
    Body: { name: string; idempotencyKey: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites',
    {
      schema: {
        operationId: 'createLaunchWebsite',
        tags,
        security,
        params: record(scope),
        body: record({ name: title, idempotencyKey: key }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            siteId: uuidSchema,
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.createWebsite(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope & { websiteId: string };
    Body: {
      templateVersionId: string;
      brandVersionId: string;
      content: Record<string, unknown>;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/revisions',
    {
      schema: {
        operationId: 'createWebsiteRevision',
        tags,
        security,
        params: record({ ...scope, websiteId: uuidSchema }),
        body: record({
          templateVersionId: uuidSchema,
          brandVersionId: uuidSchema,
          content: objectValue,
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            revision: { type: 'integer', minimum: 1 },
            state: { type: 'string' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.createWebsiteRevision(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope & { websiteId: string; revisionId: string };
    Body: { expiresAt: string; idempotencyKey: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/revisions/:revisionId/preview-grants',
    {
      schema: {
        operationId: 'createWebsitePreview',
        tags,
        security,
        params: record({
          ...scope,
          websiteId: uuidSchema,
          revisionId: uuidSchema,
        }),
        body: record({
          expiresAt: { type: 'string', format: 'date-time' },
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            token: { type: 'string', minLength: 32 },
            expiresAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.grantWebsitePreview(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.params.revisionId,
        request.body,
      ),
  );
  app.delete<{
    Params: LaunchScope & { websiteId: string; grantId: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/preview-grants/:grantId',
    {
      schema: {
        operationId: 'revokeWebsitePreview',
        tags,
        security,
        params: record({
          ...scope,
          websiteId: uuidSchema,
          grantId: uuidSchema,
        }),
        response: {
          200: record({
            id: uuidSchema,
            revokedAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.revokeWebsitePreview(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.params.grantId,
      ),
  );
  app.post<{
    Params: LaunchScope & { websiteId: string; revisionId: string };
    Body: { evidenceId: string | null; idempotencyKey: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/revisions/:revisionId/approval',
    {
      schema: {
        operationId: 'approveWebsiteRevision',
        tags,
        security,
        params: record({
          ...scope,
          websiteId: uuidSchema,
          revisionId: uuidSchema,
        }),
        body: record({ evidenceId: nullableUuid, idempotencyKey: key }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            reviewId: uuidSchema,
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.approveWebsiteRevision(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.params.revisionId,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope & { websiteId: string; revisionId: string };
    Body: { idempotencyKey: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/revisions/:revisionId/publication',
    {
      schema: {
        operationId: 'publishWebsiteRevision',
        tags,
        security,
        params: record({
          ...scope,
          websiteId: uuidSchema,
          revisionId: uuidSchema,
        }),
        body: record({ idempotencyKey: key }),
        response: {
          200: record({
            id: uuidSchema,
            websiteRevisionId: uuidSchema,
            publishedAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.publishWebsite(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.params.revisionId,
        request.body,
      ),
  );
  app.delete<{ Params: LaunchScope & { websiteId: string } }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/publication',
    {
      schema: {
        operationId: 'withdrawPublishedWebsite',
        tags,
        security,
        params: record({ ...scope, websiteId: uuidSchema }),
        response: {
          200: record({
            id: uuidSchema,
            withdrawnAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.withdrawWebsite(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
      ),
  );
  app.post<{
    Params: LaunchScope & { websiteId: string };
    Body: { hostname: string; idempotencyKey: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/domains',
    {
      schema: {
        operationId: 'requestWebsiteDomain',
        tags,
        security,
        params: record({ ...scope, websiteId: uuidSchema }),
        body: record({
          hostname: { type: 'string', minLength: 4, maxLength: 253 },
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            hostname: { type: 'string' },
            state: { type: 'string' },
            verifiedAt: { type: 'string', format: 'date-time', nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.requestWebsiteDomain(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope & { websiteId: string };
    Body: {
      code: string;
      destination: string;
      expiresAt: string | null;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/go-links',
    {
      schema: {
        operationId: 'createWebsiteGoLink',
        tags,
        security,
        params: record({ ...scope, websiteId: uuidSchema }),
        body: record({
          code: { type: 'string', pattern: '^[A-Za-z0-9_-]{6,80}$' },
          destination: { type: 'string', pattern: '^/' },
          expiresAt: { type: 'string', format: 'date-time', nullable: true },
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            code: { type: 'string' },
            destination: { type: 'string' },
            expiresAt: {
              type: 'string',
              format: 'date-time',
              nullable: true,
            },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.createGoLink(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.body,
      ),
  );
  app.delete<{
    Params: LaunchScope & { websiteId: string; linkId: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/go-links/:linkId',
    {
      schema: {
        operationId: 'revokeWebsiteGoLink',
        tags,
        security,
        params: record({ ...scope, websiteId: uuidSchema, linkId: uuidSchema }),
        response: {
          200: record({ id: uuidSchema, state: { type: 'string' } }),
          ...errors,
        },
      },
    },
    (request) =>
      service.revokeGoLink(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.params.linkId,
      ),
  );
  app.get(
    '/api/v1/public/website-preview',
    {
      schema: {
        operationId: 'resolveWebsitePreview',
        tags,
        security: previewSecurity,
        response: {
          200: record({
            grantId: uuidSchema,
            websiteId: uuidSchema,
            revisionId: uuidSchema,
            revision: { type: 'integer', minimum: 1 },
            content: objectValue,
            templateContract: objectValue,
            brandTokens: objectValue,
            expiresAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    (request) => {
      const value = request.headers['x-becomuna-preview-token'];
      if (typeof value !== 'string' || value.length < 32) {
        throw new ApiError(
          401,
          'unauthenticated',
          'A website preview token is required.',
        );
      }
      return service.resolveWebsitePreview(value);
    },
  );
  app.get<{ Params: { hostname: string } }>(
    '/api/v1/public/websites/:hostname',
    {
      schema: {
        operationId: 'resolvePublicWebsite',
        tags,
        security: [],
        params: record({
          hostname: { type: 'string', minLength: 4, maxLength: 253 },
        }),
        response: {
          200: record({
            websiteId: uuidSchema,
            publicationId: uuidSchema,
            revisionId: uuidSchema,
            revision: { type: 'integer', minimum: 1 },
            content: objectValue,
            templateContract: objectValue,
            brandTokens: objectValue,
            publishedAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    (request) => service.resolvePublicWebsite(request.params.hostname),
  );
  app.get<{ Params: { code: string } }>(
    '/api/v1/go/:code',
    {
      schema: {
        operationId: 'resolveWebsiteGoLink',
        tags,
        security: [],
        params: record({
          code: { type: 'string', pattern: '^[A-Za-z0-9_-]{6,80}$' },
        }),
        response: {
          200: record({
            id: uuidSchema,
            websiteId: uuidSchema,
            destination: { type: 'string', pattern: '^/' },
          }),
          ...errors,
        },
      },
    },
    (request) => service.resolveGoLink(request.params.code),
  );
  app.post<{
    Params: LaunchScope;
    Body: {
      code: string;
      title: string;
      purpose: 'base' | 'program_fit';
      surveyVersionId: string | null;
      requirementVersionIds: string[];
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/qualifications',
    {
      schema: {
        operationId: 'publishSiteQualification',
        tags,
        security,
        params: record(scope),
        body: record({
          code: { type: 'string', pattern: '^[a-z][a-z0-9_-]{1,79}$' },
          title,
          purpose: { type: 'string', enum: ['base', 'program_fit'] },
          surveyVersionId: nullableUuid,
          requirementVersionIds: uuidArray,
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            versionId: uuidSchema,
            revision: { type: 'integer', minimum: 1 },
            state: { type: 'string' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.publishQualification(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope;
    Body: {
      versionId: string;
      responseId: string | null;
      deploymentId: string | null;
      previousApplicationId: string | null;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/qualification-applications',
    {
      schema: {
        operationId: 'createSiteQualificationApplication',
        tags,
        security,
        params: record(scope),
        body: record({
          versionId: uuidSchema,
          responseId: nullableUuid,
          deploymentId: nullableUuid,
          previousApplicationId: nullableUuid,
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            versionId: uuidSchema,
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.createQualificationApplication(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.post<{ Params: LaunchScope & { applicationId: string } }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/qualification-applications/:applicationId/submission',
    {
      schema: {
        operationId: 'submitSiteQualificationApplication',
        tags,
        security,
        params: record({ ...scope, applicationId: uuidSchema }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            submittedAt: { type: 'string', format: 'date-time' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.submitQualificationApplication(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.applicationId,
      ),
  );
  app.post<{
    Params: LaunchScope & { applicationId: string };
    Body: {
      requirementId: string;
      dueAt: string | null;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/qualification-applications/:applicationId/evidence-requests',
    {
      schema: {
        operationId: 'requestSiteQualificationEvidence',
        tags,
        security,
        params: record({ ...scope, applicationId: uuidSchema }),
        body: record({
          requirementId: uuidSchema,
          dueAt: { type: 'string', format: 'date-time', nullable: true },
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            requirementId: uuidSchema,
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.requestQualificationEvidence(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.applicationId,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope & { requestId: string };
    Body: {
      evaluationId: string | null;
      documentVersionId: string | null;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/qualification-evidence-requests/:requestId/evidence',
    {
      schema: {
        operationId: 'submitSiteQualificationEvidence',
        tags,
        security,
        params: record({ ...scope, requestId: uuidSchema }),
        body: record({
          evaluationId: nullableUuid,
          documentVersionId: nullableUuid,
          idempotencyKey: key,
        }),
        response: {
          200: record({ id: uuidSchema, state: { type: 'string' } }),
          ...errors,
        },
      },
    },
    (request) =>
      service.submitQualificationEvidence(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.requestId,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope & { applicationId: string };
    Body: {
      decision: 'approved' | 'conditional' | 'denied' | 'revoked';
      conditions: Record<string, unknown>;
      conditionRequirementIds: string[];
      validTo: string | null;
      evidenceIds: string[];
      supersedesId: string | null;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/qualification-applications/:applicationId/decision',
    {
      schema: {
        operationId: 'decideSiteQualification',
        tags,
        security,
        params: record({ ...scope, applicationId: uuidSchema }),
        body: record({
          decision: {
            type: 'string',
            enum: ['approved', 'conditional', 'denied', 'revoked'],
          },
          conditions: objectValue,
          conditionRequirementIds: uuidArray,
          validTo: {
            type: 'string',
            format: 'date-time',
            nullable: true,
          },
          evidenceIds: uuidArray,
          supersedesId: nullableUuid,
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            decision: { type: 'string' },
            isCurrent: { type: 'boolean' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.decideQualification(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.applicationId,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope;
    Body: {
      jurisdictionId: string | null;
      kind: 'institutional' | 'regulatory' | 'facility' | 'program' | 'other';
      deploymentId: string | null;
      qualificationDecisionId: string;
      validTo: string | null;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/operating-authorizations',
    {
      schema: {
        operationId: 'grantSiteOperatingAuthorization',
        tags,
        security,
        params: record(scope),
        body: record({
          jurisdictionId: nullableUuid,
          kind: {
            type: 'string',
            enum: [
              'institutional',
              'regulatory',
              'facility',
              'program',
              'other',
            ],
          },
          deploymentId: nullableUuid,
          qualificationDecisionId: uuidSchema,
          validTo: {
            type: 'string',
            format: 'date-time',
            nullable: true,
          },
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            state: { type: 'string' },
            qualificationDecisionId: uuidSchema,
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.grantOperatingAuthorization(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope;
    Body: {
      brandVersionId: string;
      title: string;
      content: Record<string, unknown>;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/launch-packages',
    {
      schema: {
        operationId: 'publishLaunchCommunicationPackage',
        tags,
        security,
        params: record(scope),
        body: record({
          brandVersionId: uuidSchema,
          title,
          content: objectValue,
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            releaseId: uuidSchema,
            revision: { type: 'integer', minimum: 1 },
            state: { type: 'string' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.publishLaunchPackage(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.post<{
    Params: LaunchScope;
    Body: {
      eventId: string;
      deploymentId: string | null;
      title: string;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/interest-events',
    {
      schema: {
        operationId: 'createLaunchInterestEvent',
        tags,
        security,
        params: record(scope),
        body: record({
          eventId: uuidSchema,
          deploymentId: nullableUuid,
          title,
          idempotencyKey: key,
        }),
        response: {
          200: record({
            id: uuidSchema,
            eventId: uuidSchema,
            title: { type: 'string' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.createInterestEvent(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
}
