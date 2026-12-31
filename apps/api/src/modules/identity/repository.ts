import type { QueryResultRow } from 'pg';
import {
  listActorWorkspaces,
  type WorkspaceRow,
} from '../../foundation/context.js';
import type { Sql } from '../../foundation/database.js';
import type { Principal, Workspace } from '../../foundation/context.js';

export interface OpenedSession extends QueryResultRow {
  session_id: string;
  account_id: string;
  person_id: string;
  given_name: string;
  family_name: string;
  grant_id: string;
  expires_at: Date;
}

export interface SelectedContextSession extends QueryResultRow {
  session_id: string;
  person_id: string;
  grant_id: string;
  grant_kind: string;
  purpose: string | null;
  given_name: string;
  family_name: string;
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

/** True when the stored password was still the one just verified and is now
 * kept under the current setting. */
export function upgradeNativeAccessHash(
  sql: Sql,
  input: { email: string; verifiedHash: string; newHash: string },
) {
  return sql.query<{ upgraded: boolean }>(
    `SELECT becomuna_auth.upgrade_native_access_hash($1, $2, $3) AS upgraded`,
    [input.email, input.verifiedHash, input.newHash],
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
    verifiedHash: string | null;
    subject: string;
    digest: string;
    expiresAt: Date;
    sessionId: string;
    contextId: string;
  },
): Promise<{ rows: OpenedSession[] }> {
  return sql.query<OpenedSession>(
    `SELECT session_id, account_id, person_id, given_name, family_name, grant_id, expires_at
     FROM becomuna_auth.open_checked_native_session($1, $2, $3, $4, $5, $6, $7)`,
    [
      input.issuer,
      input.subject,
      input.digest,
      input.expiresAt,
      input.sessionId,
      input.contextId,
      input.verifiedHash,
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
): Promise<{ rows: SelectedContextSession[] }> {
  return sql.query<SelectedContextSession>(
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

export type { WorkspaceRow } from '../../foundation/context.js';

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
  return listActorWorkspaces(sql);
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

export async function requestSiteSignup(
  sql: Sql,
  input: {
    id: string;
    email: string;
    givenName: string;
    familyName: string;
    siteName: string;
    organizationName: string | null;
    timezone: string;
    siteKind: string;
    tokenDigest: string;
  },
) {
  const result = await sql.query<{ issued: boolean }>(
    'SELECT becomuna_auth.request_site_signup($1,$2,$3,$4,$5,$6,$7,$8,$9) AS issued',
    [
      input.id,
      input.email,
      input.givenName,
      input.familyName,
      input.siteName,
      input.organizationName,
      input.timezone,
      input.siteKind,
      input.tokenDigest,
    ],
  );
  return result.rows[0]?.issued === true;
}

export function completeSiteSignup(
  sql: Sql,
  input: {
    id: string;
    email: string;
    tokenDigest: string;
    personId: string;
    accountId: string;
    grantId: string;
    contactId: string;
    credentialId: string;
    identityId: string;
    credentialHash: string;
    organizationId: string;
    operationId: string;
    siteId: string;
  },
) {
  return sql.query<{
    account_id: string;
    person_id: string;
    organization_id: string;
    operation_id: string;
    site_id: string;
    issuer: string;
    subject: string;
  }>(
    `SELECT account_id, person_id, organization_id, operation_id, site_id, issuer, subject
     FROM becomuna_auth.complete_site_signup($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [
      input.id,
      input.email,
      input.tokenDigest,
      input.personId,
      input.accountId,
      input.grantId,
      input.contactId,
      input.credentialId,
      input.identityId,
      input.credentialHash,
      input.organizationId,
      input.operationId,
      input.siteId,
    ],
  );
}

export async function requestAccountSignup(
  sql: Sql,
  input: {
    id: string;
    email: string;
    givenName: string;
    familyName: string;
    purpose: 'personal' | 'family';
    tokenDigest: string;
    birthDate: string;
    guardianEmail: string | null;
  },
) {
  const result = await sql.query<{ issued: boolean }>(
    'SELECT becomuna_auth.request_account_signup($1,$2,$3,$4,$5,$6,$7::date,$8) AS issued',
    [
      input.id,
      input.email,
      input.givenName,
      input.familyName,
      input.purpose,
      input.tokenDigest,
      input.birthDate,
      input.guardianEmail,
    ],
  );
  return result.rows[0]?.issued === true;
}

/** The parent a teenager named at sign-up, for the sign-up just completed. */
export async function signupGuardian(
  sql: Sql,
  signupId: string,
  accountId: string,
) {
  const result = await sql.query<{
    guardian_email: string;
    given_name: string;
  }>(
    `SELECT guardian_email, given_name
     FROM becomuna_auth.signup_guardian_request($1,$2)`,
    [signupId, accountId],
  );
  return result.rows[0];
}

/** The parent's email the signed-in teenager gave, until that parent agrees. */
export async function myParentRequest(sql: Sql) {
  const result = await sql.query<{
    request_id: string;
    guardian_email: string;
    declined: boolean;
  }>(
    `SELECT request_id, guardian_email, declined
     FROM becomuna_auth.my_parent_request()`,
  );
  return result.rows[0];
}

/** The first name to put in the email, or null when nothing changed. */
export async function changeParentEmail(
  sql: Sql,
  principal: { sessionId: string; digest: string },
  guardianEmail: string,
) {
  const result = await sql.query<{ given_name: string | null }>(
    'SELECT becomuna_auth.change_parent_email($1,$2,$3) AS given_name',
    [principal.sessionId, principal.digest, guardianEmail],
  );
  return result.rows[0]?.given_name ?? null;
}

/** Keeps a child's request to a parent; false when there is nothing to send. */
export async function requestChildAccount(
  sql: Sql,
  input: {
    id: string;
    givenName: string;
    birthDate: string;
    guardianEmail: string;
  },
) {
  const result = await sql.query<{ asked: boolean }>(
    'SELECT becomuna_auth.request_child_account($1,$2,$3::date,$4) AS asked',
    [input.id, input.givenName, input.birthDate, input.guardianEmail],
  );
  return result.rows[0]?.asked === true;
}

export function completeAccountSignup(
  sql: Sql,
  input: {
    id: string;
    email: string;
    tokenDigest: string;
    personId: string;
    accountId: string;
    grantId: string;
    contactId: string;
    credentialId: string;
    identityId: string;
    credentialHash: string;
  },
) {
  return sql.query<{ issuer: string; subject: string }>(
    `SELECT issuer, subject
     FROM becomuna_auth.complete_account_signup($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      input.id,
      input.email,
      input.tokenDigest,
      input.personId,
      input.accountId,
      input.grantId,
      input.contactId,
      input.credentialId,
      input.identityId,
      input.credentialHash,
    ],
  );
}

export interface Participation {
  /** The person is a guardian or created a family account. */
  family: boolean;
  /** The person is or was enrolled themself. */
  learner: boolean;
}

/** How the signed-in person takes part without a role from a school. */
export async function actorParticipation(sql: Sql): Promise<Participation> {
  const result = await sql.query<Participation>(
    'SELECT family, learner FROM becomuna_auth.actor_participation()',
  );
  return result.rows[0] ?? { family: false, learner: false };
}

/** The time zone of the workspace, or null when none is resolved. */
export async function workspaceTimeZone(
  sql: Sql,
  workspace: Pick<
    Workspace,
    'organizationId' | 'operationId' | 'siteId' | 'siteScoped'
  >,
): Promise<string | null> {
  if (!workspace.organizationId) return null;
  const result = await sql.query<{ time_zone: string | null }>(
    'SELECT becomuna_auth.workspace_time_zone($1, $2, $3) AS time_zone',
    [
      workspace.organizationId,
      workspace.operationId,
      workspace.siteScoped ? workspace.siteId : null,
    ],
  );
  return result.rows[0]?.time_zone ?? null;
}

export async function issueEmailChallenge(
  sql: Sql,
  email: string,
  id: string,
  mac: string,
) {
  const result = await sql.query<{ issued: boolean }>(
    'SELECT becomuna_auth.issue_email_challenge($1,$2,$3) AS issued',
    [email, id, mac],
  );
  return result.rows[0]?.issued === true;
}

export async function consumeEmailChallenge(
  sql: Sql,
  email: string,
  id: string,
  mac: string,
  newHash: string | null,
) {
  const result = await sql.query<{ accepted: boolean }>(
    'SELECT becomuna_auth.consume_email_challenge($1,$2,$3,$4) AS accepted',
    [email, id, mac, newHash],
  );
  return result.rows[0]?.accepted === true;
}

/** Records the browser device marker digest for a just-opened session and
 * issues the new-device alert when one is due. */
export async function recordSignInDevice(
  sql: Sql,
  sessionId: string,
  deviceDigest: string | null,
) {
  const result = await sql.query<{ alerted: boolean }>(
    'SELECT becomuna_auth.record_sign_in_device($1,$2) AS alerted',
    [sessionId, deviceDigest],
  );
  return result.rows[0]?.alerted === true;
}

export function currentSessionConfirmationTarget(
  sql: Sql,
  principal: Principal,
) {
  return sql.query<{ email: string; credential_hash: string }>(
    'SELECT email, credential_hash FROM becomuna_auth.current_session_confirmation_target($1,$2)',
    [principal.sessionId, principal.digest],
  );
}

export function currentSessionConfirmation(sql: Sql, principal: Principal) {
  return sql.query<{
    confirmed: boolean;
    confirmed_until: Date;
    can_confirm_with_password: boolean;
  }>(
    'SELECT confirmed, confirmed_until, can_confirm_with_password FROM becomuna_auth.current_session_confirmation($1,$2)',
    [principal.sessionId, principal.digest],
  );
}

export async function confirmCurrentSession(
  sql: Sql,
  principal: Principal,
  method: 'password' | 'email_otp',
) {
  const result = await sql.query<{ confirmed_at: Date }>(
    'SELECT becomuna_auth.confirm_current_session($1,$2,$3) AS confirmed_at',
    [principal.sessionId, principal.digest, method],
  );
  return result.rows[0]?.confirmed_at;
}

/** After password verification: whether the account needs a second step and,
 * if so, records the emailed-code challenge. */
export async function issueTwoStepSignInChallenge(
  sql: Sql,
  input: { email: string; verifiedHash: string; id: string; mac: string },
) {
  const result = await sql.query<{
    outcome: 'not_required' | 'issued' | 'invalid';
  }>(
    'SELECT becomuna_auth.issue_two_step_sign_in_challenge($1,$2,$3,$4) AS outcome',
    [input.email, input.verifiedHash, input.id, input.mac],
  );
  return result.rows[0]?.outcome ?? 'invalid';
}

/** Redeems a two-step sign-in code; returns the credential hash to open the
 * session with, or null. */
export async function consumeTwoStepSignInChallenge(
  sql: Sql,
  input: { email: string; id: string; mac: string },
) {
  const result = await sql.query<{ credential_hash: string }>(
    'SELECT credential_hash FROM becomuna_auth.consume_two_step_sign_in_challenge($1,$2,$3)',
    [input.email, input.id, input.mac],
  );
  return result.rows[0]?.credential_hash ?? null;
}
