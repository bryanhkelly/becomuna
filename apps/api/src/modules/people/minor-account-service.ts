import { withCommandAttributionBoundary } from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { requireSingleMutationRow } from '../../foundation/errors.js';
import { instant } from '../../foundation/http.js';
import { newId } from '../../foundation/identity.js';
import { hashAccessCode } from '../../foundation/native-access.js';
import type { ChildRelationship } from './repository.js';
import * as repository from './minor-account-repository.js';

export function createMinorAccountService(database: Database) {
  const read = <T>(credential: string, run: (sql: Sql) => Promise<T>) =>
    withCommandAttributionBoundary(database, credential, true, run);
  const command = <T>(
    credential: string,
    run: (sql: Sql, actor: repository.Actor) => Promise<T>,
  ) =>
    withCommandAttributionBoundary(database, credential, false, (sql, actor) =>
      run(sql, { sessionId: actor.sessionId, digest: actor.digest }),
    );
  return {
    guardianRequests: (credential: string) =>
      read(credential, async (sql) => ({
        items: (await repository.guardianRequests(sql)).rows.map((row) => ({
          requestId: row.request_id,
          givenName: row.given_name,
          familyName: row.family_name,
          birthDate: row.birth_date,
          hasAccount: row.has_account,
          requestedAt: instant(row.created_at),
        })),
      })),
    decideGuardianRequest: (
      credential: string,
      requestId: string,
      input: {
        decision: 'approved' | 'declined';
        relationship?: ChildRelationship;
        familyName?: string;
      },
    ) =>
      command(credential, async (sql, actor) => {
        const row = requireSingleMutationRow(
          (
            await repository.decideGuardianRequest(sql, actor, {
              requestId,
              approve: input.decision === 'approved',
              personId: newId(),
              authorityId: newId(),
              familyName: input.familyName ?? null,
              relationship: input.relationship ?? null,
            })
          ).rows,
        );
        return { personId: row.person_id, decision: row.decision };
      }),
    myGuardians: (credential: string) =>
      read(credential, async (sql) => ({
        items: (await repository.myGuardians(sql)).rows.map((row) => ({
          authorityId: row.authority_id,
          givenName: row.given_name,
          familyName: row.family_name,
          relationship: row.relationship,
          since: instant(row.since),
          confirmed: row.confirmed,
          removable: row.removable,
        })),
      })),
    childSignIns: (credential: string) =>
      read(credential, async (sql) => ({
        items: (await repository.childSignIns(sql)).rows.map((row) => ({
          personId: row.person_id,
          givenName: row.given_name,
          familyName: row.family_name,
          username: row.username,
          managesOwn: row.manages_own,
          active: row.active,
        })),
      })),
    async setChildSignIn(
      credential: string,
      personId: string,
      input: { username: string; accessCode: string },
    ) {
      const credentialHash = await hashAccessCode(input.accessCode);
      return command(credential, async (sql, actor) => ({
        username: requireSingleMutationRow(
          (
            await repository.setChildSignIn(sql, actor, {
              personId,
              username: input.username,
              credentialHash,
            })
          ).rows,
        ).username,
      }));
    },
    closeChildSignIn: (credential: string, personId: string) =>
      command(credential, async (sql, actor) => ({
        closed: requireSingleMutationRow(
          (await repository.closeChildSignIn(sql, actor, personId)).rows,
        ).closed,
      })),
    programApprovals: (credential: string, classId: string | undefined) =>
      read(credential, async (sql) => {
        const status = requireSingleMutationRow(
          (await repository.minorStatus(sql, classId ?? null)).rows,
        );
        return {
          needsApproval: status.minor,
          guardianLinked: status.guardian_linked,
          classDeploymentId: status.deployment_id,
          items: (await repository.programApprovals(sql)).rows.map((row) => ({
            approvalId: row.approval_id,
            personId: row.person_id,
            givenName: row.given_name,
            familyName: row.family_name,
            deploymentId: row.deployment_id,
            programName: row.program_name,
            organizationName: row.organization_name,
            state: row.state,
            own: row.own,
            requestedAt: instant(row.requested_at),
          })),
        };
      }),
    requestProgramApproval: (credential: string, deploymentId: string) =>
      command(credential, async (sql, actor) => ({
        state: requireSingleMutationRow(
          (await repository.requestProgramApproval(sql, actor, deploymentId))
            .rows,
        ).state,
      })),
    decideProgramApproval: (
      credential: string,
      approvalId: string,
      decision: 'approved' | 'declined',
    ) =>
      command(credential, async (sql, actor) => ({
        decision: requireSingleMutationRow(
          (
            await repository.decideProgramApproval(
              sql,
              actor,
              approvalId,
              decision === 'approved',
            )
          ).rows,
        ).decision,
      })),
  };
}
