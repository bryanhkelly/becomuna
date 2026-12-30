import type { Sql } from '../../foundation/database.js';
import { newId } from '../../foundation/identity.js';
import type { ChildRelationship } from './repository.js';

export type Actor = { sessionId: string; digest: string };
type Decision = 'approved' | 'declined';
type State = 'waiting' | Decision;

export function guardianRequests(sql: Sql) {
  return sql.query<{
    request_id: string;
    given_name: string;
    family_name: string | null;
    birth_date: string;
    has_account: boolean;
    created_at: Date;
  }>(
    `SELECT request_id, given_name, family_name, birth_date::text, has_account, created_at
     FROM becomuna_auth.my_guardian_requests()`,
  );
}

export function decideGuardianRequest(
  sql: Sql,
  actor: Actor,
  input: {
    requestId: string;
    approve: boolean;
    personId: string;
    authorityId: string;
    familyName: string | null;
    relationship: string | null;
  },
) {
  return sql.query<{ person_id: string | null; decision: Decision }>(
    `SELECT person_id, decision
     FROM becomuna_auth.decide_guardian_request($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      actor.sessionId,
      actor.digest,
      input.requestId,
      input.approve,
      input.personId,
      input.authorityId,
      input.familyName,
      input.relationship,
    ],
  );
}

export function childSignIns(sql: Sql) {
  return sql.query<{
    person_id: string;
    given_name: string;
    family_name: string;
    username: string | null;
    manages_own: boolean;
    active: boolean;
  }>(
    `SELECT person_id, given_name, family_name, username, manages_own, active
     FROM becomuna_auth.my_child_sign_ins()`,
  );
}

export function setChildSignIn(
  sql: Sql,
  actor: Actor,
  input: { personId: string; username: string; credentialHash: string },
) {
  return sql.query<{ username: string }>(
    `SELECT becomuna_auth.set_child_sign_in($1,$2,$3,$4,$5,$6,$7,$8,$9) AS username`,
    [
      actor.sessionId,
      actor.digest,
      input.personId,
      input.username,
      input.credentialHash,
      newId(),
      newId(),
      newId(),
      newId(),
    ],
  );
}

export function closeChildSignIn(sql: Sql, actor: Actor, personId: string) {
  return sql.query<{ closed: boolean }>(
    'SELECT becomuna_auth.close_child_sign_in($1,$2,$3) AS closed',
    [actor.sessionId, actor.digest, personId],
  );
}

export function minorStatus(sql: Sql, classId: string | null) {
  return sql.query<{
    minor: boolean;
    guardian_linked: boolean;
    deployment_id: string | null;
  }>(
    `SELECT minor, guardian_linked, deployment_id
     FROM becomuna_auth.my_minor_status($1)`,
    [classId],
  );
}

export function programApprovals(sql: Sql) {
  return sql.query<{
    approval_id: string;
    person_id: string;
    given_name: string;
    family_name: string;
    deployment_id: string;
    program_name: string;
    organization_name: string;
    state: State;
    own: boolean;
    requested_at: Date;
  }>(
    `SELECT approval_id, person_id, given_name, family_name, deployment_id,
            program_name, organization_name, state, own, requested_at
     FROM becomuna_auth.my_program_approvals()`,
  );
}

/** Whoever the reader named as a parent or guardian, or who added them. */
export function myGuardians(sql: Sql) {
  return sql.query<{
    authority_id: string;
    given_name: string;
    family_name: string;
    relationship: ChildRelationship;
    since: Date;
    confirmed: boolean;
    removable: boolean;
  }>(
    `SELECT authority_id, given_name, family_name, relationship, since,
            confirmed, removable
     FROM becomuna_auth.my_declared_guardians()`,
  );
}

export function requestProgramApproval(
  sql: Sql,
  actor: Actor,
  deploymentId: string,
) {
  return sql.query<{ state: State }>(
    'SELECT becomuna_auth.request_program_approval($1,$2,$3,$4) AS state',
    [actor.sessionId, actor.digest, newId(), deploymentId],
  );
}

export function decideProgramApproval(
  sql: Sql,
  actor: Actor,
  approvalId: string,
  approve: boolean,
) {
  return sql.query<{ decision: Decision }>(
    'SELECT becomuna_auth.decide_program_approval($1,$2,$3,$4) AS decision',
    [actor.sessionId, actor.digest, approvalId, approve],
  );
}
