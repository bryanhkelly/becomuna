import {
  awardTimeZoneByCode,
  awardTimeZones,
} from '../../foundation/award-time-zones.js';
import { verifiedChild } from '../../foundation/child-records.js';
import type { Database, Sql } from '../../foundation/database.js';
import {
  type Principal,
  classInWorkspace,
  classScope,
  requireAttributedWorkspace,
  requireOrganizationStaffInOperationClass,
  requireTeacherWorkspace,
  withAttributedPrincipal,
  withSessionPrincipal,
  withSessionSql,
  withWorkspacePrincipal,
  withCommandAttributionBoundary,
} from '../../foundation/context.js';
import {
  ApiError,
  requireFound,
  requireMatchingField,
  requireMutationReceipt,
  requireMutationResult,
  requireMutationRowReceipt,
  requireVisibleResult,
} from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import { applyPlannedGrading } from './planned-work-service.js';
import { recordRubricScores, type RubricScore } from './rubric-scores.js';
import {
  instant,
  numericText,
  pageOf,
  pageInput,
} from '../../foundation/http.js';
import { assignmentFileNames } from '../../foundation/file-names.js';
import * as repository from './repository.js';

const POINTS = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,6})?$/;

const learnerGrantReceiptFailure = new ApiError(
  503,
  'unavailable',
  'Learner grant receipt unavailable.',
);

const blankless = (value: string | null | undefined) => value?.trim() || null;

function awardStatement(row: {
  summary?: string | null;
  criteria?: string | null;
  skills?: string[] | null;
  signatory_name?: string | null;
  signatory_title?: string | null;
}) {
  return {
    summary: row.summary ?? null,
    criteria: row.criteria ?? null,
    skills: row.skills ?? [],
    signatoryName: row.signatory_name ?? null,
    signatoryTitle: row.signatory_title ?? null,
  };
}

function awardTerms(
  body: Partial<repository.AwardTerms>,
): repository.AwardTerms {
  const skills = [...new Set((body.skills ?? []).map((skill) => skill.trim()))];
  const refuse = (field: string, message: string) =>
    new ApiError(400, 'invalid_request', message, {
      fields: { [field]: [message] },
    });
  if (body.validMonths && body.expiresOn)
    throw refuse(
      'expiresOn',
      'Choose either months after issue or one end date.',
    );
  if (blankless(body.signatoryTitle) && !blankless(body.signatoryName))
    throw refuse('signatoryName', 'Name the person who signs.');
  return {
    summary: blankless(body.summary),
    criteria: blankless(body.criteria),
    skills: skills.length ? skills : null,
    validMonths: body.validMonths ?? null,
    expiresOn: body.expiresOn ?? null,
    signatoryName: blankless(body.signatoryName),
    signatoryTitle: blankless(body.signatoryTitle),
  };
}

function awardVersionTerms(row: repository.AwardVersionRow) {
  return {
    ...awardStatement(row),
    validMonths: row.valid_months ?? null,
    expiresOn: row.expires_on ?? null,
  };
}

function instructionsText(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  return JSON.stringify(value);
}

function releasedGradeItem(row: repository.GradebookRow) {
  return {
    id: row.id,
    itemId: row.item_id,
    title: row.title,
    maxPoints: row.max_points === null ? null : numericText(row.max_points),
    revisionId: row.revision_id,
    points: row.points === null ? null : numericText(row.points),
    disposition: row.disposition,
    feedback: row.feedback,
    releasedAt: instant(row.released_at),
    extraCredit: row.extra_credit,
  };
}

// Restricted exact-ID projections preserve the old paginated visibility.
export async function findRecipient(sql: Sql, assignmentId: string) {
  const result = await repository.assignmentRecipientById(sql, assignmentId);
  return result.rows[0];
}

export async function findTeacherSubmissionInClass(
  sql: Sql,
  classId: string,
  submissionId: string,
) {
  const result = await repository.teacherSubmissionById(
    sql,
    submissionId,
    classId,
  );
  return result.rows[0];
}

export async function findTeacherSubmission(sql: Sql, submissionId: string) {
  const result = await repository.teacherSubmissionById(sql, submissionId);
  const row = result.rows[0];
  return row ? { row, classId: row.class_id } : undefined;
}

function requireLearnerGrantScope(
  principal: Principal,
  path: { organizationId: string; operationId: string },
) {
  return requireOrganizationStaffInOperationClass(
    principal,
    path,
    'Learner access management is not authorized.',
  );
}

async function requireAwardScope(
  sql: Sql,
  principal: Principal,
  classId: string,
  permission: repository.AwardPermission,
) {
  requireAttributedWorkspace(principal);
  const command = {
    sessionId: principal.sessionId,
    digest: principal.digest,
  };
  const result = await repository.awardCommandScope(
    sql,
    command,
    classId,
    permission,
  );
  const scope = result.rows[0];
  if (
    !scope ||
    principal.workspace.state !== 'resolved' ||
    principal.workspace.siteScoped ||
    !classInWorkspace(principal, scope)
  ) {
    throw new ApiError(
      403,
      'forbidden',
      'Select an authorized organization or operation workspace for credential administration.',
    );
  }
  return command;
}

async function requireDeploymentAwardScope(
  sql: Sql,
  principal: Principal,
  deploymentId: string,
  permission: repository.AwardPermission,
) {
  requireAttributedWorkspace(principal);
  const command = {
    sessionId: principal.sessionId,
    digest: principal.digest,
  };
  const result = await repository.deploymentAwardCommandScope(
    sql,
    command,
    deploymentId,
    permission,
  );
  const scope = result.rows[0];
  if (
    !scope ||
    principal.workspace.state !== 'resolved' ||
    principal.workspace.siteScoped ||
    !classInWorkspace(principal, scope)
  ) {
    throw new ApiError(
      403,
      'forbidden',
      'Select an authorized organization or operation workspace for credential administration.',
    );
  }
  return command;
}

function missingWorkRuleView(
  row:
    | {
        active: boolean;
        after_hours: number;
        since: Date | null;
        set_by_name: string | null;
      }
    | undefined,
) {
  if (!row) throw new ApiError(404, 'not_found', 'The resource was not found.');
  return {
    active: row.active,
    afterHours: row.after_hours,
    since: row.active ? instant(row.since) : null,
    setByName: row.active ? row.set_by_name : null,
  };
}

