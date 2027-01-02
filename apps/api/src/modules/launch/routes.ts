import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema as key,
  pageQuerySchema,
  uuidSchema,
  recordSchemaOf as record,
} from '../../foundation/http.js';
import type { SiteMediaSigner } from './contracts.js';
import type { LaunchConversationAssistant } from './conversation-service.js';
import type { DomainProvider } from './domain-provider.js';
import {
  entrySteps,
  registrationPolicies,
} from '../../foundation/registration-policy.js';
import { createLaunchService } from './service.js';
import { registerLaunchWorkspaceRoutes } from './workspace-routes.js';
import { registerSiteLaunchApprovalRoutes } from './approval-routes.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const scope = {
  organizationId: uuidSchema,
  operationId: uuidSchema,
  siteId: uuidSchema,
} as const;
const launchScope = {
  ...scope,
  launchId: uuidSchema,
} as const;
const title = { type: 'string', minLength: 1, maxLength: 200 } as const;
const nullableUuid = { ...uuidSchema, nullable: true } as const;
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
    purpose: { type: 'string', pattern: '^[a-z][a-z0-9_-]{0,63}$' },
  }),
} as const;
const deliveredMediaSchema = {
  type: 'array',
  items: record({
    source: { type: 'string', enum: ['brand', 'website'] },
    purpose: { type: 'string' },
    assetId: uuidSchema,
    contentType: { type: 'string' },
    size: { type: 'integer', minimum: 1 },
    url: { type: 'string' },
    expiresInSeconds: { type: 'integer', minimum: 1, maximum: 60 },
  }),
} as const;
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
} as const;

const websiteDomainFields = {
  id: uuidSchema,
  hostname: { type: 'string' },
  state: {
    type: 'string',
    enum: ['pending', 'verified', 'active', 'disabled'],
  },
  verifiedAt: { type: 'string', format: 'date-time', nullable: true },
} as const;

