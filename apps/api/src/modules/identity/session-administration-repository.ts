import type { Sql } from '../../foundation/database.js';
import type { Principal } from '../../foundation/context.js';

interface AccountSessionRow {
  id: string;
  authentication_method: string;
  authenticated_at: Date;
  last_activity_at: Date;
  expires_at: Date;
  current_session: boolean;
  managed_device: boolean;
  shared_device: boolean;
}

export function listAccountSessions(
  sql: Sql,
  principal: Principal,
  limit: number,
  after: string | null,
) {
  return sql.query<AccountSessionRow>(
    'SELECT id, authentication_method, authenticated_at, last_activity_at, expires_at, current_session, managed_device, shared_device FROM becomuna_auth.list_account_sessions($1,$2,$3,$4)',
    [principal.sessionId, principal.digest, limit, after],
  );
}

export function revokeOtherAccountSession(
  sql: Sql,
  principal: Principal,
  target: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.revoke_other_account_session($1,$2,$3) AS id',
    [principal.sessionId, principal.digest, target],
  );
}

export function revokeOtherAccountSessions(sql: Sql, principal: Principal) {
  return sql.query<{ revoked: number }>(
    'SELECT becomuna_auth.revoke_other_account_sessions($1,$2) AS revoked',
    [principal.sessionId, principal.digest],
  );
}
