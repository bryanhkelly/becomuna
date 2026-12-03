import type { Sql } from '../../foundation/database.js';

export interface LaunchScope {
  organizationId: string;
  operationId: string;
  siteId: string;
}

export interface LaunchCommand extends LaunchScope {
  sessionId: string;
  digest: string;
}

interface LaunchRow {
  id: string;
  state: string;
}

interface TaskRow extends LaunchRow {
  title: string;
}

export function createLaunch(sql: Sql, input: LaunchCommand, id: string) {
  return sql.query<LaunchRow>(
    'SELECT * FROM becomuna_auth.ws06_create_launch($1,$2,$3,$4,$5,$6)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      id,
    ],
  );
}

export function createTask(
  sql: Sql,
  input: LaunchCommand,
  launchId: string,
  id: string,
  title: string,
) {
  return sql.query<TaskRow>(
    'SELECT * FROM becomuna_auth.ws06_create_task($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      launchId,
      id,
      title,
    ],
  );
}

export function listTasks(
  sql: Sql,
  scope: LaunchScope,
  launchId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<TaskRow>(
    'SELECT * FROM becomuna_auth.ws06_list_tasks($1,$2,$3,$4,$5,$6)',
    [
      scope.organizationId,
      scope.operationId,
      scope.siteId,
      launchId,
      limit,
      after,
    ],
  );
}

export function addTaskDependency(
  sql: Sql,
  input: LaunchCommand,
  launchId: string,
  taskId: string,
  prerequisiteId: string,
  id: string,
) {
  return sql.query<{ id: string; task_id: string; prerequisite_id: string }>(
    'SELECT * FROM becomuna_auth.ws06_add_task_dependency($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      launchId,
      taskId,
      prerequisiteId,
      id,
    ],
  );
}

export function completeTask(
  sql: Sql,
  input: LaunchCommand,
  launchId: string,
  taskId: string,
) {
  return sql.query<TaskRow>(
    'SELECT * FROM becomuna_auth.ws06_complete_task($1,$2,$3,$4,$5,$6,$7)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      launchId,
      taskId,
    ],
  );
}

export function assignTask(
  sql: Sql,
  input: LaunchCommand,
  launchId: string,
  taskId: string,
  assigneeId: string | null,
  expectedAssigneeId: string | null,
) {
  return sql.query<TaskRow & { assignee_id: string | null }>(
    'SELECT * FROM becomuna_auth.ws06_assign_task($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      launchId,
      taskId,
      assigneeId,
      expectedAssigneeId,
    ],
  );
}

export interface RequirementInput {
  code: string;
  title: string;
  criterion: string;
  idempotencyKey: string;
}

export function publishRequirement(
  sql: Sql,
  input: { sessionId: string; digest: string; organizationId: string },
  requirementId: string,
  versionId: string,
  body: RequirementInput,
) {
  return sql.query<{
    id: string;
    version_id: string;
    state: string;
    revision: number;
  }>(
    'SELECT * FROM becomuna_auth.ws06_publish_requirement($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      requirementId,
      versionId,
      body.code,
      body.title,
      body.criterion,
    ],
  );
}

export function evaluateRequirement(
  sql: Sql,
  input: LaunchCommand,
  versionId: string,
  id: string,
  state: 'pending' | 'unsatisfied',
) {
  return sql.query<{
    id: string;
    requirement_version_id: string;
    subject_id: string;
    state: string;
    actor_id: string;
  }>(
    'SELECT * FROM becomuna_auth.ws06_evaluate_requirement($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.operationId,
      input.siteId,
      versionId,
      id,
      state,
    ],
  );
}

export function launchReadiness(sql: Sql, scope: LaunchScope, launchId: string) {
  return sql.query<{
    id: string;
    state: string;
    total_tasks: number;
    completed_tasks: number;
    blocked_tasks: number;
    next_task_id: string | null;
  }>(
    'SELECT * FROM becomuna_auth.ws06_launch_readiness($1,$2,$3,$4)',
    [scope.organizationId, scope.operationId, scope.siteId, launchId],
  );
}

export function listRequirementEvaluations(
  sql: Sql,
  scope: LaunchScope,
  versionId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    id: string;
    requirement_version_id: string;
    subject_id: string;
    state: string;
    actor_id: string;
    evaluated_at: Date;
  }>(
    'SELECT * FROM becomuna_auth.ws06_list_requirement_evaluations($1,$2,$3,$4,$5,$6)',
    [
      scope.organizationId,
      scope.operationId,
      scope.siteId,
      versionId,
      limit,
      after,
    ],
  );
}
