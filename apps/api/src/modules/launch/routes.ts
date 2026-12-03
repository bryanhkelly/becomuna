import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import { errorSchema, pageQuerySchema, uuidSchema } from '../../foundation/http.js';
import type { LaunchScope, RequirementInput } from './repository.js';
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
const key = { type: 'string', pattern: '^[A-Za-z0-9._:-]{8,128}$' };
const title = { type: 'string', minLength: 1, maxLength: 200 };
const launch = record({ id: uuidSchema, state: { type: 'string' } });
const task = record({
  id: uuidSchema,
  state: { type: 'string' },
  title,
});
const base = '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/launches';
const security = [{ bearerAuth: [] }];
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
          200: record({ id: uuidSchema, taskId: uuidSchema, prerequisiteId: uuidSchema }),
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
          code: { type: 'string', pattern: '^[a-z][a-z0-9_-]{1,79}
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
}
 },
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
    Body: { state: 'pending' | 'unsatisfied'; idempotencyKey: string };
  }>(
    '/api/v1/organizations/:organizationId/operations/:operationId/sites/:siteId/requirements/:versionId/evaluations',
    {
      schema: {
        operationId: 'evaluateSiteRequirement',
        tags,
        security,
        params: record({ ...scope, versionId: uuidSchema }),
        body: record({
          state: { type: 'string', enum: ['pending', 'unsatisfied'] },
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
}
