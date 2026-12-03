import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';

export interface OpenedSession extends QueryResultRow {
  session_id: string;
  account_id: string;
  person_id: string;
  given_name: string;
  family_name: string;
  grant_id: string;
  expires_at: Date;
}

export interface ContextRow extends QueryResultRow {
  grant_id: string;
  person_id: string;
  given_name: string;
  family_name: string;
  grant_kind: string;
  purpose: string | null;
  valid_to: Date | null;
  selected: boolean;
}

export interface OrganizationRow extends QueryResultRow {
  organization_id: string;
  name: string;
}

export function openSession(
  sql: Sql,
  input: {
    issuer: string;
    subject: string;
    digest: string;
    expiresAt: Date;
    sessionId: string;
    contextId: string;
  },
): Promise<{ rows: OpenedSession[] }> {
  return sql.query<OpenedSession>(
    `SELECT session_id, account_id, person_id, given_name, family_name, grant_id, expires_at
     FROM becomuna_auth.open_oidc_session($1, $2, $3, $4, $5, $6)`,
    [
      input.issuer,
      input.subject,
      input.digest,
      input.expiresAt,
      input.sessionId,
      input.contextId,
    ],
  );
}

export function listContexts(
  sql: Sql,
  sessionId: string,
  digest: string,
): Promise<{ rows: ContextRow[] }> {
  return sql.query<ContextRow>(
    `SELECT grant_id, person_id, given_name, family_name, grant_kind, purpose, valid_to, selected
     FROM becomuna_auth.list_contexts($1, $2)`,
    [sessionId, digest],
  );
}

export function selectContext(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    grantId: string;
    nextDigest: string;
    contextId: string;
  },
): Promise<{ rows: OpenedSession[] }> {
  return sql.query(
    `SELECT session_id, represented_person_id AS person_id, grant_id, grant_kind, purpose,
            given_name, family_name
     FROM becomuna_auth.select_context($1, $2, $3, $4, $5)`,
    [
      input.sessionId,
      input.digest,
      input.grantId,
      input.nextDigest,
      input.contextId,
    ],
  );
}

export function revokeSession(
  sql: Sql,
  sessionId: string,
  digest: string,
): Promise<{ rows: QueryResultRow[] }> {
  return sql.query(`SELECT becomuna_auth.revoke_session($1, $2) AS id`, [
    sessionId,
    digest,
  ]);
}

export function listOrganizations(
  sql: Sql,
): Promise<{ rows: OrganizationRow[] }> {
  return sql.query<OrganizationRow>(
    `SELECT organization_id, name FROM becomuna_auth.actor_organizations()`,
  );
}
