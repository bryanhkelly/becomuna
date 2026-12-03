import type { Database } from '../../foundation/database.js';
import {
  requireCommandAttribution,
  requireWorkspaceSelection,
  withPrincipal,
  type Principal,
} from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import { decodeCursor, limitOf, pageOf } from '../../foundation/http.js';
import * as repository from './repository.js';

function requireScope(principal: Principal, scope: repository.LaunchScope) {
  requireCommandAttribution(principal);
  requireWorkspaceSelection(principal);
  const workspace = principal.workspace;
  if (
    workspace.state !== 'resolved' ||
    workspace.organizationId !== scope.organizationId ||
    (workspace.operationId && workspace.operationId !== scope.operationId) ||
    (workspace.siteId && workspace.siteId !== scope.siteId) ||
    (!workspace.organizationWide &&
      !workspace.operationIds.includes(scope.operationId))
  ) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
}

function one<T>(rows: T[]): T {
  const item = rows[0];
  if (!item) {
    throw new ApiError(500, 'internal_error', 'An unexpected error occurred.');
  }
  return item;
}

export function createLaunchService(database: Database) {
  return {
    createLaunch(
      credential: string,
      scope: repository.LaunchScope,
      idempotencyKey: string,
    ) {
      return withPrincipal(database, credential, false, async (sql, principal) => {
        requireScope(principal, scope);
        const id = deterministicId([
          'ws06-launch',
          principal.actorPersonId,
          scope.organizationId,
          idempotencyKey,
        ]);
        const result = await repository.createLaunch(
          sql,
          { ...scope, sessionId: principal.sessionId, digest: principal.digest },
          id,
        );
        return one(result.rows);
      });
    },
    createTask(
      credential: string,
      scope: repository.LaunchScope,
      launchId: string,
      body: { title: string; idempotencyKey: string },
    ) {
      return withPrincipal(database, credential, false, async (sql, principal) => {
        requireScope(principal, scope);
        const id = deterministicId([
          'ws06-task',
          principal.actorPersonId,
          scope.organizationId,
          body.idempotencyKey,
        ]);
        const result = await repository.createTask(
          sql,
          { ...scope, sessionId: principal.sessionId, digest: principal.digest },
          launchId,
          id,
          body.title,
        );
        return one(result.rows);
      });
    },
    addTaskDependency(
      credential: string,
      scope: repository.LaunchScope,
      launchId: string,
      taskId: string,
      body: { prerequisiteId: string; idempotencyKey: string },
    ) {
      return withPrincipal(database, credential, false, async (sql, principal) => {
        requireScope(principal, scope);
        const id = deterministicId([
          'ws06-task-dependency',
          principal.actorPersonId,
          scope.organizationId,
          body.idempotencyKey,
        ]);
        const result = await repository.addTaskDependency(
          sql,
          { ...scope, sessionId: principal.sessionId, digest: principal.digest },
          launchId,
          taskId,
          body.prerequisiteId,
          id,
        );
        const row = one(result.rows);
        return {
          id: row.id,
          taskId: row.task_id,
          prerequisiteId: row.prerequisite_id,
        };
      });
    },
    completeTask(
      credential: string,
      scope: repository.LaunchScope,
      launchId: string,
      taskId: string,
    ) {
      return withPrincipal(database, credential, false, async (sql, principal) => {
        requireScope(principal, scope);
        const result = await repository.completeTask(
          sql,
          { ...scope, sessionId: principal.sessionId, digest: principal.digest },
          launchId,
          taskId,
        );
        return one(result.rows);
      });
    },
    assignTask(
      credential: string,
      scope: repository.LaunchScope,
      launchId: string,
      taskId: string,
      body: { assigneeId: string | null; expectedAssigneeId: string | null },
    ) {
      return withPrincipal(database, credential, false, async (sql, principal) => {
        requireScope(principal, scope);
        const result = await repository.assignTask(
          sql,
          { ...scope, sessionId: principal.sessionId, digest: principal.digest },
          launchId,
          taskId,
          body.assigneeId,
          body.expectedAssigneeId,
        );
        const row = one(result.rows);
        return {
          id: row.id,
          state: row.state,
          title: row.title,
          assigneeId: row.assignee_id,
        };
      });
    },
    publishRequirement(
      credential: string,
      organizationId: string,
      body: repository.RequirementInput,
    ) {
      return withPrincipal(database, credential, false, async (sql, principal) => {
        requireCommandAttribution(principal);
        requireWorkspaceSelection(principal);
        if (
          principal.workspace.state !== 'resolved' ||
          principal.workspace.organizationId !== organizationId ||
          !principal.workspace.organizationWide
        ) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        const parts = [
          principal.actorPersonId,
          organizationId,
          body.idempotencyKey,
        ];
        const result = await repository.publishRequirement(
          sql,
          { organizationId, sessionId: principal.sessionId, digest: principal.digest },
          deterministicId(['ws06-requirement', ...parts]),
          deterministicId(['ws06-requirement-version', ...parts]),
          body,
        );
        const row = one(result.rows);
        return {
          id: row.id,
          versionId: row.version_id,
          state: row.state,
          revision: row.revision,
        };
      });
    },
    evaluateRequirement(
      credential: string,
      scope: repository.LaunchScope,
      versionId: string,
      body: { state: 'pending' | 'unsatisfied'; idempotencyKey: string },
    ) {
      return withPrincipal(database, credential, false, async (sql, principal) => {
        requireScope(principal, scope);
        const id = deterministicId([
          'ws06-requirement-evaluation',
          principal.actorPersonId,
          scope.organizationId,
          body.idempotencyKey,
        ]);
        const result = await repository.evaluateRequirement(
          sql,
          { ...scope, sessionId: principal.sessionId, digest: principal.digest },
          versionId,
          id,
          body.state,
        );
        const row = one(result.rows);
        return {
          id: row.id,
          requirementVersionId: row.requirement_version_id,
          subjectId: row.subject_id,
          state: row.state,
          actorId: row.actor_id,
        };
      });
    },
    launchReadiness(
      credential: string,
      scope: repository.LaunchScope,
      launchId: string,
    ) {
      return withPrincipal(database, credential, true, async (sql, principal) => {
        requireScope(principal, scope);
        const row = one((await repository.launchReadiness(sql, scope, launchId)).rows);
        return {
          id: row.id,
          state: row.state,
          totalTasks: row.total_tasks,
          completedTasks: row.completed_tasks,
          blockedTasks: row.blocked_tasks,
          nextTaskId: row.next_task_id,
        };
      });
    },
    listRequirementEvaluations(
      credential: string,
      scope: repository.LaunchScope,
      versionId: string,
      query: { limit?: number; cursor?: string },
    ) {
      return withPrincipal(database, credential, true, async (sql, principal) => {
        requireScope(principal, scope);
        const limit = limitOf(query.limit);
        const after = query.cursor ? decodeCursor(query.cursor) : null;
        const result = await repository.listRequirementEvaluations(
          sql,
          scope,
          versionId,
          limit + 1,
          after,
        );
        const page = pageOf(result.rows, limit, (item) => item.id);
        return {
          items: page.items.map((row) => ({
            id: row.id,
            requirementVersionId: row.requirement_version_id,
            subjectId: row.subject_id,
            actorId: row.actor_id,
            state: row.state,
            evaluatedAt: row.evaluated_at.toISOString(),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    listTasks(
      credential: string,
      scope: repository.LaunchScope,
      launchId: string,
      query: { limit?: number; cursor?: string },
    ) {
      return withPrincipal(database, credential, true, async (sql, principal) => {
        requireScope(principal, scope);
        const limit = limitOf(query.limit);
        const after = query.cursor ? decodeCursor(query.cursor) : null;
        const result = await repository.listTasks(
          sql,
          scope,
          launchId,
          limit + 1,
          after,
        );
        return pageOf(result.rows, limit, (item) => item.id);
      });
    },
  };
}