export function createLearningService(database: Database) {
  return {
    awardVersions(
      credential: string,
      classId: string,
      query: {
        permission: repository.AwardPermission;
        limit?: number;
        cursor?: string;
      },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const command = await requireAwardScope(
            sql,
            principal,
            classId,
            query.permission,
          );
          const result = await repository.awardVersions(
            sql,
            command,
            classId,
            query.permission,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.version_id);
          return {
            items: page.items.map((row) => ({
              id: row.version_id,
              definitionId: row.definition_id,
              title: row.title,
              kind: row.kind,
              revision: row.revision,
              state: row.state,
              authorId: row.author_id,
              approverId: row.approver_id,
              issuesAutomatically: row.issues_automatically ?? false,
              ...awardVersionTerms(row),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    awardEligibleOutcomes(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const command = await requireAwardScope(
            sql,
            principal,
            classId,
            'issue_learning_credential',
          );
          const result = await repository.awardEligibleOutcomes(
            sql,
            command,
            classId,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.outcome_id);
          return {
            items: page.items.map((row) => ({
              id: row.outcome_id,
              learnerId: row.learner_id,
              learnerName: row.learner_name,
              completedAt: instant(row.completed_at),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    awardIssuances(
      credential: string,
      classId: string,
      query: {
        permission: 'issue_learning_credential' | 'revoke_learning_credential';
        limit?: number;
        cursor?: string;
      },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const command = await requireAwardScope(
            sql,
            principal,
            classId,
            query.permission,
          );
          const result = await repository.awardIssuances(
            sql,
            command,
            classId,
            query.permission,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.issuance_id);
          const zones = await awardTimeZones(
            sql,
            page.items.map((row) => row.issuance_id),
          );
          return {
            items: page.items.map((row) => ({
              id: row.issuance_id,
              versionId: row.version_id,
              learnerId: row.learner_id,
              learnerName: row.learner_name,
              title: row.title,
              kind: row.kind,
              issuedAt: instant(row.issued_at),
              revokedAt: instant(row.revoked_at),
              timeZone: zones.get(row.issuance_id) ?? null,
              supersedesId: row.supersedes_id,
              replaced: row.replaced,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    createAwardDraft(
      credential: string,
      classId: string,
      body: repository.AwardDraftInput,
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const command = await requireAwardScope(
            sql,
            principal,
            classId,
            'author_learning_credential',
          );
          const definitionId =
            body.definitionId ??
            deterministicId([
              'class-award-definition',
              principal.actorPersonId,
              classId,
              body.idempotencyKey,
            ]);
          const versionId = deterministicId([
            'class-award-version',
            principal.actorPersonId,
            classId,
            body.idempotencyKey,
          ]);
          const result = await repository.createAwardDraft(
            sql,
            command,
            classId,
            definitionId,
            versionId,
            body,
            awardTerms(body),
          );
          return {
            definitionId,
            versionId: requireMutationReceipt(result.rows[0]?.id, versionId, {
              exact: true,
            }),
          };
        },
      );
    },

    transitionAwardVersion(
      credential: string,
      classId: string,
      versionId: string,
      state: 'published' | 'retired',
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const command = await requireAwardScope(
            sql,
            principal,
            classId,
            'approve_learning_credential',
          );
          const result = await repository.transitionAwardVersion(
            sql,
            command,
            classId,
            versionId,
            state,
          );
          return {
            versionId: requireMutationReceipt(result.rows[0]?.id, versionId, {
              exact: true,
            }),
            state,
          };
        },
      );
    },

    issueAward(
      credential: string,
      classId: string,
      body: repository.AwardIssueInput,
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const command = await requireAwardScope(
            sql,
            principal,
            classId,
            'issue_learning_credential',
          );
          const issuanceId = deterministicId([
            'class-award-issuance',
            principal.actorPersonId,
            classId,
            body.idempotencyKey,
          ]);
          const result = await repository.issueAward(
            sql,
            command,
            classId,
            issuanceId,
            body,
          );
          return {
            issuanceId: requireMutationReceipt(result.rows[0]?.id, issuanceId, {
              exact: true,
            }),
          };
        },
      );
    },

    revokeAward(
      credential: string,
      classId: string,
      issuanceId: string,
      reason: string,
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const command = await requireAwardScope(
            sql,
            principal,
            classId,
            'revoke_learning_credential',
          );
          const result = await repository.revokeAward(
            sql,
            command,
            classId,
            issuanceId,
            reason,
          );
          return {
            issuanceId: requireMutationReceipt(result.rows[0]?.id, issuanceId, {
              exact: true,
            }),
          };
        },
      );
    },

    deploymentAwardVersions(
      credential: string,
      deploymentId: string,
      query: {
        permission: repository.AwardPermission;
        limit?: number;
        cursor?: string;
      },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const command = await requireDeploymentAwardScope(
            sql,
            principal,
            deploymentId,
            query.permission,
          );
          const result = await repository.deploymentAwardVersions(
            sql,
            command,
            deploymentId,
            query.permission,
            fetchLimit,
            after,
          );
          const pathways = new Set(
            (
              await repository.deploymentPathwayAwardVersions(
                sql,
                command,
                deploymentId,
                query.permission,
              )
            ).rows.map((row) => row.id),
          );
          const page = pageOf(result.rows, limit, (row) => row.version_id);
          return {
            items: page.items.map((row) => ({
              id: row.version_id,
              definitionId: row.definition_id,
              title: row.title,
              kind: row.kind,
              revision: row.revision,
              state: row.state,
              authorId: row.author_id,
              approverId: row.approver_id,
              issuesAutomatically: row.issues_automatically ?? false,
              ...awardVersionTerms(row),
              followsPathway: pathways.has(row.version_id),
              requiredClassIds: row.required_class_ids,
              minimumVerifiedMinutes: row.minimum_minutes,
              namedIssuer: row.named_issuer ?? null,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    deploymentAwardClasses(
      credential: string,
      deploymentId: string,
      query: {
        permission: repository.AwardPermission;
        limit?: number;
        cursor?: string;
      },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const command = await requireDeploymentAwardScope(
            sql,
            principal,
            deploymentId,
            query.permission,
          );
          const result = await repository.deploymentAwardClasses(
            sql,
            command,
            deploymentId,
            query.permission,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.class_id);
          return {
            items: page.items.map((row) => ({
              id: row.class_id,
              title: row.title,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    deploymentAwardEligibleEnrollments(
      credential: string,
      deploymentId: string,
      query: { versionId: string; limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const command = await requireDeploymentAwardScope(
            sql,
            principal,
            deploymentId,
            'issue_learning_credential',
          );
          const result = await repository.deploymentAwardEligibleEnrollments(
            sql,
            command,
            deploymentId,
            query.versionId,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.enrollment_id);
          return {
            items: page.items.map((row) => ({
              id: row.enrollment_id,
              learnerId: row.learner_id,
              learnerName: row.learner_name,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    deploymentAwardIssuances(
      credential: string,
      deploymentId: string,
      query: {
        permission: 'issue_learning_credential' | 'revoke_learning_credential';
        limit?: number;
        cursor?: string;
      },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const command = await requireDeploymentAwardScope(
            sql,
            principal,
            deploymentId,
            query.permission,
          );
          const result = await repository.deploymentAwardIssuances(
            sql,
            command,
            deploymentId,
            query.permission,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.issuance_id);
          const zones = await awardTimeZones(
            sql,
            page.items.map((row) => row.issuance_id),
          );
          return {
            items: page.items.map((row) => ({
              id: row.issuance_id,
              versionId: row.version_id,
              learnerId: row.learner_id,
              learnerName: row.learner_name,
              title: row.title,
              kind: row.kind,
              issuedAt: instant(row.issued_at),
              revokedAt: instant(row.revoked_at),
              timeZone: zones.get(row.issuance_id) ?? null,
              supersedesId: row.supersedes_id,
              replaced: row.replaced,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    createDeploymentAwardDraft(
      credential: string,
      deploymentId: string,
      body: repository.DeploymentAwardDraftInput,
    ) {
      if (
        body.followsPathway
          ? body.requiredClassIds || body.minimumVerifiedMinutes
          : !body.requiredClassIds
      )
        throw new ApiError(
          422,
          'invalid_request',
          'Follow the program pathway, or name the required classes.',
        );
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const command = await requireDeploymentAwardScope(
            sql,
            principal,
            deploymentId,
            'author_learning_credential',
          );
          const definitionId =
            body.definitionId ??
            deterministicId([
              'deployment-award-definition',
              principal.actorPersonId,
              deploymentId,
              body.idempotencyKey,
            ]);
          const versionId = deterministicId([
            'deployment-award-version',
            principal.actorPersonId,
            deploymentId,
            body.idempotencyKey,
          ]);
          const result = await repository.createDeploymentAwardDraft(
            sql,
            command,
            deploymentId,
            definitionId,
            versionId,
            body,
            awardTerms(body),
          );
          return {
            definitionId,
            versionId: requireMutationReceipt(result.rows[0]?.id, versionId, {
              exact: true,
            }),
          };
        },
      );
    },

    transitionDeploymentAwardVersion(
      credential: string,
      deploymentId: string,
      versionId: string,
      state: 'published' | 'retired',
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const command = await requireDeploymentAwardScope(
            sql,
            principal,
            deploymentId,
            'approve_learning_credential',
          );
          const result = await repository.transitionDeploymentAwardVersion(
            sql,
            command,
            deploymentId,
            versionId,
            state,
          );
          return {
            versionId: requireMutationReceipt(result.rows[0]?.id, versionId, {
              exact: true,
            }),
            state,
          };
        },
      );
    },

    issueDeploymentAward(
      credential: string,
      deploymentId: string,
      body: repository.DeploymentAwardIssueInput,
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const command = await requireDeploymentAwardScope(
            sql,
            principal,
            deploymentId,
            'issue_learning_credential',
          );
          const issuanceId = deterministicId([
            'deployment-award-issuance',
            principal.actorPersonId,
            deploymentId,
            body.idempotencyKey,
          ]);
          const result = await repository.issueDeploymentAward(
            sql,
            command,
            deploymentId,
            issuanceId,
            body,
          );
          return {
            issuanceId: requireMutationReceipt(result.rows[0]?.id, issuanceId, {
              exact: true,
            }),
          };
        },
      );
    },

    revokeDeploymentAward(
      credential: string,
      deploymentId: string,
      issuanceId: string,
      reason: string,
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const command = await requireDeploymentAwardScope(
            sql,
            principal,
            deploymentId,
            'revoke_learning_credential',
          );
          const result = await repository.revokeDeploymentAward(
            sql,
            command,
            deploymentId,
            issuanceId,
            reason,
          );
          return {
            issuanceId: requireMutationReceipt(result.rows[0]?.id, issuanceId, {
              exact: true,
            }),
          };
        },
      );
    },

    sourceBackedCredentials(
      credential: string,
      issuerId: string | undefined,
      query: {
        limit?: number;
        cursor?: string;
        operationId?: string;
        learnerId?: string;
      },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const child = await verifiedChild(
            sql,
            principal,
            query.learnerId,
            query.operationId,
            'credentials',
            issuerId,
          );
          const subject = child ?? principal.representedPersonId;
          const dependent = subject !== principal.actorPersonId;
          // People read their own awards from any school; acting for someone
          // else needs that school's context.
          if (
            (child && !issuerId) ||
            (!child &&
              dependent &&
              (principal.workspace.organizationId !== issuerId ||
                principal.workspace.siteScoped ||
                (query.operationId &&
                  !classInWorkspace(principal, {
                    organization_id: issuerId,
                    operation_id: query.operationId,
                  })) ||
                !query.operationId ||
                !principal.workspace.capabilities.includes(
                  'guardian_relationship',
                )))
          ) {
            throw new ApiError(
              403,
              'context_required',
              'Choose an authorized issuer and learner context.',
            );
          }
          const read = (issuer: string | null) =>
            repository.sourceBackedCredentials(
              sql,
              issuer,
              fetchLimit,
              after,
              subject,
              query.operationId ?? null,
            );
          let result = await read(issuerId ?? null);
          // Before credential verification the database needs an issuer named.
          if (
            !issuerId &&
            !result.rows[0] &&
            principal.workspace.organizationId
          )
            result = await read(principal.workspace.organizationId);
          const page = pageOf(result.rows, limit, (row) => row.id);
          const zones = await awardTimeZones(
            sql,
            page.items.map((row) => row.id),
          );
          return {
            items: page.items.map((row) => ({
              id: row.id,
              credentialVersionId: row.credential_version_id,
              personId: row.person_id,
              issuerId: row.issuer_id,
              issuedAt: instant(row.issued_at),
              expiresAt: instant(row.expires_at),
              timeZone: zones.get(row.id) ?? null,
              revokedAt: instant(row.revoked_at),
              supersedesId: row.supersedes_id,
              status: row.status,
              kind: row.award_kind,
              title: row.title,
              classId: row.class_id,
              issuerName: row.issuer_name,
              classTitle: row.class_title,
              recipientName: row.recipient_name,
              deploymentId: row.deployment_id,
              source: row.award_source,
              verifiedMinutes: row.verified_minutes,
              deliveredBy: row.delivered_by ?? null,
              verificationCode: row.verification_code ?? null,
              showsName: row.shows_name ?? false,
              mayChooseName: row.may_choose_name ?? false,
              ...awardStatement(row),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    /** What anyone holding the code may know. Unknown, malformed and never
     * issued codes all get the same answer. */
    async publicCredential(code: string) {
      const row = /^[\w-]{1,100}$/.test(code)
        ? await database.run({ readOnly: true }, async (sql) => {
            const found = (await repository.publicCredential(sql, code))
              .rows[0];
            return (
              found && {
                ...found,
                time_zone: await awardTimeZoneByCode(sql, code),
              }
            );
          })
        : undefined;
      if (!row)
        throw new ApiError(404, 'not_found', 'The resource was not found.');
      return {
        title: row.title,
        kind: row.kind,
        source: row.award_source,
        issuerName: row.issuer_name,
        deliveredBy: row.delivered_by,
        recipientName: row.recipient_name,
        issuedAt: row.issued_at.toISOString(),
        expiresAt: instant(row.expires_at),
        timeZone: row.time_zone,
        status: row.status,
        ...awardStatement(row),
      };
    },

    setCredentialNameChoice(
      credential: string,
      issuanceId: string,
      showsName: boolean,
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.setCredentialNameChoice(
            sql,
            { sessionId: principal.sessionId, digest: principal.digest },
            issuanceId,
            showsName,
          );
          return {
            issuanceId,
            showsName: result.rows[0]?.shows_name ?? false,
          };
        },
      );
    },

    grantLearnerGradebookAccess(
      credential: string,
      path: { organizationId: string; operationId: string },
      body: repository.LearnerGradebookGrantInput,
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requireLearnerGrantScope(principal, path);
          const grantId = deterministicId([
            'learner-gradebook-grant',
            principal.actorPersonId,
            path.operationId,
            body.idempotencyKey,
          ]);
          const result = await repository.grantLearnerGradebookAccess(
            sql,
            scope,
            grantId,
            body,
          );
          requireMutationReceipt(result.rows[0]?.id, grantId, {
            failure: learnerGrantReceiptFailure,
          });
          return { grantId };
        },
      );
    },
    revokeLearnerGradebookAccess(
      credential: string,
      path: { organizationId: string; operationId: string; grantId: string },
      body: { reason: string },
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requireLearnerGrantScope(principal, path);
          const result = await repository.revokeLearnerGradebookAccess(
            sql,
            scope,
            path.grantId,
            body.reason,
          );
          requireMutationReceipt(result.rows[0]?.id, path.grantId, {
            failure: learnerGrantReceiptFailure,
          });
          return { grantId: path.grantId };
        },
      );
    },
    teacherPeriodCheckpoints(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          const result = await repository.teacherPeriodCheckpoints(
            sql,
            principal,
            classId,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.checkpoint_id);
          return {
            items: page.items.map((row) => ({
              id: row.checkpoint_id,
              title: row.title,
              periodTitle: row.period_title,
              windowStart: instant(row.window_start),
              windowEnd: instant(row.window_end),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    teacherPeriodPreview(
      credential: string,
      classId: string,
      checkpointId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          const result = await repository.teacherPeriodPreview(
            sql,
            principal,
            classId,
            checkpointId,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.enrollment_id);
          return {
            items: page.items.map((row) => ({
              id: row.enrollment_id,
              learnerName: row.learner_name,
              policyId: row.policy_id,
              result: row.result,
              blockers: row.blockers.map((item) => ({
                itemId: item.itemId ?? null,
                title: item.title ?? null,
                reason: item.reason,
              })),
              previewToken: row.preview_token,
              priorOutcomeId: row.prior_id,
              state: row.state,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    finalizeTeacherPeriodGrades(
      credential: string,
      classId: string,
      checkpointId: string,
      body: {
        rows: {
          enrollmentId: string;
          previewToken: string;
          reason?: string | null;
        }[];
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          if (
            new Set(body.rows.map((row) => row.enrollmentId)).size !==
            body.rows.length
          ) {
            throw new ApiError(
              422,
              'validation_error',
              'Duplicate learner enrollment.',
            );
          }
          const finalized = [];
          for (const row of [...body.rows].sort((a, b) =>
            a.enrollmentId.localeCompare(b.enrollmentId),
          )) {
            const outcomeId = deterministicId([
              'teacher-period-grade',
              principal.actorPersonId,
              classId,
              checkpointId,
              body.idempotencyKey,
              row.enrollmentId,
            ]);
            const result = await repository.finalizeTeacherPeriodGrade(
              sql,
              principal,
              classId,
              checkpointId,
              row.enrollmentId,
              outcomeId,
              row.previewToken,
              row.reason ?? null,
            );
            requireMutationReceipt(result.rows[0]?.id, outcomeId, {
              exact: true,
            });
            finalized.push({ enrollmentId: row.enrollmentId, outcomeId });
          }
          return { finalized };
        },
        undefined,
        'serializable',
      );
    },
    listLearnerCredentialGrants(
      credential: string,
      path: { organizationId: string; operationId: string },
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const scope = requireLearnerGrantScope(principal, path);
          if (principal.workspace.siteScoped) {
            throw new ApiError(
              403,
              'forbidden',
              'Choose an operation workspace.',
            );
          }
          const result = await repository.listLearnerCredentialGrants(
            sql,
            scope,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.grant_id);
          return {
            items: page.items.map((row) => ({
              id: row.grant_id,
              learnerId: row.learner_id,
              learnerName: row.learner_name,
              granteeId: row.grantee_id,
              granteeName: row.grantee_name,
              classId: row.class_id,
              classTitle: row.class_title,
              permission: row.permission,
              roleAssignmentId: row.role_assignment_id,
              evidenceVersionId: row.evidence_version_id,
              validFrom: instant(row.valid_from),
              validTo: instant(row.valid_to),
              revokedAt: instant(row.revoked_at),
              state: row.state,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    grantLearnerCredentialAccess(
      credential: string,
      path: { organizationId: string; operationId: string },
      body: repository.LearnerCredentialGrantInput,
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requireLearnerGrantScope(principal, path);
          if (principal.workspace.siteScoped)
            throw new ApiError(
              403,
              'forbidden',
              'Choose an operation workspace.',
            );
          const grantId = deterministicId([
            'learner-credential-grant',
            principal.actorPersonId,
            path.operationId,
            body.idempotencyKey,
          ]);
          const result = await repository.grantLearnerCredentialAccess(
            sql,
            scope,
            grantId,
            body,
          );
          requireMutationReceipt(result.rows[0]?.id, grantId, {
            failure: learnerGrantReceiptFailure,
          });
          return { grantId };
        },
      );
    },
    revokeLearnerCredentialAccess(
      credential: string,
      path: { organizationId: string; operationId: string; grantId: string },
      body: { reason: string },
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requireLearnerGrantScope(principal, path);
          if (principal.workspace.siteScoped)
            throw new ApiError(
              403,
              'forbidden',
              'Choose an operation workspace.',
            );
          const result = await repository.revokeLearnerCredentialAccess(
            sql,
            scope,
            path.grantId,
            body.reason,
          );
          requireMutationReceipt(result.rows[0]?.id, path.grantId, {
            failure: learnerGrantReceiptFailure,
          });
          return { grantId: path.grantId };
        },
      );
    },
    async createAssignment(
      credential: string,
      classId: string,
      body: {
        title: string;
        instructions: string;
        dueAt?: string | null;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          const assignmentId = deterministicId([
            'assignment',
            principal.actorPersonId,
            classId,
            body.idempotencyKey,
          ]);
          const revisionId = deterministicId([
            'assignment-revision',
            principal.actorPersonId,
            classId,
            body.idempotencyKey,
          ]);
          const result = await repository.createAssignment(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            classId,
            assignmentId,
            revisionId,
            title: body.title,
            instructions: body.instructions,
            dueAt: body.dueAt ?? null,
          });
          const row = requireMutationRowReceipt(
            result.rows,
            assignmentId,
            (item) => item.id,
          );
          requireMatchingField(
            row.revision_id,
            revisionId,
            new ApiError(
              409,
              'conflict',
              'The assignment revision did not match.',
            ),
          );
          return {
            assignmentId: row.id,
            revisionId: row.revision_id,
            classId,
            title: body.title,
            instructions: body.instructions,
            dueAt: body.dueAt ?? null,
            state: 'draft' as const,
          };
        },
      );
    },

    async updateAssignment(
      credential: string,
      assignmentId: string,
      body: {
        expectedRevision: number;
        title: string;
        instructions: string;
        dueAt?: string | null;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const context = requireVisibleResult(
            (await repository.assignmentContext(sql, assignmentId)).rows,
          );
          await requireTeacherWorkspace(sql, principal, context.class_id);
          const result = await repository.updateAssignment(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            assignmentId,
            expectedRevision: body.expectedRevision,
            title: body.title,
            instructions: body.instructions,
            dueAt: body.dueAt ?? null,
          });
          const row = requireMutationResult(result.rows);
          return {
            assignmentId: row.id,
            revisionId: row.revision_id,
            revision: row.revision,
            title: body.title,
            instructions: body.instructions,
            dueAt: body.dueAt ?? null,
            state: 'draft' as const,
          };
        },
      );
    },

    async publishAssignment(
      credential: string,
      assignmentId: string,
      body: {
        revisionId: string;
        maxPoints: string;
        recipientEnrollmentIds?: string[];
        idempotencyKey: string;
      },
    ) {
      if (!POINTS.test(body.maxPoints)) {
        throw new ApiError(
          400,
          'invalid_request',
          'The request could not be validated.',
          { fields: { maxPoints: ['must be a decimal string'] } },
        );
      }
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const context = requireVisibleResult(
            (await repository.assignmentContext(sql, assignmentId)).rows,
          );
          requireMatchingField(
            context.revision_id,
            body.revisionId,
            new ApiError(404, 'not_found', 'The resource was not found.'),
          );
          await requireTeacherWorkspace(sql, principal, context.class_id);
          const enrollmentIds =
            body.recipientEnrollmentIds ??
            (await repository.classEnrollments(sql, context.class_id)).rows.map(
              (row) => row.id,
            );
          if (enrollmentIds.length === 0) {
            throw new ApiError(
              422,
              'invalid_precondition',
              'The assignment requires at least one recipient.',
            );
          }
          const gradebookItemId = deterministicId([
            'gradebook-item',
            assignmentId,
            body.idempotencyKey,
          ]);
          const recipients = [...new Set(enrollmentIds)].map(
            (classEnrollmentId) => ({
              recipientId: deterministicId([
                'assignment-recipient',
                assignmentId,
                body.revisionId,
                classEnrollmentId,
              ]),
              classEnrollmentId,
              evaluationId: deterministicId([
                'assignment-evaluation',
                gradebookItemId,
                classEnrollmentId,
              ]),
            }),
          );
          await repository.publishAssignment(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            assignmentId,
            revisionId: body.revisionId,
            gradebookItemId,
            maxPoints: body.maxPoints,
            recipients,
          });
          // Without a chosen list the work is for the whole class, and so for
          // learners who join while it is still open.
          if (!body.recipientEnrollmentIds) {
            await sql.query(
              'SELECT becomuna_auth.set_assignment_for_everyone($1, $2, $3, true)',
              [principal.sessionId, principal.digest, assignmentId],
            );
          }
          await applyPlannedGrading(sql, principal, context.class_id, {
            assignmentId,
          });
          return {
            assignmentId,
            revisionId: body.revisionId,
            gradebookItemId,
            recipientCount: recipients.length,
            state: 'published' as const,
          };
        },
      );
    },

    curriculum(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const access = await repository.classAccess(sql, classId);
        if (!access.rows[0]?.as_learner && !access.rows[0]?.as_teacher) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        const rows = await repository.curriculum(
          sql,
          classId,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (row) => row.activity_id);
        return {
          items: page.items.map((row) => ({
            activityId: row.activity_id,
            lessonId: row.lesson_id,
            lessonTitle: row.lesson_title,
            unitId: row.unit_id,
            unitTitle: row.unit_title,
            title: row.activity_title,
            kind: row.kind,
            configuration: row.configuration,
            lessonPosition: row.lesson_position,
            activityPosition: row.activity_position,
            completedAt: instant(row.completed_at),
            assetIds: row.asset_ids,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },

    progress(credential: string, classId: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const row = requireVisibleResult(
          (await repository.learningProgress(sql, classId)).rows,
        );
        return {
          classEnrollmentId: row.class_enrollment_id,
          completedActivityCount: row.completed_activity_count,
          activityCount: row.activity_count,
          activeStudySeconds: row.active_study_seconds,
          verifiedLearningMinutes: numericText(row.verified_learning_minutes),
        };
      });
    },

    notes(
      credential: string,
      classId: string,
      query: { lessonId?: string; limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.notes(
          sql,
          classId,
          query.lessonId ?? null,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (row) => row.note_id);
        return {
          items: page.items.map((row) => ({
            id: row.note_id,
            lessonId: row.lesson_id,
            body: row.body,
            revision: row.revision,
            updatedAt: instant(row.updated_at),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },

    saveNote(
      credential: string,
      enrollmentId: string,
      lessonId: string,
      body: { expectedRevision: number; body: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const noteId = deterministicId([
            'lesson-note',
            principal.actorPersonId,
            enrollmentId,
            lessonId,
          ]);
          const result = await repository.saveNote(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            enrollmentId,
            lessonId,
            noteId,
            expectedRevision: body.expectedRevision,
            body: body.body,
          });
          const row = requireMutationResult(result.rows);
          return {
            id: row.id,
            lessonId,
            body: body.body,
            revision: row.revision,
          };
        },
      );
    },

    completeActivity(
      credential: string,
      studyId: string,
      activityId: string,
      body: { idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const completionId = deterministicId([
            'activity-completion',
            principal.actorPersonId,
            studyId,
            activityId,
            body.idempotencyKey,
          ]);
          const result = await repository.completeActivity(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            studyId,
            activityId,
            completionId,
          });
          requireMutationReceipt(result.rows[0]?.id, completionId);
          return {
            completionId,
            studyId,
            activityId,
            state: 'completed' as const,
          };
        },
      );
    },

    assignments(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const access = await repository.classAccess(sql, classId);
        if (!access.rows[0]?.as_learner) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        const rows = await repository.assignments(
          sql,
          classId,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (row) => row.id);
        return {
          items: page.items.map((row) => ({
            id: row.id,
            assignmentId: row.assignment_id,
            title: row.title,
            revisionId: row.revision_id,
            instructions: instructionsText(row.instructions),
            dueAt: instant(row.due_at),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },

    async submit(
      credential: string,
      assignmentId: string,
      body: {
        response: Record<string, unknown>;
        idempotencyKey: string;
        uploadIds?: string[];
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const recipient = await findRecipient(sql, assignmentId);
          if (!recipient) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const submissionId = deterministicId([
            'submission',
            principal.actorPersonId,
            recipient.id,
            body.idempotencyKey,
          ]);
          const revisionId = deterministicId([
            'submission-revision',
            principal.actorPersonId,
            recipient.id,
            body.idempotencyKey,
          ]);
          await repository.submit(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            recipientId: recipient.id,
            submissionId,
            revisionId,
            response: body.response,
            uploadIds: body.uploadIds ?? [],
          });
          return {
            submissionId,
            revisionId,
            recipientId: recipient.id,
            assignmentId,
            state: 'submitted',
          };
        },
      );
    },

    mySubmissions(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const scope = await classScope(sql, classId);
          if (
            !scope?.as_learner ||
            !classInWorkspace(principal, scope) ||
            principal.grantKind !== 'self' ||
            principal.representedPersonId !== principal.actorPersonId
          ) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const rows = await repository.mySubmissions(
            sql,
            classId,
            fetchLimit,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.submission_id);
          return {
            items: page.items.map((row) => ({
              id: row.submission_id,
              revisionId: row.revision_id,
              assignmentId: row.assignment_id,
              state: row.state,
              revision: row.revision,
              submittedAt: instant(row.submitted_at),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    staffAssignments(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          const rows = await repository.staffAssignments(
            sql,
            classId,
            fetchLimit,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.assignment_id);
          const scope = requireFound(await classScope(sql, classId));
          const files = (
            await repository.staffAssignmentFiles(
              sql,
              classId,
              page.items.map((row) => row.assignment_id),
            )
          ).rows;
          const names = await assignmentFileNames(
            sql,
            principal,
            classId,
            page.items.map((row) => row.assignment_id),
          );
          return {
            items: page.items.map((row) => ({
              assignmentId: row.assignment_id,
              title: row.title,
              state: row.state,
              revisionId: row.revision_id,
              revision: row.revision,
              instructions: row.instructions,
              dueAt: instant(row.due_at),
              itemId: row.item_id,
              maxPoints:
                row.max_points === null ? null : numericText(row.max_points),
              forEveryone: row.for_everyone,
              operationId: scope.operation_id,
              files: files
                .filter((file) => file.assignment_id === row.assignment_id)
                .map((file) => ({
                  assetId: file.asset_id,
                  contentType: file.content_type,
                  size: file.byte_size,
                  fileName: names.get(file.asset_id) ?? null,
                  own: file.own,
                })),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    staffGradebook(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          const rows = await repository.staffGradebook(
            sql,
            classId,
            fetchLimit,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.evaluation_id);
          return {
            items: page.items.map((row) => ({
              id: row.evaluation_id,
              itemId: row.item_id,
              title: row.title,
              maxPoints:
                row.max_points === null ? null : numericText(row.max_points),
              learnerPersonId: row.learner_person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              revisionId: row.revision_id,
              revision: row.revision,
              points: row.points === null ? null : numericText(row.points),
              feedback: row.feedback,
              disposition: row.disposition,
              state: row.state,
              releasedAt: instant(row.released_at),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    submissions(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          const rows = await repository.submissions(
            sql,
            classId,
            fetchLimit,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.submission_id);
          return {
            items: page.items.map((row) => ({
              id: row.submission_id,
              revisionId: row.revision_id,
              recipientId: row.recipient_id,
              assignmentId: row.assignment_id,
              evaluationId: row.evaluation_id,
              learnerPersonId: row.learner_person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              state: row.state,
              revision: row.revision,
              expectedHead: row.expected_head,
              points: row.points === null ? null : numericText(row.points),
              feedback: row.feedback,
              releasedAt: instant(row.released_at),
              assignmentTitle: row.assignment_title ?? '',
              responseText:
                row.response == null
                  ? null
                  : typeof row.response === 'object' &&
                      'text' in row.response &&
                      typeof row.response.text === 'string'
                    ? row.response.text
                    : instructionsText(row.response),
              submittedAt: instant(row.submitted_at ?? null),
              releasableGradeRevisionId:
                row.releasable_grade_revision_id ?? null,
              attachments: (row.attachments ?? []).map((file) => ({
                assetId: file.assetId,
                contentType: file.contentType,
                fileName: file.fileName ?? null,
              })),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    async grade(
      credential: string,
      submissionId: string,
      body: {
        points: string;
        feedback: string;
        reason?: string;
        rubricScores?: RubricScore[];
        expectedHead: number;
        idempotencyKey: string;
      },
    ) {
      if (!POINTS.test(body.points)) {
        throw new ApiError(
          400,
          'invalid_request',
          'The request could not be validated.',
          {
            fields: { points: ['must be a decimal string'] },
          },
        );
      }
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const match = await findTeacherSubmission(sql, submissionId);
          const found = match?.row;
          if (!found?.evaluation_id || !match) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const classId = match.classId;
          await requireTeacherWorkspace(sql, principal, classId);
          const revisionId = deterministicId([
            'grade',
            principal.actorPersonId,
            submissionId,
            body.idempotencyKey,
          ]);
          await repository.grade(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            evaluationId: found.evaluation_id,
            submissionRevisionId: found.revision_id,
            revisionId,
            expectedHead: body.expectedHead,
            points: body.points,
            feedback: body.feedback,
            reason: body.reason ?? null,
          });
          if (body.rubricScores)
            await recordRubricScores(
              sql,
              principal,
              revisionId,
              body.rubricScores,
            );
          const current =
            (await findTeacherSubmissionInClass(sql, classId, submissionId)) ??
            found;
          return {
            revisionId,
            evaluationId: found.evaluation_id,
            submissionRevisionId: found.revision_id,
            points: body.points,
            feedback: body.feedback,
            state: 'finalized',
            releasedAt: instant(current.released_at),
            expectedHead: body.expectedHead + 1,
          };
        },
      );
    },

    staffOutstandingWork(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          const rows = await repository.staffOutstandingWork(
            sql,
            classId,
            fetchLimit,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.evaluation_id);
          return {
            items: page.items.map((row) => ({
              evaluationId: row.evaluation_id,
              title: row.title,
              learnerPersonId: row.learner_person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              dueAt: instant(row.due_at),
              expectedHead: row.expected_head,
              recordedMissing: row.disposition === 'missing',
              releasedAt: instant(row.released_at),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    /** Records and releases missing work; the grade producer notifies. */
    async recordMissingWork(
      credential: string,
      classId: string,
      evaluationId: string,
      body: { expectedHead: number; reason?: string; idempotencyKey: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          const revisionId = deterministicId([
            'missing-work',
            principal.actorPersonId,
            evaluationId,
            body.idempotencyKey,
          ]);
          await repository.recordMissingWork(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            evaluationId,
            revisionId,
            expectedHead: body.expectedHead,
            reason: body.reason ?? null,
          });
          return {
            revisionId,
            evaluationId,
            disposition: 'missing',
            state: 'released',
            expectedHead: body.expectedHead + 1,
          };
        },
      );
    },

    /** Returns submitted work, or accepts work that was never submitted. */
    reopenAssignedWork(
      credential: string,
      classId: string,
      evaluationId: string,
      body: {
        submissionId?: string;
        note: string;
        submitBy: string;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          const reopeningId = deterministicId([
            'work-reopening',
            principal.actorPersonId,
            evaluationId,
            body.idempotencyKey,
          ]);
          await repository.reopenAssignedWork(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            classId,
            evaluationId,
            reopeningId,
            submissionId: body.submissionId ?? null,
            note: body.note,
            submitBy: body.submitBy,
          });
          return {
            reopeningId,
            evaluationId,
            submissionId: body.submissionId ?? null,
            submitBy: body.submitBy,
          };
        },
      );
    },

    myAssignmentWork(credential: string, assignmentId: string) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const work = await repository.myAssignmentWork(sql, assignmentId);
          const files = (await repository.mySubmittedFiles(sql, assignmentId))
            .rows;
          const names = files.length
            ? await assignmentFileNames(sql, principal, null, [assignmentId])
            : undefined;
          const reopening = (
            await repository.myAssignmentReopening(sql, assignmentId)
          ).rows[0];
          return {
            operationId:
              (await repository.myAssignmentOperation(sql, assignmentId))
                .rows[0]?.operation_id ?? null,
            items: work.rows.map((row) => ({
              submissionId: row.submission_id,
              attempt: row.attempt_no,
              state: row.state,
              submittedAt: instant(row.submitted_at),
              text:
                typeof row.response === 'object' &&
                row.response !== null &&
                'text' in row.response &&
                typeof row.response.text === 'string'
                  ? row.response.text
                  : null,
              returnNote: row.return_note,
              returnedAt: instant(row.returned_at),
              files: files
                .filter((file) => file.submission_id === row.submission_id)
                .map((file) => ({
                  operationId: file.operation_id,
                  assetId: file.asset_id,
                  contentType: file.content_type,
                  size: file.byte_size,
                  fileName: names?.get(file.asset_id) ?? null,
                })),
            })),
            reopening: reopening
              ? {
                  note: reopening.note,
                  submitBy: instant(reopening.submit_by),
                  open: reopening.open,
                }
              : null,
          };
        },
      );
    },

    missingWorkRule(credential: string, classId: string) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          return missingWorkRuleView(
            (await repository.missingWorkRule(sql, classId)).rows[0],
          );
        },
      );
    },

    setMissingWorkRule(
      credential: string,
      classId: string,
      body: { active: boolean; afterHours: number },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          await repository.setMissingWorkRule(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            classId,
            active: body.active,
            afterHours: body.afterHours,
          });
          return missingWorkRuleView(
            (await repository.missingWorkRule(sql, classId)).rows[0],
          );
        },
      );
    },

    learnerClassAssignments(
      credential: string,
      learnerId: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.learnerClassAssignments(
          sql,
          learnerId,
          classId,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (row) => row.assignment_id);
        return {
          items: page.items.map((row) => ({
            assignmentId: row.assignment_id,
            title: row.title,
            instructions: row.instructions,
            dueAt: instant(row.due_at),
            status: row.status,
            submittedAt: instant(row.submitted_at),
            submitBy: instant(row.submit_by),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },

    async release(credential: string, revisionId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          await repository.release(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            revisionId,
          });
          return { revisionId, state: 'released' };
        },
      );
    },

    startStudy(
      credential: string,
      enrollmentId: string,
      body: { clientId: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const studyId = deterministicId([
            'learner-study',
            principal.actorPersonId,
            enrollmentId,
            body.idempotencyKey,
          ]);
          const result = await repository.startStudy(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            enrollmentId,
            studyId,
            clientId: body.clientId,
          });
          requireMutationReceipt(result.rows[0]?.id, studyId);
          return { studyId };
        },
      );
    },

    recordStudyActivity(
      credential: string,
      studyId: string,
      body: {
        activityId: string;
        eventKey: string;
        kind: string;
        occurredAt: string;
        payload: Record<string, unknown>;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const eventId = deterministicId([
            'learner-study-event',
            principal.actorPersonId,
            studyId,
            body.eventKey,
          ]);
          const result = await repository.recordStudyActivity(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            studyId,
            eventId,
            ...body,
          });
          const persistedEventId = requireMutationReceipt(
            result.rows[0]?.id,
            eventId,
          );
          return { studyId, eventId: persistedEventId };
        },
      );
    },

    endStudy(credential: string, studyId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.endStudy(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            studyId,
          });
          requireMutationReceipt(result.rows[0]?.id, studyId);
          return { studyId, state: 'ended' as const };
        },
      );
    },

    myOpenAssessments(credential: string, classId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => ({
          items: (await repository.myOpenAssessments(sql, classId)).rows.map(
            (row) => ({
              administrationId: row.administration_id,
              title: row.title,
              purpose: row.purpose,
              opensAt: row.opens_at.toISOString(),
              closesAt: row.closes_at?.toISOString() ?? null,
              accessGrantId: row.access_grant_id,
              classEnrollmentId: row.class_enrollment_id,
              attemptId: row.attempt_id,
            }),
          ),
          nextCursor: null,
        }),
      );
    },

    assessmentItems(
      credential: string,
      attemptId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const rows = await repository.assessmentItems(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            attemptId,
            limit: fetchLimit,
            after,
          });
          const page = pageOf(rows.rows, limit, (row) => row.item_id);
          return {
            items: page.items.map((row) => ({
              itemId: row.item_id,
              position: row.position,
              maxPoints: numericText(row.max_points),
              prompt: row.prompt,
              responseRevision: row.response_revision,
              response: row.response,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    scoringResponses(
      credential: string,
      scoringAssignmentId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.scoringResponses(
          sql,
          scoringAssignmentId,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (row) => row.response_id);
        const results = new Map(
          (
            await repository.scoredAttemptResults(sql, scoringAssignmentId, [
              ...new Set(page.items.map((row) => row.attempt_id)),
            ])
          ).map((row) => [
            row.attempt_id,
            {
              revision: row.revision,
              points: numericText(row.points),
              maxPoints: numericText(row.max_points),
              step: row.step,
              returnReason: row.reason,
              scoresChanged: row.scores_changed,
            },
          ]),
        );
        return {
          items: page.items.map((row) => ({
            attemptResult: results.get(row.attempt_id) ?? null,
            responseId: row.response_id,
            attemptId: row.attempt_id,
            attemptItemId: row.attempt_item_id,
            responseRevision: row.response_revision,
            response: row.response,
            itemVersionId: row.item_version_id,
            itemPosition: row.item_position,
            maxPoints: numericText(row.max_points),
            prompt: row.prompt,
            scoringKey: row.scoring_key,
            scoreRevision: row.score_revision,
            points: row.points === null ? null : numericText(row.points),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },

    async scoreAssessmentResponse(
      credential: string,
      responseId: string,
      body: {
        scoringAssignmentId: string;
        expectedRevision: number;
        points: string;
        idempotencyKey: string;
      },
    ) {
      if (!POINTS.test(body.points)) {
        throw new ApiError(
          400,
          'invalid_request',
          'The request could not be validated.',
          { fields: { points: ['must be a decimal string'] } },
        );
      }
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scoreId = deterministicId([
            'assessment-item-score',
            principal.actorPersonId,
            responseId,
            body.idempotencyKey,
          ]);
          const row = requireMutationRowReceipt(
            (
              await repository.scoreAssessmentResponse(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                scoringAssignmentId: body.scoringAssignmentId,
                responseId,
                scoreId,
                expectedRevision: body.expectedRevision,
                points: body.points,
              })
            ).rows,
            scoreId,
            (item) => item.id,
          );
          return {
            scoreId: row.id,
            responseId,
            revision: row.revision,
            points: body.points,
          };
        },
      );
    },

    /** Scores answers with a clear key; repeating it scores only what is new. */
    scoreKeyedResponses(credential: string, scoringAssignmentId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) =>
          requireMutationResult(
            (
              await repository.scoreKeyedResponses(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                scoringAssignmentId,
              })
            ).rows,
          ),
      );
    },

    async finalizeAssessment(
      credential: string,
      attemptId: string,
      body: { expectedRevision: number; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const resultId = deterministicId([
            'assessment-result',
            principal.actorPersonId,
            attemptId,
            body.idempotencyKey,
          ]);
          const row = requireMutationRowReceipt(
            (
              await repository.finalizeAssessment(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                attemptId,
                resultId,
                expectedRevision: body.expectedRevision,
              })
            ).rows,
            resultId,
            (item) => item.id,
          );
          return {
            resultId: row.id,
            attemptId,
            revision: row.revision,
            points: numericText(row.points),
            maxPoints: numericText(row.max_points),
            state: 'finalized' as const,
          };
        },
      );
    },

    async reviewAssessment(
      credential: string,
      resultId: string,
      body: {
        roleAssignmentId: string;
        decision: 'accepted' | 'returned' | 'rejected';
        reason?: string;
        evidenceId?: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const reviewId = deterministicId([
            'assessment-review',
            principal.actorPersonId,
            resultId,
            body.idempotencyKey,
          ]);
          requireMutationRowReceipt(
            (
              await repository.reviewAssessment(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                resultId,
                reviewId,
                roleAssignmentId: body.roleAssignmentId,
                decision: body.decision,
                reason: body.reason ?? null,
                evidenceId: body.evidenceId ?? null,
              })
            ).rows,
            reviewId,
            (item) => item.id,
          );
          return {
            reviewId,
            resultId,
            decision: body.decision,
          };
        },
      );
    },

    async adoptAssessment(
      credential: string,
      resultId: string,
      body: {
        reviewId: string;
        expectedHead: number;
        feedback?: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const context = (
            await repository.assessmentResultContext(sql, resultId)
          ).rows[0];
          if (!context) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          await requireTeacherWorkspace(sql, principal, context.class_id);
          const gradebookItemId = deterministicId([
            'assessment-gradebook-item',
            context.administration_id,
          ]);
          const evaluationId = deterministicId([
            'assessment-evaluation',
            context.administration_id,
            context.class_enrollment_id,
          ]);
          const revisionId = deterministicId([
            'assessment-grade-revision',
            principal.actorPersonId,
            resultId,
            body.reviewId,
            body.idempotencyKey,
          ]);
          // A result that is already there answers with the grade it has.
          const row = requireMutationResult(
            (
              await repository.adoptAssessment(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                resultId,
                reviewId: body.reviewId,
                gradebookItemId,
                evaluationId,
                revisionId,
                expectedHead: body.expectedHead,
                feedback: body.feedback ?? null,
              })
            ).rows,
          );
          return {
            resultId,
            reviewId: body.reviewId,
            gradebookItemId,
            evaluationId: row.evaluation_id,
            revisionId: row.revision_id,
            revision: row.revision,
            state: 'finalized' as const,
          };
        },
      );
    },

    authorAssessmentItem(
      credential: string,
      bankId: string,
      body: {
        kind: string;
        prompt: Record<string, unknown>;
        maxPoints: string;
        scoringKey: Record<string, unknown>;
        idempotencyKey: string;
      },
    ) {
      if (!POINTS.test(body.maxPoints)) {
        throw new ApiError(
          400,
          'invalid_request',
          'The request could not be validated.',
          { fields: { maxPoints: ['must be a decimal string'] } },
        );
      }
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const itemId = deterministicId([
            'assessment-item',
            principal.actorPersonId,
            bankId,
            body.idempotencyKey,
          ]);
          const versionId = deterministicId([
            'assessment-item-version',
            principal.actorPersonId,
            bankId,
            body.idempotencyKey,
          ]);
          const keyId = deterministicId([
            'assessment-item-key',
            principal.actorPersonId,
            bankId,
            body.idempotencyKey,
          ]);
          const row = requireMutationRowReceipt(
            (
              await repository.authorAssessmentItem(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                bankId,
                itemId,
                versionId,
                keyId,
                kind: body.kind,
                prompt: body.prompt,
                maxPoints: body.maxPoints,
                scoringKey: body.scoringKey,
              })
            ).rows,
            versionId,
            (item) => item.version_id,
          );
          return {
            itemId: row.item_id,
            versionId: row.version_id,
            state: 'draft' as const,
          };
        },
      );
    },

    publishAssessmentItem(credential: string, versionId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireMutationRowReceipt(
            (
              await repository.publishAssessmentItem(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                versionId,
              })
            ).rows,
            versionId,
            (item) => item.id,
          );
          return { versionId, state: 'published' as const };
        },
      );
    },

    authorAssessmentForm(
      credential: string,
      body: {
        ownerId: string;
        title: string;
        configuration: Record<string, unknown>;
        itemVersionIds: string[];
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const assessmentId = deterministicId([
            'assessment',
            principal.actorPersonId,
            body.ownerId,
            body.idempotencyKey,
          ]);
          const versionId = deterministicId([
            'assessment-version',
            principal.actorPersonId,
            body.ownerId,
            body.idempotencyKey,
          ]);
          const items = body.itemVersionIds.map((itemVersionId, index) => ({
            versionItemId: deterministicId([
              'assessment-version-item',
              versionId,
              itemVersionId,
              String(index + 1),
            ]),
            itemVersionId,
            position: index + 1,
          }));
          const row = requireMutationRowReceipt(
            (
              await repository.authorAssessmentForm(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                ownerId: body.ownerId,
                assessmentId,
                versionId,
                title: body.title,
                configuration: body.configuration,
                items,
              })
            ).rows,
            versionId,
            (item) => item.version_id,
          );
          return {
            assessmentId: row.assessment_id,
            versionId: row.version_id,
            state: 'draft' as const,
          };
        },
      );
    },

    publishAssessmentForm(credential: string, versionId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireMutationRowReceipt(
            (
              await repository.publishAssessmentForm(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                versionId,
              })
            ).rows,
            versionId,
            (item) => item.id,
          );
          return { versionId, state: 'published' as const };
        },
      );
    },

    createAssessmentAdministration(
      credential: string,
      classId: string,
      body: {
        assessmentVersionId: string;
        opensAt: string;
        closesAt?: string;
        purpose: 'formative' | 'assessed';
        requiresAccessGrant: boolean;
        requiresResultReview: boolean;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          const administrationId = deterministicId([
            'assessment-administration',
            principal.actorPersonId,
            classId,
            body.assessmentVersionId,
            body.idempotencyKey,
          ]);
          requireMutationRowReceipt(
            (
              await repository.createAssessmentAdministration(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                classId,
                versionId: body.assessmentVersionId,
                administrationId,
                opensAt: body.opensAt,
                closesAt: body.closesAt ?? null,
                purpose: body.purpose,
                requiresGrant: body.requiresAccessGrant,
                requiresReview: body.requiresResultReview,
              })
            ).rows,
            administrationId,
            (item) => item.id,
          );
          return {
            administrationId,
            classId,
            assessmentVersionId: body.assessmentVersionId,
            state: 'draft' as const,
          };
        },
      );
    },

    openAssessmentAdministration(credential: string, administrationId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const context = requireVisibleResult(
            (
              await repository.assessmentAdministrationContext(
                sql,
                administrationId,
              )
            ).rows,
          );
          await requireTeacherWorkspace(sql, principal, context.class_id);
          requireMutationRowReceipt(
            (
              await repository.openAssessmentAdministration(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                administrationId,
              })
            ).rows,
            administrationId,
            (item) => item.id,
          );
          await applyPlannedGrading(sql, principal, context.class_id, {
            administrationId,
          });
          return { administrationId, state: 'open' as const };
        },
      );
    },

    classRoleCandidates(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          const result = await repository.classRoleCandidates(
            sql,
            { sessionId: principal.sessionId, digest: principal.digest },
            classId,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.assignment_id);
          return {
            items: page.items.map((row) => ({
              assignmentId: row.assignment_id,
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              roleCode: row.role_code,
              scopeKind: row.scope_kind,
              scopeId: row.scope_id,
              state: row.state,
              validFrom: instant(row.valid_from),
              validTo: instant(row.valid_to),
              revokedAt: instant(row.revoked_at),
              classStaffRole: row.class_staff_role,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    appointAssessmentScorer(
      credential: string,
      administrationId: string,
      body: {
        scorerId: string;
        roleAssignmentId: string;
        validFrom: string;
        validTo?: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const context = requireVisibleResult(
            (
              await repository.assessmentAdministrationContext(
                sql,
                administrationId,
              )
            ).rows,
          );
          await requireTeacherWorkspace(sql, principal, context.class_id);
          const appointmentId = deterministicId([
            'assessment-scoring-assignment',
            principal.actorPersonId,
            administrationId,
            body.scorerId,
            body.idempotencyKey,
          ]);
          requireMutationRowReceipt(
            (
              await repository.appointAssessmentScorer(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                administrationId,
                appointmentId,
                scorerId: body.scorerId,
                roleAssignmentId: body.roleAssignmentId,
                validFrom: body.validFrom,
                validTo: body.validTo ?? null,
              })
            ).rows,
            appointmentId,
            (item) => item.id,
          );
          return {
            scoringAssignmentId: appointmentId,
            administrationId,
            scorerId: body.scorerId,
            roleAssignmentId: body.roleAssignmentId,
          };
        },
      );
    },

    grantAssessmentAccess(
      credential: string,
      administrationId: string,
      body: {
        enrollmentId: string;
        validFrom: string;
        validTo: string;
        evidenceId?: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const context = (
            await repository.assessmentAdministrationContext(
              sql,
              administrationId,
            )
          ).rows[0];
          if (!context) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          await requireTeacherWorkspace(sql, principal, context.class_id);
          const grantId = deterministicId([
            'assessment-access-grant',
            principal.actorPersonId,
            administrationId,
            body.enrollmentId,
            body.idempotencyKey,
          ]);
          requireMutationRowReceipt(
            (
              await repository.grantAssessmentAccess(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                administrationId,
                grantId,
                enrollmentId: body.enrollmentId,
                validFrom: body.validFrom,
                validTo: body.validTo,
                evidenceId: body.evidenceId ?? null,
              })
            ).rows,
            grantId,
            (item) => item.id,
          );
          return {
            grantId,
            administrationId,
            enrollmentId: body.enrollmentId,
          };
        },
      );
    },

    startAssessment(
      credential: string,
      administrationId: string,
      body: {
        enrollmentId: string;
        grantId?: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const attemptId = deterministicId([
            'fixed-assessment',
            principal.actorPersonId,
            administrationId,
            body.enrollmentId,
            body.idempotencyKey,
          ]);
          const result = await repository.startFixedAssessment(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            administrationId,
            enrollmentId: body.enrollmentId,
            attemptId,
            grantId: body.grantId ?? null,
          });
          const persistedAttemptId = requireMutationReceipt(
            result.rows[0]?.id,
            attemptId,
          );
          return { attemptId: persistedAttemptId };
        },
      );
    },

    saveAssessment(
      credential: string,
      attemptId: string,
      itemId: string,
      body: {
        expectedRevision: number;
        response: Record<string, unknown>;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const responseId = deterministicId([
            'assessment-response',
            principal.actorPersonId,
            attemptId,
            itemId,
            body.idempotencyKey,
          ]);
          const result = await repository.saveAssessmentResponse(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            attemptId,
            itemId,
            responseId,
            expectedRevision: body.expectedRevision,
            response: body.response,
          });
          const persistedResponseId = requireMutationReceipt(
            result.rows[0]?.id,
            responseId,
          );
          return {
            responseId: persistedResponseId,
            attemptId,
            itemId,
          };
        },
      );
    },

    submitAssessment(credential: string, attemptId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.submitFixedAssessment(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            attemptId,
          });
          const persistedAttemptId = requireMutationReceipt(
            result.rows[0]?.id,
            attemptId,
          );
          return { attemptId: persistedAttemptId, state: 'submitted' as const };
        },
      );
    },

    gradebook(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const access = await repository.classAccess(sql, classId);
        if (!access.rows[0]?.as_learner) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        const rows = await repository.gradebook(
          sql,
          classId,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (row) => row.id);
        return {
          items: page.items.map(releasedGradeItem),
          nextCursor: page.nextCursor,
        };
      });
    },

    guardianGradebook(
      credential: string,
      learnerId: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.guardianGradebook(
          sql,
          learnerId,
          classId,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (row) => row.id);
        return {
          items: page.items.map(releasedGradeItem),
          nextCursor: page.nextCursor,
        };
      });
    },
  };
}
