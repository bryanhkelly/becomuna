import type { Database, Sql } from '../../foundation/database.js';
import {
  type Principal,
  classInWorkspace,
  requireCommandAttribution,
  requireTeacherWorkspace,
  requireWorkspaceSelection,
  withPrincipal,
} from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import {
  decodeCursor,
  instant,
  limitOf,
  numericText,
  pageOf,
} from '../../foundation/http.js';
import * as repository from './repository.js';

const POINTS = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,6})?$/;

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
    feedback: row.feedback,
    releasedAt: instant(row.released_at),
  };
}

// Each backing projection is capped at 100 rows. Search every authorized page,
// keeping its own stable cursor rather than treating the first page as exhaustive.
export async function findRecipient(sql: Sql, assignmentId: string) {
  let classAfter: string | null = null;
  do {
    const classes = await repository.learningClasses(sql, classAfter);
    for (const klass of classes.rows) {
      let after: string | null = null;
      do {
        const page = await repository.assignments(sql, klass.id, 100, after);
        const match = page.rows.find(
          (row) => row.assignment_id === assignmentId,
        );
        if (match) return match;
        after = page.rows.length === 100 ? page.rows[99]!.id : null;
      } while (after);
    }
    classAfter =
      classes.rows.length === 100 ? classes.rows[99]!.cursor_id : null;
  } while (classAfter);
  return undefined;
}

export async function findTeacherSubmission(sql: Sql, submissionId: string) {
  let classAfter: string | null = null;
  do {
    const classes = await repository.teachingClasses(sql, classAfter);
    for (const klass of classes.rows) {
      let after: string | null = null;
      do {
        const page = await repository.submissions(sql, klass.id, 100, after);
        const row = page.rows.find(
          (item) => item.submission_id === submissionId,
        );
        if (row) return { row, classId: klass.id };
        after = page.rows.length === 100 ? page.rows[99]!.submission_id : null;
      } while (after);
    }
    classAfter =
      classes.rows.length === 100 ? classes.rows[99]!.cursor_id : null;
  } while (classAfter);
  return undefined;
}

function requireLearnerGrantScope(
  principal: Principal,
  path: { organizationId: string; operationId: string },
) {
  requireCommandAttribution(principal);
  requireWorkspaceSelection(principal);
  if (
    principal.workspace.state !== 'resolved' ||
    !classInWorkspace(principal, {
      organization_id: path.organizationId,
      operation_id: path.operationId,
    }) ||
    !principal.workspace.capabilities.includes('manage_organization')
  ) {
    throw new ApiError(
      403,
      'forbidden',
      'Learner access management is not authorized.',
    );
  }
  return {
    sessionId: principal.sessionId,
    digest: principal.digest,
    ...path,
  };
}

