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

interface IdleStateRow {
  last_activity_at: Date;
  idle_timeout_minutes: number | null;
  idle_expires_at: Date | null;
}

export function currentSessionIdleState(
  sql: Sql,
  principal: Principal,
  record: boolean,
) {
  return sql.query<IdleStateRow>(
    'SELECT last_activity_at, idle_timeout_minutes, idle_expires_at FROM becomuna_auth.current_session_idle_state($1,$2,$3)',
    [principal.sessionId, principal.digest, record],
  );
}

interface SessionActivityRow {
  id: string;
  event_kind: 'page_view' | 'action';
  page_id: string;
  action_id: string | null;
  received_at: Date;
}

export function listSessionActivity(
  sql: Sql,
  principal: Principal,
  target: string,
  limit: number,
) {
  return sql.query<SessionActivityRow>(
    'SELECT id, event_kind, page_id, action_id, received_at FROM becomuna_auth.list_my_session_activity($1,$2,$3,$4)',
    [principal.sessionId, principal.digest, target, limit],
  );
}

interface SignInDeviceRow {
  id: string;
  label: string | null;
  first_seen_at: Date;
  last_seen_at: Date;
  current_device: boolean;
  active_sessions: number;
}

export function listSignInDevices(sql: Sql, principal: Principal) {
  return sql.query<SignInDeviceRow>(
    'SELECT id, label, first_seen_at, last_seen_at, current_device, active_sessions FROM becomuna_auth.list_my_sign_in_devices($1,$2)',
    [principal.sessionId, principal.digest],
  );
}

export function renameSignInDevice(
  sql: Sql,
  principal: Principal,
  device: string,
  label: string | null,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.rename_my_sign_in_device($1,$2,$3,$4) AS id',
    [principal.sessionId, principal.digest, device, label],
  );
}

export function forgetSignInDevice(
  sql: Sql,
  principal: Principal,
  device: string,
) {
  return sql.query<{ revoked: number }>(
    'SELECT becomuna_auth.forget_my_sign_in_device($1,$2,$3) AS revoked',
    [principal.sessionId, principal.digest, device],
  );
}

export function reportUnrecognizedSignIn(
  sql: Sql,
  principal: Principal,
  reported: string,
) {
  return sql.query<{ revoked: number }>(
    'SELECT becomuna_auth.report_unrecognized_sign_in($1,$2,$3) AS revoked',
    [principal.sessionId, principal.digest, reported],
  );
}
