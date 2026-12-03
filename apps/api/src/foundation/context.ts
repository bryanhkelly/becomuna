import type { QueryResultRow } from 'pg';
import type { Database, Sql } from './database.js';
import { ApiError } from './errors.js';
import { digestCredential } from './identity.js';

export interface Principal {
  sessionId: string;
  accountId: string;
  actorPersonId: string;
  representedPersonId: string;
  grantId: string;
  grantKind: string;
  purpose: string | null;
  digest: string;
  givenName: string;
  familyName: string;
  representedGivenName: string;
  representedFamilyName: string;
  expiresAt: string;
  authenticationMethod: string;
}

interface SessionRow extends QueryResultRow {
  session_id: string;
  account_id: string;
  actor_person_id: string;
  represented_person_id: string | null;
  grant_id: string | null;
  grant_kind: string | null;
  purpose: string | null;
  given_name: string;
  family_name: string;
  represented_given_name: string | null;
  represented_family_name: string | null;
  expires_at: Date;
  authentication_method: string;
  allowed: boolean;
  code: string;
}

export async function resolvePrincipal(
  sql: Sql,
  digest: string,
): Promise<Principal> {
  const result = await sql.query<SessionRow>(
    `SELECT session_id, account_id, actor_person_id, represented_person_id, grant_id, grant_kind,
            purpose, given_name, family_name, represented_given_name, represented_family_name,
            expires_at, authentication_method, allowed, code
     FROM becomuna_auth.resolve_session($1)`,
    [digest],
  );
  const row = result.rows[0];
  if (
    !row?.allowed ||
    !row.represented_person_id ||
    !row.grant_id ||
    !row.grant_kind
  ) {
    throw new ApiError(401, 'unauthenticated', 'Authentication is required.');
  }
  return {
    sessionId: row.session_id,
    accountId: row.account_id,
    actorPersonId: row.actor_person_id,
    representedPersonId: row.represented_person_id,
    grantId: row.grant_id,
    grantKind: row.grant_kind,
    purpose: row.purpose,
    digest,
    givenName: row.given_name,
    familyName: row.family_name,
    representedGivenName: row.represented_given_name ?? row.given_name,
    representedFamilyName: row.represented_family_name ?? row.family_name,
    expiresAt: row.expires_at.toISOString(),
    authenticationMethod: row.authentication_method,
  };
}

export async function withPrincipal<T>(
  database: Database,
  credential: string,
  readOnly: boolean,
  work: (sql: Sql, principal: Principal) => Promise<T>,
): Promise<T> {
  const digest = digestCredential(credential);
  return database.run({ readOnly }, async (sql) => {
    const principal = await resolvePrincipal(sql, digest);
    await sql.query(`SELECT set_config('becomuna.actor_person_id', $1, true)`, [
      principal.actorPersonId,
    ]);
    return work(sql, principal);
  });
}

export function requireCommandAttribution(principal: Principal): void {
  if (
    principal.grantKind !== 'self' ||
    principal.representedPersonId !== principal.actorPersonId
  ) {
    throw new ApiError(
      403,
      'context_required',
      'This command is attributed to the authenticated person. Restore that person’s own context; name the other person as the subject of the operation.',
      { fields: { representedPersonId: ['self context'] } },
    );
  }
}
