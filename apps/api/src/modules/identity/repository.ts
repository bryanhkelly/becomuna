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

export function claimNativeLoginAttempt(
  sql: Sql,
  input: { id: string; scope: string; limit: number; windowSeconds: number },
) {
  return sql.query<{ allowed: boolean }>(
    `SELECT becomuna_auth.claim_native_login_attempt($1, $2, $3, $4) AS allowed`,
    [input.id, input.scope, input.limit, input.windowSeconds],
  );
}

export function releaseNativeLoginAttempt(sql: Sql, id: string) {
  return sql.query(`SELECT becomuna_auth.release_native_login_attempt($1)`, [
    id,
  ]);
}

export function findNativeAccessCredential(sql: Sql, email: string) {
  return sql.query<{
    account_id: string;
    credential_hash: string;
    expires_at: Date | null;
    disabled_at: Date | null;
    account_status: string;
  }>(
    `SELECT account_id, credential_hash, expires_at, disabled_at, account_status
     FROM becomuna_auth.find_native_access_credential($1)`,
    [email],
  );
}

export function acceptNativeAccessInvitation(
  sql: Sql,
  input: {
    email: string;
    tokenDigest: string;
    credentialId: string;
    identityId: string;
    credentialHash: string;
  },
) {
  return sql.query<{
    account_id: string;
    person_id: string;
    issuer: string;
    subject: string;
  }>(
    `SELECT account_id, person_id, issuer, subject
     FROM becomuna_auth.accept_native_access_invitation($1, $2, $3, $4, $5)`,
    [
      input.email,
      input.tokenDigest,
      input.credentialId,
      input.identityId,
      input.credentialHash,
    ],
  );
}

export function openNativeSession(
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
     FROM becomuna_auth.open_native_session($1, $2, $3, $4, $5, $6)`,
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

export interface WorkspaceRow {
  organization_id: string;
  organization_name: string;
  operation_id: string | null;
  operation_name: string | null;
  site_id: string | null;
  site_name: string | null;
  role_code: string;
  permission_code: string;
}

export interface GuardianAuthorityRow extends QueryResultRow {
  authority_id: string;
  person_id: string;
  given_name: string;
  family_name: string;
  scope: Record<string, unknown>;
  verified_by: string;
  valid_from: Date;
  valid_to: Date | null;
}

export function listGuardianAuthorities(
  sql: Sql,
  limit: number,
  after: string | null,
): Promise<{ rows: GuardianAuthorityRow[] }> {
  return sql.query<GuardianAuthorityRow>(
    `SELECT authority_id, person_id, given_name, family_name, scope, verified_by,
            valid_from, valid_to
     FROM becomuna_auth.my_guardian_authorities($1, $2)`,
    [limit, after],
  );
}

export function revokeGuardianAuthority(
  sql: Sql,
  input: { sessionId: string; digest: string; authorityId: string },
): Promise<{ rows: Array<{ authority_id: string; revoked_at: Date }> }> {
  return sql.query(
    `SELECT authority_id, revoked_at
     FROM becomuna_auth.revoke_guardian_authority($1, $2, $3)`,
    [input.sessionId, input.digest, input.authorityId],
  );
}

export function listWorkspaces(sql: Sql): Promise<{ rows: WorkspaceRow[] }> {
  return sql.query<WorkspaceRow>(
    `WITH workspace_rows AS (
       SELECT organization_id, organization_name, operation_id, operation_name,
              site_id, site_name, role_code, permission_code
       FROM becomuna_auth.actor_workspaces()
     ), expanded_operations AS (
       SELECT workspace.organization_id, workspace.organization_name,
              operation.id AS operation_id, operation.name AS operation_name,
              NULL::uuid AS site_id, NULL::text AS site_name,
              workspace.role_code, workspace.permission_code
       FROM workspace_rows workspace
       CROSS JOIN LATERAL becomuna_auth.list_operations(
         workspace.organization_id, 100, NULL
       ) operation
       WHERE workspace.operation_id IS NULL AND workspace.site_id IS NULL
         AND workspace.permission_code IN (
           'manage_organization','read_catalog','write_catalog',
           'write_enrollment','read_academic_record','issue_academic_record',
           'read_attendance','write_attendance','read_custody_status',
           'read_safeguarding','write_safeguarding','read_student_health',
           'write_student_health','read_student_support','write_student_support',
           'write_conference'
         )
     )
     SELECT organization_id, organization_name, operation_id, operation_name,
            site_id, site_name, role_code, permission_code
     FROM workspace_rows
     UNION ALL
     SELECT organization_id, organization_name, operation_id, operation_name,
            site_id, site_name, role_code, permission_code
     FROM expanded_operations`,
  );
}

export interface ProfessionalProfileInput {
  expectedVersionId: string | null;
  displayName: string;
  title: string;
  biography: string;
  expertise: string[];
  idempotencyKey: string;
}

export interface ProfilePublicationInput {
  websiteId: string;
  profileVersionId: string;
  expectedConsentId: string | null;
  accepted: boolean;
  idempotencyKey: string;
}

interface ProfileCommand {
  sessionId: string;
  digest: string;
}

export function readProfessionalProfile(sql: Sql, input: ProfileCommand) {
  return sql.query<{
    id: string;
    revision: number;
    display_name: string;
    professional_title: string;
    biography: string;
    expertise: string[];
  }>('SELECT * FROM becomuna_auth.my_professional_profile($1,$2)', [
    input.sessionId,
    input.digest,
  ]);
}

export function saveProfessionalProfile(
  sql: Sql,
  command: ProfileCommand,
  versionId: string,
  input: ProfessionalProfileInput,
) {
  return sql.query<{ id: string; revision: number }>(
    'SELECT * FROM becomuna_auth.save_my_professional_profile($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      command.sessionId,
      command.digest,
      versionId,
      input.expectedVersionId,
      input.displayName,
      input.title,
      input.biography,
      input.expertise,
    ],
  );
}

export function grantProfessionalProfilePublication(
  sql: Sql,
  command: ProfileCommand,
  consentId: string,
  input: ProfilePublicationInput,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.grant_my_professional_profile_publication($1,$2,$3,$4,$5,$6,$7) AS id',
    [
      command.sessionId,
      command.digest,
      input.websiteId,
      input.profileVersionId,
      consentId,
      input.expectedConsentId,
      input.accepted,
    ],
  );
}

export function revokeProfessionalProfilePublication(
  sql: Sql,
  command: ProfileCommand,
  priorConsentId: string,
  decisionId: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.revoke_my_professional_profile_publication($1,$2,$3,$4) AS id',
    [command.sessionId, command.digest, priorConsentId, decisionId],
  );
}
