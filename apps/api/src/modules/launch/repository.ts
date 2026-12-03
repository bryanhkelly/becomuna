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
