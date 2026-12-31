import { verifiedChild } from '../../foundation/child-records.js';
import { gradingSettingsOf } from '../../foundation/grading-settings.js';
import {
  requireOperationWorkspace as requireOperation,
  siteIsPartOfOperation,
  withAttributedPrincipal,
  withSessionPrincipal,
  withSessionSql,
  withWorkspacePrincipal,
  withCommandAttributionBoundary,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import type { Principal } from '../../foundation/context.js';
import {
  ApiError,
  requireMutationIdSet,
  requireMutationReceipt as receipt,
  requireMutationRowReceipt,
  requireMutationRowSet,
  requireVisibleResult,
} from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import { instant, pageOf, pageInput } from '../../foundation/http.js';
import * as repository from './repository.js';
import { projectRestrictedRecords } from './restricted-records.js';
import { commandId } from './command-id.js';

/**
 * Records staff may narrow a read to any learner in their own program. The
 * database still decides which of that learner's records they see.
 */
function readsAsRecordsStaff(
  principal: Principal,
  operationId: string,
): boolean {
  const { workspace } = principal;
  return (
    principal.representedPersonId === principal.actorPersonId &&
    workspace.state === 'resolved' &&
    !siteIsPartOfOperation(workspace) &&
    workspace.operationId === operationId &&
    workspace.operationIds.includes(operationId) &&
    workspace.capabilities.includes('read_academic_record')
  );
}

export function createSisService(database: Database) {
  return {
    createYear(
      credential: string,
      body: {
        operationId: string;
        name: string;
        startsOn: string;
        endsOn: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperation(principal, body.operationId);
          const yearId = commandId(
            principal.actorPersonId,
            'academic-year',
            body.idempotencyKey,
          );
          const result = await repository.createYear(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            yearId,
            operationId: body.operationId,
            name: body.name,
            startsOn: body.startsOn,
            endsOn: body.endsOn,
          });
          receipt(result.rows[0]?.id, yearId);
          return { academicYearId: yearId };
        },
      );
    },
    createTerm(
      credential: string,
      body: {
        academicYearId: string;
        name: string;
        startsOn: string;
        endsOn: string;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const termId = commandId(
            principal.actorPersonId,
            'academic-term',
            body.idempotencyKey,
          );
          const result = await repository.createTerm(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            termId,
            yearId: body.academicYearId,
            name: body.name,
            startsOn: body.startsOn,
            endsOn: body.endsOn,
          });
          receipt(result.rows[0]?.id, termId);
          return {
            academicTermId: termId,
            academicYearId: body.academicYearId,
          };
        },
      );
    },
    createStudent(
      credential: string,
      body: {
        operationId: string;
        personId: string;
        studentNumber: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperation(principal, body.operationId);
          const studentRecordId = commandId(
            principal.actorPersonId,
            'academic-student',
            body.idempotencyKey,
          );
          const result = await repository.createStudent(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            studentRecordId,
            operationId: body.operationId,
            personId: body.personId,
            studentNumber: body.studentNumber,
          });
          receipt(result.rows[0]?.id, studentRecordId);
          return { studentRecordId, status: 'active' as const };
        },
      );
    },
    placeStudent(
      credential: string,
      body: {
        studentRecordId: string;
        enrollmentId: string;
        academicYearId: string;
        gradeLevel: string;
        validFrom: string;
        validTo?: string | null;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const placementId = commandId(
            principal.actorPersonId,
            'academic-placement',
            body.idempotencyKey,
          );
          const result = await repository.placeStudent(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            placementId,
            studentRecordId: body.studentRecordId,
            enrollmentId: body.enrollmentId,
            yearId: body.academicYearId,
            gradeLevel: body.gradeLevel,
            validFrom: body.validFrom,
            validTo: body.validTo ?? null,
          });
          receipt(result.rows[0]?.id, placementId);
          return {
            academicPlacementId: placementId,
            studentRecordId: body.studentRecordId,
          };
        },
      );
    },
    recordAttendance(
      credential: string,
      body: {
        enrollmentId: string;
        attendanceDate: string;
        state: string;
        priorAttendanceId?: string | null;
        presenceIds: string[];
        codeId?: string;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          if (siteIsPartOfOperation(principal.workspace)) {
            throw new ApiError(
              403,
              'forbidden',
              'An operation-wide attendance workspace is required.',
            );
          }
          const attendanceId = commandId(
            principal.actorPersonId,
            'daily-attendance',
            body.idempotencyKey,
          );
          const result = await repository.recordAttendance(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            attendanceId,
            enrollmentId: body.enrollmentId,
            attendanceDate: body.attendanceDate,
            state: body.state,
            priorAttendanceId: body.priorAttendanceId ?? null,
            presenceIds: body.presenceIds,
          });
          receipt(result.rows[0]?.id, attendanceId);
          if (body.codeId)
            await repository.markAttendanceCodes(
              sql,
              principal.sessionId,
              principal.digest,
              [{ attendanceId, codeId: body.codeId }],
            );
          // The persisted receipt projection is promoted with the forward migration.
          return {
            attendanceId,
            state: body.state,
            isCurrent: true as const,
          };
        },
      );
    },
    adoptGrade(
      credential: string,
      body: {
        studentRecordId: string;
        outcomeId: string;
        termId?: string | null;
        priorGradeId?: string | null;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const gradeId = commandId(
            principal.actorPersonId,
            'official-grade',
            body.idempotencyKey,
          );
          const result = await repository.adoptGrade(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            gradeId,
            studentRecordId: body.studentRecordId,
            outcomeId: body.outcomeId,
            termId: body.termId ?? null,
            priorGradeId: body.priorGradeId ?? null,
          });
          receipt(result.rows[0]?.id, gradeId);
          return { officialGradeId: gradeId, isCurrent: true as const };
        },
      );
    },
    awardCredit(
      credential: string,
      body: {
        officialGradeId: string;
        credits: string;
        subject: string;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const awardId = commandId(
            principal.actorPersonId,
            'credit-award',
            body.idempotencyKey,
          );
          const result = await repository.awardCredit(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            awardId,
            gradeId: body.officialGradeId,
            credits: body.credits,
            subject: body.subject,
          });
          receipt(result.rows[0]?.id, awardId);
          return {
            creditAwardId: awardId,
            credits: body.credits,
            officialGradeId: body.officialGradeId,
          };
        },
      );
    },
    issueTranscript(
      credential: string,
      body: {
        studentRecordId: string;
        operationId: string;
        priorIssuanceId?: string | null;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperation(principal, body.operationId);
          const issuanceId = commandId(
            principal.actorPersonId,
            'transcript-issuance',
            body.idempotencyKey,
          );
          const result = await repository.issueTranscript(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            studentRecordId: body.studentRecordId,
            operationId: body.operationId,
            issuanceId,
            priorIssuanceId: body.priorIssuanceId ?? null,
          });
          receipt(result.rows[0]?.id, issuanceId);
          return {
            issuanceId,
            studentRecordId: body.studentRecordId,
            kind: 'transcript' as const,
            supersedesId: body.priorIssuanceId ?? null,
          };
        },
      );
    },
    decideGraduation(
      credential: string,
      body: {
        studentRecordId: string;
        requirementId: string;
        decision: 'approved' | 'denied' | 'deferred';
        priorDecisionId?: string | null;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const decisionId = commandId(
            principal.actorPersonId,
            'graduation-decision',
            body.idempotencyKey,
          );
          const result = await repository.decideGraduation(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            decisionId,
            studentRecordId: body.studentRecordId,
            requirementId: body.requirementId,
            decision: body.decision,
            priorDecisionId: body.priorDecisionId ?? null,
          });
          receipt(result.rows[0]?.id, decisionId);
          return {
            graduationDecisionId: decisionId,
            decision: body.decision,
            isCurrent: true as const,
          };
        },
      );
    },
    students(
      credential: string,
      operationId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperation(principal, operationId);
          const result = await repository.students(
            sql,
            operationId,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              personId: row.person_id,
              institutionId: row.institution_id,
              studentNumber: row.student_number,
              status: row.status,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    attendanceNoticeDays(
      credential: string,
      query: { learnerId?: string; from: string; to: string },
    ) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          if (
            query.learnerId &&
            principal.grantKind !== 'self' &&
            query.learnerId !== principal.representedPersonId
          ) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const rows = await repository.noticeDays(
            sql,
            query.learnerId ?? principal.representedPersonId,
            query.from,
            query.to,
          );
          return {
            items: rows.rows.map((row) => ({
              enrollmentId: row.enrollment_id,
              operationId: row.operation_id,
              operationName: row.operation_name,
              programName: row.program_name,
              attendanceDate: row.attendance_date,
              occurrenceIds: row.occurrence_ids,
            })),
          };
        },
      );
    },
    absenceNotices(
      credential: string,
      query: {
        learnerId?: string;
        operationId?: string;
        limit?: number;
        cursor?: string;
      },
      personal: boolean,
    ) {
      const list = async (sql: Sql, principal: Principal) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const rows = await repository.absenceNotices(
          sql,
          personal ? (query.learnerId ?? principal.representedPersonId) : null,
          query.operationId ?? null,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (row) => row.notice_id);
        return {
          items: page.items.map((row) => ({
            noticeId: row.notice_id,
            enrollmentId: row.enrollment_id,
            learnerId: row.learner_id,
            learnerName: row.learner_name,
            operationId: row.operation_id,
            programName: row.program_name,
            attendanceDate: row.attendance_date,
            reportedBy: row.reported_by,
            reason: row.reason,
            state: row.state,
            resolvedBy: row.resolved_by,
            resolvedAt: instant(row.resolved_at),
            createdAt: row.created_at.toISOString(),
          })),
          nextCursor: page.nextCursor,
        };
      };
      if (!personal) {
        return withCommandAttributionBoundary(
          database,
          credential,
          true,
          async (sql, principal) => {
            if (!query.operationId)
              throw new ApiError(
                400,
                'validation_error',
                'Select an operation.',
              );
            requireOperation(principal, query.operationId);
            if (siteIsPartOfOperation(principal.workspace))
              throw new ApiError(
                403,
                'forbidden',
                'Operation-wide attendance authority is required.',
              );
            return list(sql, principal);
          },
        );
      }
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          if (
            query.learnerId &&
            principal.grantKind !== 'self' &&
            query.learnerId !== principal.representedPersonId
          ) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          return list(sql, principal);
        },
      );
    },
    submitAbsenceNotice(
      credential: string,
      body: {
        enrollmentId: string;
        attendanceDate: string;
        reason: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const noticeId = commandId(
            principal.actorPersonId,
            'absence-notice',
            body.idempotencyKey,
          );
          const result = await repository.submitAbsenceNotice(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            noticeId,
            enrollmentId: body.enrollmentId,
            date: body.attendanceDate,
            reason: body.reason,
          });
          receipt(result.rows[0]?.id, noticeId);
          return { noticeId };
        },
      );
    },
    resolveAbsenceNotice(
      credential: string,
      noticeId: string,
      body: {
        state: 'acknowledged' | 'withdrawn';
        operationId?: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          if (body.state === 'acknowledged') {
            if (!body.operationId)
              throw new ApiError(
                400,
                'validation_error',
                'Select an operation.',
              );
            requireOperation(principal, body.operationId);
            if (siteIsPartOfOperation(principal.workspace))
              throw new ApiError(
                403,
                'forbidden',
                'Operation-wide attendance authority is required.',
              );
          }
          const resolutionId = commandId(
            principal.actorPersonId,
            'absence-notice-resolution',
            body.idempotencyKey,
          );
          const result = await repository.resolveAbsenceNotice(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            noticeId,
            resolutionId,
            state: body.state,
            operationId:
              body.state === 'acknowledged' ? (body.operationId ?? null) : null,
          });
          receipt(result.rows[0]?.id, resolutionId);
          return { noticeId, resolutionId };
        },
      );
    },
    attendancePeriodSummary(
      credential: string,
      query: { operationId: string; from: string; to: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperation(principal, query.operationId);
          if (siteIsPartOfOperation(principal.workspace))
            throw new ApiError(
              403,
              'forbidden',
              'Operation-wide attendance reporting authority is required.',
            );
          const rows = await repository.attendancePeriodSummary(
            sql,
            query.operationId,
            query.from,
            query.to,
          );
          return {
            items: rows.rows.map((row) => ({
              attendanceDate: row.attendance_date,
              expected: row.expected,
              marked: row.marked,
              unmarked: row.unmarked,
              present: row.present,
              late: row.late,
              partial: row.partial,
              absent: row.absent,
              excused: row.excused,
            })),
          };
        },
      );
    },
    submitAttendanceExcuse(
      credential: string,
      attendanceId: string,
      body: { reason: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const requestId = commandId(
            principal.actorPersonId,
            'attendance-excuse',
            body.idempotencyKey,
          );
          const result = await repository.submitAttendanceExcuse(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            attendanceId,
            requestId,
            reason: body.reason,
          });
          receipt(result.rows[0]?.id, requestId);
          return { requestId, decision: 'pending' as const };
        },
      );
    },
    reviewAttendanceExcuse(
      credential: string,
      requestId: string,
      body: {
        operationId: string;
        decision: 'approved' | 'denied';
        reason: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperation(principal, body.operationId);
          if (siteIsPartOfOperation(principal.workspace)) {
            throw new ApiError(
              403,
              'forbidden',
              'An operation-wide attendance workspace is required.',
            );
          }
          const reviewId = commandId(
            principal.actorPersonId,
            'attendance-excuse-review',
            body.idempotencyKey,
          );
          const correctionId =
            body.decision === 'approved'
              ? commandId(
                  principal.actorPersonId,
                  'attendance-excuse-correction',
                  body.idempotencyKey,
                )
              : null;
          const result = await repository.reviewAttendanceExcuse(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            requestId,
            reviewId,
            operationId: body.operationId,
            decision: body.decision,
            reason: body.reason,
            correctionId,
          });
          receipt(result.rows[0]?.id, reviewId);
          return { requestId, reviewId, decision: body.decision, correctionId };
        },
      );
    },
    attendanceExcuses(
      credential: string,
      query: {
        learnerId?: string;
        operationId?: string;
        limit?: number;
        cursor?: string;
      },
      personal: boolean,
    ) {
      const list = async (sql: Sql, principal: Principal) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const rows = await repository.attendanceExcuses(
          sql,
          personal ? (query.learnerId ?? principal.representedPersonId) : null,
          query.operationId ?? null,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (row) => row.request_id);
        return {
          items: page.items.map((row) => ({
            requestId: row.request_id,
            attendanceId: row.attendance_id,
            enrollmentId: row.enrollment_id,
            learnerId: row.learner_id,
            learnerName: row.learner_name,
            operationId: row.operation_id,
            attendanceDate: row.attendance_date,
            requestActorId: row.request_actor_id,
            requestReason: row.request_reason,
            reviewId: row.review_id,
            decision: row.review_decision,
            reviewReason: row.review_reason,
            reviewActorId: row.review_actor_id,
            reviewable: row.reviewable,
            requestedAt: row.requested_at.toISOString(),
            reviewedAt: instant(row.reviewed_at),
          })),
          nextCursor: page.nextCursor,
        };
      };
      if (!personal) {
        return withCommandAttributionBoundary(
          database,
          credential,
          true,
          async (sql, principal) => {
            if (!query.operationId) {
              throw new ApiError(
                400,
                'invalid_request',
                'Select an operation.',
              );
            }
            requireOperation(principal, query.operationId);
            if (siteIsPartOfOperation(principal.workspace)) {
              throw new ApiError(
                403,
                'forbidden',
                'An operation-wide attendance workspace is required.',
              );
            }
            return list(sql, principal);
          },
        );
      }
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          if (
            query.learnerId &&
            principal.grantKind !== 'self' &&
            query.learnerId !== principal.representedPersonId
          ) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          return list(sql, principal);
        },
      );
    },
    personalAttendance(
      credential: string,
      query: {
        learnerId?: string;
        operationId?: string;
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
          if (
            query.learnerId &&
            principal.grantKind !== 'self' &&
            query.learnerId !== principal.representedPersonId
          ) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const result = await repository.personalAttendance(
            sql,
            query.learnerId ?? principal.representedPersonId,
            query.operationId ?? null,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              enrollmentId: row.enrollment_id,
              learnerId: row.learner_id,
              operationId: row.operation_id,
              operationName: row.operation_name,
              attendanceDate: row.attendance_date,
              state: row.state,
              excused: row.excused,
              code: row.code,
              codeName: row.code_name,
              recordedBy: row.recorded_by,
              isCurrent: row.is_current,
              supersedesId: row.supersedes_id,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    expectedAttendance(
      credential: string,
      query: {
        operationId: string;
        date: string;
        limit?: number;
        cursor?: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperation(principal, query.operationId);
          if (
            siteIsPartOfOperation(principal.workspace) ||
            !principal.workspace.capabilities.includes('read_attendance')
          ) {
            throw new ApiError(
              403,
              'forbidden',
              'An authorized operation-wide attendance workspace is required.',
            );
          }
          const { limit, fetchLimit, after } = pageInput(query);
          const rows = await repository.expectedAttendance(
            sql,
            query.operationId,
            query.date,
            fetchLimit,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.enrollment_id);
          return {
            items: page.items.map((row) => ({
              enrollmentId: row.enrollment_id,
              learnerId: row.learner_id,
              givenName: row.given_name,
              familyName: row.family_name,
              deploymentId: row.deployment_id,
              deploymentName: row.deployment_name,
              siteIds: row.site_ids,
              occurrenceIds: row.occurrence_ids,
              attendanceId: row.attendance_id,
              attendanceState: row.attendance_state,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    recordAttendanceBatch(
      credential: string,
      body: {
        operationId: string;
        date: string;
        idempotencyKey: string;
        entries: (Omit<repository.AttendanceBatchEntry, 'attendanceId'> & {
          codeId?: string;
        })[];
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperation(principal, body.operationId);
          if (siteIsPartOfOperation(principal.workspace)) {
            throw new ApiError(
              403,
              'forbidden',
              'An operation-wide attendance workspace is required.',
            );
          }
          const batchId = commandId(
            principal.actorPersonId,
            'daily-attendance-batch',
            body.idempotencyKey,
          );
          const marks: { attendanceId: string; codeId: string }[] = [];
          const entries = body.entries.map(({ codeId, ...entry }) => {
            const attendanceId = deterministicId([
              'daily-attendance-batch-entry',
              batchId,
              entry.enrollmentId,
            ]);
            if (codeId) marks.push({ attendanceId, codeId });
            return { ...entry, attendanceId };
          });
          const rows = await repository.recordAttendanceBatch(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            operationId: body.operationId,
            date: body.date,
            batchId,
            entries,
          });
          const ids = rows.rows[0]?.ids ?? [];
          requireMutationIdSet(
            ids,
            entries.map((entry) => entry.attendanceId),
            new ApiError(
              503,
              'unavailable',
              'Attendance batch receipt unavailable.',
            ),
          );
          if (marks.length)
            await repository.markAttendanceCodes(
              sql,
              principal.sessionId,
              principal.digest,
              marks,
            );
          return {
            batchId,
            items: entries.map((entry) => ({
              enrollmentId: entry.enrollmentId,
              attendanceId: entry.attendanceId,
              state: entry.state,
            })),
          };
        },
      );
    },
    attendanceRecordingRoster(
      credential: string,
      query: {
        operationId: string;
        date: string;
        limit?: number;
        cursor?: string;
      },
      selectedSiteId?: string,
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperation(principal, query.operationId);
          if (
            selectedSiteId ||
            !principal.workspace.capabilities.includes('read_attendance')
          ) {
            throw new ApiError(
              403,
              'forbidden',
              'An authorized operation-wide attendance workspace is required.',
            );
          }
          const { limit, fetchLimit, after } = pageInput(query);
          const rows = await repository.attendanceRecordingRoster(
            sql,
            query.operationId,
            query.date,
            fetchLimit,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.enrollment_id);
          return {
            items: page.items.map((row) => ({
              enrollmentId: row.enrollment_id,
              learnerId: row.learner_id,
              givenName: row.given_name,
              familyName: row.family_name,
              deploymentId: row.deployment_id,
              deploymentName: row.deployment_name,
              attendanceId: row.attendance_id,
              attendanceState: row.attendance_state,
              presenceIds: row.presence_ids,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    attendance(
      credential: string,
      operationId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperation(principal, operationId);
          const result = await repository.attendance(
            sql,
            operationId,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              enrollmentId: row.enrollment_id,
              learnerId: row.learner_id,
              learnerName: row.learner_name,
              attendanceDate: row.attendance_date,
              state: row.state,
              excused: row.excused,
              code: row.code,
              codeName: row.code_name,
              recordedBy: row.recorded_by,
              isCurrent: row.is_current,
              supersedesId: row.supersedes_id,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    classPeriodPolicies(
      credential: string,
      classId: string,
      query: { operationId: string; limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperation(principal, query.operationId);
          if (
            siteIsPartOfOperation(principal.workspace) ||
            (principal.workspace.operationId &&
              principal.workspace.operationId !== query.operationId)
          )
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          const result = await repository.classPeriodPolicies(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: query.operationId,
            },
            classId,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.binding_id);
          return {
            items: page.items.map((row) => ({
              id: row.binding_id,
              policyVersionId: row.policy_version_id,
              name: row.name,
              validFrom: instant(row.valid_from),
              validTo: instant(row.valid_to),
              method: row.method,
              bands: Array.isArray(row.bands)
                ? row.bands
                    .filter(
                      (
                        band: unknown,
                      ): band is { label: string; minPercent: number } => {
                        if (!band || typeof band !== 'object') return false;
                        const candidate = band as Record<string, unknown>;
                        return (
                          typeof candidate['label'] === 'string' &&
                          typeof candidate['minPercent'] === 'number'
                        );
                      },
                    )
                    .map((band) => ({
                      label: band.label,
                      minPercent: band.minPercent,
                    }))
                : [],
              settings: row.settings ? gradingSettingsOf(row.settings) : null,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    configureClassPeriodPolicy(
      credential: string,
      classId: string,
      body: repository.ClassPeriodPolicyInput,
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperation(principal, body.operationId);
          if (
            siteIsPartOfOperation(principal.workspace) ||
            (principal.workspace.operationId &&
              principal.workspace.operationId !== body.operationId)
          )
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          const id = (kind: string) =>
            deterministicId([
              'class-period-policy',
              principal.actorPersonId,
              body.operationId,
              classId,
              body.idempotencyKey,
              kind,
            ]);
          const ids = {
            binding: id('binding'),
            policy: id('policy'),
            policyVersion: id('policy-version'),
            scale: id('scale'),
            scaleVersion: id('scale-version'),
          };
          const result = await repository.configureClassPeriodPolicy(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: body.operationId,
            },
            classId,
            ids,
            body,
          );
          receipt(result.rows[0]?.id, ids.binding);
          return { bindingId: ids.binding };
        },
        undefined,
        'serializable',
      );
    },
    listReportCardPeriods(
      credential: string,
      query: { operationId: string; limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperation(principal, query.operationId);
          if (
            siteIsPartOfOperation(principal.workspace) ||
            (principal.workspace.operationId &&
              principal.workspace.operationId !== query.operationId)
          )
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          const result = await repository.listReportCardPeriods(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: query.operationId,
            },
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.period_id);
          return {
            items: page.items.map((row) => ({
              id: row.period_id,
              termId: row.term_id,
              termName: row.term_name,
              yearName: row.year_name,
              code: row.code,
              title: row.title,
              startsOn: row.starts_on,
              endsOn: row.ends_on,
              postingOpensAt: instant(row.posting_opens_at),
              postingClosesAt: instant(row.posting_closes_at),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    createReportCardPeriod(
      credential: string,
      body: repository.GradingPeriodInput & { operationId: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperation(principal, body.operationId);
          if (
            siteIsPartOfOperation(principal.workspace) ||
            (principal.workspace.operationId &&
              principal.workspace.operationId !== body.operationId)
          )
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          const periodId = commandId(
            principal.actorPersonId,
            'grading-period',
            body.idempotencyKey,
          );
          const result = await repository.createReportCardPeriod(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: body.operationId,
            },
            periodId,
            body,
          );
          receipt(result.rows[0]?.id, periodId);
          return { periodId };
        },
      );
    },
    listReportCardCheckpoints(
      credential: string,
      classId: string,
      query: { operationId: string; limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperation(principal, query.operationId);
          if (
            siteIsPartOfOperation(principal.workspace) ||
            (principal.workspace.operationId &&
              principal.workspace.operationId !== query.operationId)
          )
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          const result = await repository.listReportCardCheckpoints(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: query.operationId,
            },
            classId,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.checkpoint_id);
          return {
            items: page.items.map((row) => ({
              id: row.checkpoint_id,
              periodId: row.period_id,
              periodTitle: row.period_title,
              title: row.title,
              kind: row.kind,
              windowStart: instant(row.window_start),
              windowEnd: instant(row.window_end),
              postingOpensAt: instant(row.posting_opens_at),
              postingClosesAt: instant(row.posting_closes_at),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    createReportCardCheckpoint(
      credential: string,
      classId: string,
      body: repository.GradeCheckpointInput & { operationId: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperation(principal, body.operationId);
          if (
            siteIsPartOfOperation(principal.workspace) ||
            (principal.workspace.operationId &&
              principal.workspace.operationId !== body.operationId)
          )
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          const checkpointId = commandId(
            principal.actorPersonId,
            'grade-checkpoint',
            body.idempotencyKey,
          );
          const result = await repository.createReportCardCheckpoint(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: body.operationId,
            },
            classId,
            checkpointId,
            body,
          );
          receipt(result.rows[0]?.id, checkpointId);
          return { checkpointId };
        },
      );
    },
    reportCardPeriodPreview(
      credential: string,
      path: { classId: string; checkpointId: string },
      query: { operationId: string; limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperation(principal, query.operationId);
          if (
            siteIsPartOfOperation(principal.workspace) ||
            (principal.workspace.operationId &&
              principal.workspace.operationId !== query.operationId)
          ) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const result = await repository.reportCardPeriodPreview(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: query.operationId,
              ...path,
            },
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.enrollment_id);
          return {
            items: page.items.map((row) => ({
              id: row.enrollment_id,
              learnerId: row.learner_id,
              learnerName: row.learner_name,
              studentRecordId: row.student_record_id,
              outcomeId: row.outcome_id,
              priorGradeId: row.prior_grade_id,
              result: row.result,
              state: row.state,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    publishReportCardPeriod(
      credential: string,
      path: { classId: string; checkpointId: string },
      body: {
        operationId: string;
        rows: repository.ReportCardPublicationRow[];
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperation(principal, body.operationId);
          if (
            siteIsPartOfOperation(principal.workspace) ||
            (principal.workspace.operationId &&
              principal.workspace.operationId !== body.operationId)
          ) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const rows = body.rows.map((row) => ({
            ...row,
            gradeId: deterministicId([
              'report-card-period',
              principal.actorPersonId,
              body.operationId,
              path.classId,
              path.checkpointId,
              body.idempotencyKey,
              row.enrollmentId,
            ]),
          }));
          const result = await repository.publishReportCardPeriod(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: body.operationId,
              ...path,
            },
            rows,
          );
          requireMutationRowSet(
            result.rows,
            rows,
            (stored, row) =>
              stored.grade_id === row.gradeId &&
              stored.enrollment_id === row.enrollmentId,
            new ApiError(
              503,
              'unavailable',
              'Report card publication receipt unavailable.',
            ),
          );
          return {
            published: result.rows.map((row) => ({
              gradeId: row.grade_id,
              enrollmentId: row.enrollment_id,
            })),
          };
        },
      );
    },
    reportCardGrades(
      credential: string,
      operationId: string,
      query: { limit?: number; cursor?: string; learnerId?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const child = readsAsRecordsStaff(principal, operationId)
            ? undefined
            : await verifiedChild(
                sql,
                principal,
                query.learnerId,
                operationId,
                'academic_records',
              );
          if (!child) requireOperation(principal, operationId);
          if (
            !child &&
            (siteIsPartOfOperation(principal.workspace) ||
              (principal.workspace.operationId &&
                principal.workspace.operationId !== operationId))
          ) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const result = await repository.reportCardGrades(
            sql,
            operationId,
            child ?? principal.representedPersonId,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              studentRecordId: row.student_record_id,
              learnerId: row.learner_id,
              classId: row.class_id,
              classTitle: row.class_title,
              checkpointId: row.checkpoint_id,
              checkpointTitle: row.checkpoint_title,
              checkpointKind: row.checkpoint_kind,
              gradingPeriodId: row.grading_period_id,
              gradingPeriodTitle: row.grading_period_title,
              termId: row.term_id,
              termName: row.term_name,
              yearId: row.year_id,
              yearName: row.year_name,
              issuerId: row.issuer_id,
              issuerName: row.issuer_name,
              result: row.result,
              finalizedAt: instant(row.finalized_at),
              supersedesId: row.supersedes_id,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    transcripts(
      credential: string,
      operationId: string,
      query: { limit?: number; cursor?: string; learnerId?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const child = readsAsRecordsStaff(principal, operationId)
            ? undefined
            : await verifiedChild(
                sql,
                principal,
                query.learnerId,
                operationId,
                'academic_records',
              );
          if (!child) requireOperation(principal, operationId);
          const result = await repository.transcripts(
            sql,
            operationId,
            fetchLimit,
            after,
            query.learnerId,
          );
          const page = pageOf(result.rows, limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              studentRecordId: row.student_record_id,
              learnerId: row.learner_id,
              snapshot: row.snapshot,
              issuedAt: instant(row.issued_at),
              supersedesId: row.supersedes_id,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    eligibility(
      credential: string,
      studentRecordId: string,
      requirementId: string,
    ) {
      return withSessionSql(database, credential, true, async (sql) => {
        const result = await repository.eligibility(
          sql,
          studentRecordId,
          requirementId,
        );
        const row = requireVisibleResult(result.rows);
        return {
          studentRecordId: row.student_record_id,
          requirementId: row.requirement_id,
          requiredCount: Number(row.required_count),
          fulfilledCount: Number(row.fulfilled_count),
          eligible: row.eligible,
        };
      });
    },
    recordCustody(
      credential: string,
      body: {
        operationId: string;
        personId: string;
        reason: string;
        validFrom: string;
        validTo?: string | null;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperation(principal, body.operationId);
          const holdId = commandId(
            principal.actorPersonId,
            'custody-hold',
            body.idempotencyKey,
          );
          const result = await repository.recordCustody(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            holdId,
            operationId: body.operationId,
            personId: body.personId,
            reason: body.reason,
            validFrom: body.validFrom,
            validTo: body.validTo ?? null,
          });
          receipt(result.rows[0]?.id, holdId);
          return { custodyHoldId: holdId, state: 'active' as const };
        },
      );
    },
    recordHealthVisit(
      credential: string,
      body: {
        operationId: string;
        personId: string;
        occurredAt: string;
        details: Record<string, unknown>;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperation(principal, body.operationId);
          const visitId = commandId(
            principal.actorPersonId,
            'health-visit',
            body.idempotencyKey,
          );
          const result = await repository.recordHealthVisit(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            visitId,
            operationId: body.operationId,
            personId: body.personId,
            occurredAt: body.occurredAt,
            details: body.details,
          });
          receipt(result.rows[0]?.id, visitId);
          return { healthVisitId: visitId, state: 'recorded' as const };
        },
      );
    },
    createSupportPlan(
      credential: string,
      body: {
        operationId: string;
        personId: string;
        goals: Record<string, unknown>;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperation(principal, body.operationId);
          const planId = commandId(
            principal.actorPersonId,
            'support-plan',
            body.idempotencyKey,
          );
          const result = await repository.createSupportPlan(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            planId,
            operationId: body.operationId,
            personId: body.personId,
            goals: body.goals,
          });
          receipt(result.rows[0]?.id, planId);
          return { supportPlanId: planId, state: 'active' as const };
        },
      );
    },
    openSafeguardingCase(
      credential: string,
      body: {
        operationId: string;
        personId: string;
        details: Record<string, unknown>;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperation(principal, body.operationId);
          const caseId = commandId(
            principal.actorPersonId,
            'safeguarding-case',
            body.idempotencyKey,
          );
          const accessId = deterministicId([
            'safeguarding-case-owner-access',
            caseId,
            principal.actorPersonId,
          ]);
          const result = await repository.openSafeguardingCase(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            caseId,
            accessId,
            operationId: body.operationId,
            personId: body.personId,
            details: body.details,
          });
          receipt(result.rows[0]?.id, caseId);
          return { safeguardingCaseId: caseId, state: 'open' as const };
        },
      );
    },
    recordPickup(
      credential: string,
      body: {
        presenceId: string;
        collectorId: string;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const pickupId = commandId(
            principal.actorPersonId,
            'pickup-decision',
            body.idempotencyKey,
          );
          const result = await repository.recordPickup(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            pickupId,
            presenceId: body.presenceId,
            collectorId: body.collectorId,
          });
          const row = requireMutationRowReceipt(
            result.rows,
            pickupId,
            (item) => item.pickup_id,
          );
          return { pickupId: row.pickup_id, decision: row.decision };
        },
      );
    },
    restrictedRecords(
      credential: string,
      operationId: string,
      personId: string,
    ) {
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperation(principal, operationId);
          const result = await repository.restrictedRecords(
            sql,
            operationId,
            personId,
          );
          return {
            personId,
            records: projectRestrictedRecords(principal, personId, result.rows),
          };
        },
      );
    },
  };
}