export function registerLaunchRoutes(
  server: FastifyInstance,
  database: Database,
  signMedia?: SiteMediaSigner,
  publicAppOrigin?: string,
  assistant?: LaunchConversationAssistant | null,
  domains?: DomainProvider,
  siteAddressDomain?: string,
  hostedFormsKeyed?: boolean,
) {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createLaunchService(
    database,
    signMedia,
    publicAppOrigin,
    domains,
    siteAddressDomain,
    hostedFormsKeyed,
  );
  registerReleasedProfessionalProfileRoutes(app, service);
  registerManagedGoLinkRoutes(app, service);
  registerLaunchWorkspaceRoutes(app, database, assistant);
  registerSiteLaunchApprovalRoutes(app, database);
  app.post(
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
  app.post(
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
  app.post(
    base + '/:launchId/completion',
    {
      schema: {
        operationId: 'finishSiteLaunch',
        tags,
        security,
        params: record(launchScope),
        response: { 200: launch, ...errors },
      },
    },
    (request) =>
      service.finishLaunch(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.launchId,
      ),
  );
  app.post(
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
  app.post(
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
  app.put(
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
  app.post(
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
  app.post(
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
  app.get(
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
  app.get(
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
  app.get(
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
  app.get(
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
  app.get(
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
  app.post(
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
  const siteStoryConsent = record({
    granted: { type: 'boolean' },
    consentId: { ...uuidSchema, nullable: true },
    decision: { type: 'string', enum: ['granted', 'revoked'], nullable: true },
    recordedAt: { type: 'string', format: 'date-time', nullable: true },
  });
  const siteStory = record({
    story: { type: 'string', maxLength: 2000, nullable: true },
    updatedAt: { type: 'string', format: 'date-time', nullable: true },
  });
  app.get(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/site-story',
    {
      schema: {
        operationId: 'getSiteStory',
        tags,
        security,
        params: record(scope),
        response: { 200: siteStory, ...errors },
      },
    },
    (request) =>
      service.getSiteStory(
        bearerCredential(request.headers.authorization),
        request.params,
      ),
  );
  app.put(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/site-story',
    {
      schema: {
        operationId: 'setSiteStory',
        tags,
        security,
        params: record(scope),
        body: record({
          story: { type: 'string', maxLength: 2400, nullable: true },
        }),
        response: { 200: siteStory, ...errors },
      },
    },
    (request) =>
      service.setSiteStory(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.get(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/site-story-consent',
    {
      schema: {
        operationId: 'getSiteStoryConsent',
        tags,
        security,
        params: record(scope),
        response: { 200: siteStoryConsent, ...errors },
      },
    },
    (request) =>
      service.getSiteStoryConsent(
        bearerCredential(request.headers.authorization),
        request.params,
      ),
  );
  app.post(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/site-story-consent',
    {
      schema: {
        operationId: 'recordSiteStoryConsent',
        tags,
        security,
        params: record(scope),
        body: record({ granted: { type: 'boolean' }, idempotencyKey: key }),
        response: { 200: siteStoryConsent, ...errors },
      },
    },
    (request) =>
      service.recordSiteStoryConsent(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.post(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/website-draft-renderings',
    {
      schema: {
        operationId: 'renderWebsiteDraft',
        tags,
        security,
        params: record(scope),
        body: record({
          templateVersionId: uuidSchema,
          brandTokens: objectValue,
          content: objectValue,
        }),
        response: {
          200: record({
            title: { type: 'string' },
            definitionDigest: { type: 'string', pattern: '^[a-f0-9]{64}$' },
            html: { type: 'string', maxLength: 1500000 },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.renderWebsiteDraft(
        bearerCredential(request.headers.authorization),
        request.params,
        request.body,
      ),
  );
  app.get(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites',
    {
      schema: {
        operationId: 'listSiteWebsites',
        tags,
        security,
        params: record(scope),
        querystring: pageQuerySchema,
        response: {
          200: record({
            items: {
              type: 'array',
              items: record({
                id: uuidSchema,
                name: { type: 'string' },
                status: { type: 'string' },
                createdAt: { type: 'string', format: 'date-time' },
                latestRevision: {
                  type: 'integer',
                  minimum: 1,
                  nullable: true,
                },
                publishedRevision: {
                  type: 'integer',
                  minimum: 1,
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
      service.listSiteWebsites(
        bearerCredential(request.headers.authorization),
        request.params,
        request.query,
      ),
  );
  app.get(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/revisions',
    {
      schema: {
        operationId: 'listWebsiteRevisions',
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
                revision: { type: 'integer', minimum: 1 },
                state: { type: 'string' },
                createdAt: { type: 'string', format: 'date-time' },
                templateVersionId: uuidSchema,
                brandVersionId: uuidSchema,
                brandTokens: objectValue,
                content: objectValue,
                published: { type: 'boolean' },
              }),
            },
            nextCursor: { type: 'string', nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.listWebsiteRevisions(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.query,
      ),
  );
  app.get(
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
  app.get(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/forms',
    {
      schema: {
        operationId: 'listWebsiteForms',
        tags,
        description:
          'The published version of each open form of a website, for people who manage its site.',
        security,
        params: record({ ...scope, websiteId: uuidSchema }),
        response: {
          200: record({
            hostedDelivery: {
              type: 'string',
              enum: ['ready', 'not_configured'],
              description:
                'not_configured: this server has no lasting key for forms on hosted pages, so a restart refuses the ones visitors have open.',
            },
            items: {
              type: 'array',
              items: record({
                id: uuidSchema,
                kind: { type: 'string' },
                versionId: uuidSchema,
                revision: { type: 'integer', minimum: 1 },
                consentText: { type: 'string', nullable: true },
                publishedAt: { type: 'string', format: 'date-time' },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.listWebsiteForms(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
      ),
  );
  app.post(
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
  app.post(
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
  app.post(
    '/api/v1/organizations/:organizationId/website-template-releases',
    {
      schema: {
        operationId: 'installWebsiteTemplateRelease',
        tags,
        security,
        params: record({ organizationId: uuidSchema }),
        body: record({
          manifestSha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
          sourceRevision: { type: 'string', pattern: '^[a-f0-9]{40}$' },
          packs: {
            type: 'array',
            minItems: 1,
            maxItems: 19,
            items: record({
              code: { type: 'string', minLength: 1, maxLength: 120 },
              displayName: { type: 'string', minLength: 1, maxLength: 200 },
              contract: objectValue,
            }),
          },
        }),
        response: {
          200: record({
            manifestSha256: { type: 'string' },
            sourceRevision: { type: 'string' },
            installed: {
              type: 'array',
              items: record({
                code: { type: 'string' },
                templateId: uuidSchema,
                versionId: uuidSchema,
                revision: { type: 'integer', minimum: 1 },
                state: { type: 'string' },
                replayed: { type: 'boolean' },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.installWebsiteTemplateRelease(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        {
          manifestSha256: request.body.manifestSha256,
          sourceRevision: request.body.sourceRevision,
        },
        request.body.packs,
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
  app.post(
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
  app.post(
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
  app.post(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/launches/:launchId/websites/:websiteId/revisions/from-brief',
    {
      schema: {
        operationId: 'createWebsiteRevisionFromBrief',
        tags,
        security,
        params: record({ ...launchScope, websiteId: uuidSchema }),
        body: record({
          templateVersionId: uuidSchema,
          brandVersionId: uuidSchema,
          briefRevision: { type: 'integer', minimum: 1 },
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
      service.createWebsiteRevisionFromBrief(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.body,
      ),
  );
  app.post(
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
  app.delete(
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
  app.post(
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
  app.post(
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
  app.delete(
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
  app.get(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/address',
    {
      schema: {
        operationId: 'getWebsiteAddress',
        tags,
        security,
        params: record({ ...scope, websiteId: uuidSchema }),
        response: {
          200: record({
            state: {
              type: 'string',
              enum: ['not_published', 'awaiting_launch_approval', 'live'],
            },
            address: { type: 'string', nullable: true },
            siteAddress: { type: 'string', nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.getWebsiteAddress(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
      ),
  );
  app.get(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/domains',
    {
      schema: {
        operationId: 'listWebsiteDomains',
        tags,
        security,
        params: record({ ...scope, websiteId: uuidSchema }),
        response: {
          200: record({
            target: { type: 'string', nullable: true },
            items: { type: 'array', items: record(websiteDomainFields) },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.listWebsiteDomains(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
      ),
  );
  app.post(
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
            ...websiteDomainFields,
            connection: {
              type: 'string',
              enum: ['not_available', 'unconfirmed', 'waiting', 'ready'],
            },
            target: { type: 'string', nullable: true },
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
  app.post(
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
  app.delete(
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
            media: deliveredMediaSchema,
          }),
          ...errors,
          503: errorSchema,
        },
      },
    },
    (request, reply) => {
      reply.header('Cache-Control', 'no-store');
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
  app.get(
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
            media: deliveredMediaSchema,
            hostPages: {
              type: 'boolean',
              description:
                'Whether each page also has its own address, /public/websites/{hostname}/pages/{pageId} on the origin that shows the website.',
            },
          }),
          ...errors,
          503: errorSchema,
        },
      },
    },
    (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.resolvePublicWebsite(request.params.hostname);
    },
  );
  app.get(
    '/api/v1/public/websites/:hostname/offerings',
    {
      schema: {
        operationId: 'listPublicWebsiteOfferings',
        tags,
        summary: 'Offerings a published website may present',
        description:
          'Public offering contract for website rendering. Lists the deployments of the website operation that are announced to the public, with current prices: first those a visitor can join, apply for or ask a place in today, then those that are closed or not open yet, as entry.step says. A program by invitation is not listed. The action path is a Becomuna application route where a signed-in person goes on; listing is not availability, eligibility or enrollment.',
        security: [],
        params: record({
          hostname: { type: 'string', minLength: 4, maxLength: 253 },
        }),
        response: {
          200: record({
            timeZone: {
              type: 'string',
              description:
                "IANA time zone of the website owner's organization (UTC when unset); present offering dates in it.",
            },
            items: {
              type: 'array',
              maxItems: 48,
              items: record({
                deploymentId: uuidSchema,
                title: { type: 'string' },
                description: { type: 'string' },
                creditEligible: { type: 'boolean' },
                startsAt: { type: ['string', 'null'], format: 'date-time' },
                endsAt: { type: ['string', 'null'], format: 'date-time' },
                registrationClosesAt: {
                  type: ['string', 'null'],
                  format: 'date-time',
                },
                prices: {
                  type: 'array',
                  items: record({
                    amount: {
                      type: 'string',
                      pattern: '^[0-9]{1,18}(\\.[0-9]{1,6})?$',
                    },
                    currency: { type: 'string', pattern: '^[A-Z]{3}$' },
                    validTo: { type: ['string', 'null'], format: 'date-time' },
                  }),
                },
                action: record({
                  path: {
                    type: 'string',
                    pattern:
                      '^/discover/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
                  },
                }),
                entry: {
                  ...record({
                    policy: {
                      type: ['string', 'null'],
                      enum: [...registrationPolicies, null],
                    },
                    step: { type: 'string', enum: entrySteps },
                    label: { type: 'string' },
                    opensAt: { type: ['string', 'null'], format: 'date-time' },
                    closesAt: { type: ['string', 'null'], format: 'date-time' },
                  }),
                  description:
                    'How a visitor gets in under the registration policy, decided here. Show the label on a link to the action path. With wait_until_open, wait_for_class or closed nobody can get in today: say so, and never present the link as a way in.',
                },
              }),
            },
          }),
          ...errors,
          503: errorSchema,
        },
      },
    },
    (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.publicWebsiteOfferings(request.params.hostname);
    },
  );
  const publicEventSchema = record({
    id: uuidSchema,
    title: { type: 'string' },
    description: { type: ['string', 'null'] },
    purpose: {
      type: 'string',
      enum: ['recruitment', 'community', 'organization'],
    },
    state: { type: 'string', enum: ['scheduled', 'cancelled'] },
    startsAt: { type: 'string', format: 'date-time' },
    endsAt: { type: 'string', format: 'date-time' },
    timezone: { type: 'string' },
    siteName: { type: ['string', 'null'] },
  });
  app.get(
    '/api/v1/public/websites/:hostname/events',
    {
      schema: {
        operationId: 'listPublicWebsiteEvents',
        tags,
        summary: 'Upcoming public events a published website may present',
        description:
          'Published, public, scheduled organization events of the operations the website represents, soonest first. Organizer, room, reservation and attendee details are never disclosed; drafts and member or invited events are omitted.',
        security: [],
        params: record({
          hostname: { type: 'string', minLength: 4, maxLength: 253 },
        }),
        response: {
          200: record({
            items: { type: 'array', maxItems: 48, items: publicEventSchema },
          }),
          ...errors,
          503: errorSchema,
        },
      },
    },
    (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.publicWebsiteEvents(request.params.hostname);
    },
  );
  app.get(
    '/api/v1/public/websites/:hostname/events/:eventId',
    {
      schema: {
        operationId: 'getPublicWebsiteEvent',
        tags,
        summary: 'One public event of a published website',
        description:
          'A published, public organization event, including a cancelled one so shared links explain what happened. Anything else reads as not found.',
        security: [],
        params: record({
          hostname: { type: 'string', minLength: 4, maxLength: 253 },
          eventId: uuidSchema,
        }),
        response: { 200: publicEventSchema, ...errors, 503: errorSchema },
      },
    },
    (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.publicWebsiteEvent(
        request.params.hostname,
        request.params.eventId,
      );
    },
  );
  app.get(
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
  app.post(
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
  app.post(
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
  app.post(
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
  app.post(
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
  app.post(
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
  app.post(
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
  app.post(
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
  app.post(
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
  app.post(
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

/** Register from the owning Launch module after canonical SDK generation. */
export function registerReleasedProfessionalProfileRoutes(
  server: FastifyInstance,
  service: ReturnType<typeof createLaunchService>,
) {
  const app = server.withTypeProvider<SchemaTypes>();
  app.get(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/websites/:websiteId/professional-profiles',
    {
      schema: {
        operationId: 'listWebsiteProfessionalProfiles',
        tags,
        security,
        params: record({ ...scope, websiteId: uuidSchema }),
        querystring: pageQuerySchema,
        response: {
          200: record({
            items: {
              type: 'array',
              items: record({
                consentId: uuidSchema,
                profileVersionId: uuidSchema,
                profile: record({
                  displayName: { type: 'string' },
                  title: { type: 'string' },
                  biography: { type: 'string' },
                  expertise: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                }),
              }),
            },
            nextCursor: { type: 'string', nullable: true },
          }),
          ...errors,
        },
      },
    },
    (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.listReleasedProfessionalProfiles(
        bearerCredential(request.headers.authorization),
        request.params,
        request.params.websiteId,
        request.query,
      );
    },
  );
}

/** Organization-managed Go Links to Sites and Classes (migration 0063). */
export function registerManagedGoLinkRoutes(
  server: FastifyInstance,
  service: ReturnType<typeof createLaunchService>,
) {
  const app = server.withTypeProvider<SchemaTypes>();
  const organization = { organizationId: uuidSchema } as const;
  const link = { ...organization, linkId: uuidSchema } as const;
  const code = { type: 'string', pattern: '^[A-Za-z0-9_-]{6,80}$' } as const;
  const instant = { type: 'string', format: 'date-time' } as const;
  const nullableInstant = { ...instant, nullable: true };
  const state = { type: 'string' } as const;
  const path = '/api/v1/organizations/:organizationId/go-links';

  app.post(
    path,
    {
      schema: {
        operationId: 'createManagedGoLink',
        tags,
        security,
        params: record(organization),
        body: record({
          code,
          title,
          siteId: nullableUuid,
          classId: nullableUuid,
          startsAt: instant,
          expiresAt: nullableInstant,
          idempotencyKey: key,
        }),
        response: { 200: record({ id: uuidSchema }), ...errors },
      },
    },
    (request) =>
      service.createManagedGoLink(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.body,
      ),
  );

  app.get(
    path,
    {
      schema: {
        operationId: 'listManagedGoLinks',
        tags,
        security,
        params: record(organization),
        querystring: {
          ...pageQuerySchema,
          properties: {
            ...pageQuerySchema.properties,
            search: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
        response: {
          200: collectionSchemaOf(
            record({
              id: uuidSchema,
              code,
              title,
              kind: { type: 'string', enum: ['site', 'class'] },
              siteId: nullableUuid,
              classId: nullableUuid,
              state,
              startsAt: instant,
              expiresAt: nullableInstant,
              revokedAt: nullableInstant,
            }),
          ),
          ...errors,
        },
      },
    },
    (request) =>
      service.listManagedGoLinks(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.query,
      ),
  );

  app.post(
    path + '/:linkId/transitions',
    {
      schema: {
        operationId: 'transitionManagedGoLink',
        tags,
        security,
        params: record(link),
        body: record({
          action: { type: 'string', enum: ['pause', 'resume', 'revoke'] },
        }),
        response: { 200: record({ id: uuidSchema, state }), ...errors },
      },
    },
    (request) =>
      service.transitionManagedGoLink(
        bearerCredential(request.headers.authorization),
        request.params.organizationId,
        request.params.linkId,
        request.body.action,
      ),
  );

  app.get(
    '/api/v1/go/:code/destination',
    {
      schema: {
        operationId: 'resolveGoLinkDestination',
        tags,
        security: [],
        params: record({ code }),
        response: {
          200: record({
            id: uuidSchema,
            kind: { type: 'string', enum: ['website', 'site', 'class'] },
            websiteId: nullableUuid,
            destination: { type: 'string', nullable: true },
            siteId: nullableUuid,
            classId: nullableUuid,
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.resolveGoLinkDestination(request.params.code);
    },
  );
}