async function requireAwardScope(
  sql: Sql,
  principal: Principal,
  classId: string,
  permission: repository.AwardPermission,
) {
  requireCommandAttribution(principal);
  requireWorkspaceSelection(principal);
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
    principal.workspace.siteId !== null ||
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
  requireCommandAttribution(principal);
  requireWorkspaceSelection(principal);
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
    principal.workspace.siteId !== null ||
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

function awardReceipt(actual: string | undefined, expected: string): string {
  if (actual !== expected) {
    throw new ApiError(500, 'internal_error', 'An unexpected error occurred.');
  }
  return expected;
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
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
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
            limit + 1,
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
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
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
            limit + 1,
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
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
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
            limit + 1,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.issuance_id);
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
      return withPrincipal(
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
          );
          return {
            definitionId,
            versionId: awardReceipt(result.rows[0]?.id, versionId),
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
      return withPrincipal(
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
            versionId: awardReceipt(result.rows[0]?.id, versionId),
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
      return withPrincipal(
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
          return { issuanceId: awardReceipt(result.rows[0]?.id, issuanceId) };
        },
      );
    },

    revokeAward(
      credential: string,
      classId: string,
      issuanceId: string,
      reason: string,
    ) {
      return withPrincipal(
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
          return { issuanceId: awardReceipt(result.rows[0]?.id, issuanceId) };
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
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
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
            limit + 1,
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
              requiredClassIds: row.required_class_ids,
              minimumVerifiedMinutes: row.minimum_minutes,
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
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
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
            limit + 1,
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
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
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
            limit + 1,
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
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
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
            limit + 1,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.issuance_id);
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
      return withPrincipal(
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
          );
          return {
            definitionId,
            versionId: awardReceipt(result.rows[0]?.id, versionId),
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
      return withPrincipal(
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
            versionId: awardReceipt(result.rows[0]?.id, versionId),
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
      return withPrincipal(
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
          return { issuanceId: awardReceipt(result.rows[0]?.id, issuanceId) };
        },
      );
    },

    revokeDeploymentAward(
      credential: string,
      deploymentId: string,
      issuanceId: string,
      reason: string,
    ) {
      return withPrincipal(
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
          return { issuanceId: awardReceipt(result.rows[0]?.id, issuanceId) };
        },
      );
    },

    sourceBackedCredentials(
      credential: string,
      issuerId: string,
      query: { limit?: number; cursor?: string; operationId?: string },
    ) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const dependent =
            principal.representedPersonId !== principal.actorPersonId;
          requireWorkspaceSelection(principal);
          if (
            principal.workspace.organizationId !== issuerId ||
            principal.workspace.siteId ||
            (query.operationId &&
              !classInWorkspace(principal, {
                organization_id: issuerId,
                operation_id: query.operationId,
              })) ||
            (dependent &&
              (!query.operationId ||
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
          const result = await repository.sourceBackedCredentials(
            sql,
            issuerId,
            limit + 1,
            after,
            principal.representedPersonId,
            query.operationId ?? (principal.workspace.operationId || null),
          );
          const page = pageOf(result.rows, limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              credentialVersionId: row.credential_version_id,
              personId: row.person_id,
              issuerId: row.issuer_id,
              issuedAt: instant(row.issued_at),
              expiresAt: instant(row.expires_at),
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
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    grantLearnerGradebookAccess(
      credential: string,
      path: { organizationId: string; operationId: string },
      body: repository.LearnerGradebookGrantInput,
    ) {
      return withPrincipal(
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
          if (result.rows[0]?.id !== grantId) {
            throw new ApiError(
              503,
              'unavailable',
              'Learner grant receipt unavailable.',
            );
          }
          return { grantId };
        },
      );
    },
    revokeLearnerGradebookAccess(
      credential: string,
      path: { organizationId: string; operationId: string; grantId: string },
      body: { reason: string },
    ) {
      return withPrincipal(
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
          if (result.rows[0]?.id !== path.grantId) {
            throw new ApiError(
              503,
              'unavailable',
              'Learner grant receipt unavailable.',
            );
          }
          return { grantId: path.grantId };
        },
      );
    },
    teacherPeriodCheckpoints(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const limit = limitOf(query.limit);
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          await requireTeacherWorkspace(sql, principal, classId);
          const result = await repository.teacherPeriodCheckpoints(
            sql,
            principal,
            classId,
            limit + 1,
            query.cursor ? decodeCursor(query.cursor) : null,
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
      const limit = limitOf(query.limit);
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          await requireTeacherWorkspace(sql, principal, classId);
          const result = await repository.teacherPeriodPreview(
            sql,
            principal,
            classId,
            checkpointId,
            limit + 1,
            query.cursor ? decodeCursor(query.cursor) : null,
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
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
            awardReceipt(result.rows[0]?.id, outcomeId);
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
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const scope = requireLearnerGrantScope(principal, path);
          if (principal.workspace.siteId) {
            throw new ApiError(
              403,
              'forbidden',
              'Choose an operation workspace.',
            );
          }
          const result = await repository.listLearnerCredentialGrants(
            sql,
            scope,
            limit + 1,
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requireLearnerGrantScope(principal, path);
          if (principal.workspace.siteId)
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
          if (result.rows[0]?.id !== grantId) {
            throw new ApiError(
              503,
              'unavailable',
              'Learner grant receipt unavailable.',
            );
          }
          return { grantId };
        },
      );
    },
    revokeLearnerCredentialAccess(
      credential: string,
      path: { organizationId: string; operationId: string; grantId: string },
      body: { reason: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requireLearnerGrantScope(principal, path);
          if (principal.workspace.siteId)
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
          if (result.rows[0]?.id !== path.grantId) {
            throw new ApiError(
              503,
              'unavailable',
              'Learner grant receipt unavailable.',
            );
          }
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
        dueAt?: string;
        idempotencyKey: string;
      },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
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
          const row = result.rows[0];
          if (
            !row ||
            row.id !== assignmentId ||
            row.revision_id !== revisionId
          ) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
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
        dueAt?: string;
      },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const context = (
            await repository.assignmentContext(sql, assignmentId)
          ).rows[0];
          if (!context) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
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
          const row = result.rows[0];
          if (!row) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const context = (
            await repository.assignmentContext(sql, assignmentId)
          ).rows[0];
          if (!context || context.revision_id !== body.revisionId) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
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
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(database, credential, true, async (sql) => {
        const access = await repository.classAccess(sql, classId);
        if (!access.rows[0]?.as_learner && !access.rows[0]?.as_teacher) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        const rows = await repository.curriculum(
          sql,
          classId,
          limit + 1,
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
      return withPrincipal(database, credential, true, async (sql) => {
        const row = (await repository.learningProgress(sql, classId)).rows[0];
        if (!row) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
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
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(database, credential, true, async (sql) => {
        const rows = await repository.notes(
          sql,
          classId,
          query.lessonId ?? null,
          limit + 1,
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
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
          const row = result.rows[0];
          if (!row) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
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
          if (result.rows[0]?.id !== completionId) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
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
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(database, credential, true, async (sql) => {
        const access = await repository.classAccess(sql, classId);
        if (!access.rows[0]?.as_learner) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        const rows = await repository.assignments(
          sql,
          classId,
          limit + 1,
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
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

    submissions(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          const rows = await repository.submissions(
            sql,
            classId,
            limit + 1,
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireWorkspaceSelection(principal);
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
          const current =
            (await findTeacherSubmission(sql, submissionId))?.row ?? found;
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

    async release(credential: string, revisionId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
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
          const id = result.rows[0]?.id;
          if (id !== studyId) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return { studyId: id };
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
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
          const id = result.rows[0]?.id;
          if (id !== eventId) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return { studyId, eventId: id };
        },
      );
    },

    endStudy(credential: string, studyId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const result = await repository.endStudy(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            studyId,
          });
          if (result.rows[0]?.id !== studyId) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return { studyId, state: 'ended' as const };
        },
      );
    },

    assessmentItems(
      credential: string,
      attemptId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const rows = await repository.assessmentItems(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            attemptId,
            limit: limit + 1,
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
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(database, credential, true, async (sql) => {
        const rows = await repository.scoringResponses(
          sql,
          scoringAssignmentId,
          limit + 1,
          after,
        );
        const page = pageOf(rows.rows, limit, (row) => row.response_id);
        return {
          items: page.items.map((row) => ({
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const scoreId = deterministicId([
            'assessment-item-score',
            principal.actorPersonId,
            responseId,
            body.idempotencyKey,
          ]);
          const row = (
            await repository.scoreAssessmentResponse(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              scoringAssignmentId: body.scoringAssignmentId,
              responseId,
              scoreId,
              expectedRevision: body.expectedRevision,
              points: body.points,
            })
          ).rows[0];
          if (!row || row.id !== scoreId) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return {
            scoreId: row.id,
            responseId,
            revision: row.revision,
            points: body.points,
          };
        },
      );
    },

    async finalizeAssessment(
      credential: string,
      attemptId: string,
      body: { expectedRevision: number; idempotencyKey: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const resultId = deterministicId([
            'assessment-result',
            principal.actorPersonId,
            attemptId,
            body.idempotencyKey,
          ]);
          const row = (
            await repository.finalizeAssessment(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              attemptId,
              resultId,
              expectedRevision: body.expectedRevision,
            })
          ).rows[0];
          if (!row || row.id !== resultId) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const reviewId = deterministicId([
            'assessment-review',
            principal.actorPersonId,
            resultId,
            body.idempotencyKey,
          ]);
          const row = (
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
          ).rows[0];
          if (!row || row.id !== reviewId) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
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
          const row = (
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
          ).rows[0];
          if (!row || row.revision_id !== revisionId) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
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
          const row = (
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
          ).rows[0];
          if (!row) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return {
            itemId: row.item_id,
            versionId: row.version_id,
            state: 'draft' as const,
          };
        },
      );
    },

    publishAssessmentItem(credential: string, versionId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const row = (
            await repository.publishAssessmentItem(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              versionId,
            })
          ).rows[0];
          if (!row || row.id !== versionId) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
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
          const row = (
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
          ).rows[0];
          if (!row) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return {
            assessmentId: row.assessment_id,
            versionId: row.version_id,
            state: 'draft' as const,
          };
        },
      );
    },

    publishAssessmentForm(credential: string, versionId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const row = (
            await repository.publishAssessmentForm(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              versionId,
            })
          ).rows[0];
          if (!row || row.id !== versionId) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          await requireTeacherWorkspace(sql, principal, classId);
          const administrationId = deterministicId([
            'assessment-administration',
            principal.actorPersonId,
            classId,
            body.assessmentVersionId,
            body.idempotencyKey,
          ]);
          const row = (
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
          ).rows[0];
          if (!row || row.id !== administrationId) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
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
          const row = (
            await repository.openAssessmentAdministration(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              administrationId,
            })
          ).rows[0];
          if (!row || row.id !== administrationId) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return { administrationId, state: 'open' as const };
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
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
          const appointmentId = deterministicId([
            'assessment-scoring-assignment',
            principal.actorPersonId,
            administrationId,
            body.scorerId,
            body.idempotencyKey,
          ]);
          const row = (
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
          ).rows[0];
          if (!row || row.id !== appointmentId) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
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
          const row = (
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
          ).rows[0];
          if (!row || row.id !== grantId) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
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
          const id = result.rows[0]?.id;
          if (!id) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return { attemptId: id };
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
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
          const id = result.rows[0]?.id;
          if (!id) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return { responseId: id, attemptId, itemId };
        },
      );
    },

    submitAssessment(credential: string, attemptId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const result = await repository.submitFixedAssessment(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            attemptId,
          });
          const id = result.rows[0]?.id;
          if (!id) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return { attemptId: id, state: 'submitted' as const };
        },
      );
    },

    gradebook(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(database, credential, true, async (sql) => {
        const access = await repository.classAccess(sql, classId);
        if (!access.rows[0]?.as_learner) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        const rows = await repository.gradebook(sql, classId, limit + 1, after);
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
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(database, credential, true, async (sql) => {
        const rows = await repository.guardianGradebook(
          sql,
          learnerId,
          classId,
          limit + 1,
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
