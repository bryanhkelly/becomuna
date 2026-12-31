import {
  requireOperationWorkspace,
  withAttributedPrincipal,
  withCommandAttributionBoundary,
  withSessionSql,
  withWorkspacePrincipal,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import {
  ApiError,
  requireMutationReceipt as receipt,
  requireVisibleResult,
} from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import { instant } from '../../foundation/http.js';
import * as repository from './school-operations-repository.js';

function commandId(actorId: string, kind: string, key: string): string {
  return deterministicId(['school-operations', kind, actorId, key]);
}

function requiredId(value: string | undefined, expected: string): void {
  receipt(value, expected);
}

export function createSchoolOperationsService(database: Database) {
  return {
    listFieldTrips(credential: string, operationId: string) {
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperationWorkspace(principal, operationId);
          const rows = await repository.listFieldTrips(sql, operationId);
          return {
            items: rows.rows.map((row) => ({
              id: row.trip_id,
              title: row.title,
              destination: row.destination,
              state: row.state,
              startsAt: instant(row.starts_at),
              endsAt: instant(row.ends_at),
              permissionText: row.permission_text,
              permissionVersion: row.permission_version,
              invited: row.invited,
              confirmed: row.confirmed,
            })),
            nextCursor: null,
          };
        },
      );
    },
    getFieldTrip(credential: string, tripId: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const trip = requireVisibleResult(
          (await repository.getFieldTrip(sql, tripId)).rows,
        );
        // Families see the trip, never the other learners on it.
        const participants = trip.can_manage
          ? (await repository.listFieldTripParticipants(sql, tripId)).rows
          : [];
        return {
          id: trip.trip_id,
          operationId: trip.operation_id,
          title: trip.title,
          destination: trip.destination,
          state: trip.state,
          startsAt: instant(trip.starts_at),
          endsAt: instant(trip.ends_at),
          permissionText: trip.permission_text,
          permissionVersion: trip.permission_version,
          participants: participants.map((row) => ({
            id: row.participant_id,
            enrollmentId: row.enrollment_id,
            learnerId: row.learner_id,
            givenName: row.given_name,
            familyName: row.family_name,
            state: row.state,
            consentId: row.consent_id,
          })),
        };
      });
    },
    listMyFieldTrips(credential: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.listMyFieldTrips(sql);
        return {
          items: rows.rows.map((row) => ({
            tripId: row.trip_id,
            participantId: row.participant_id,
            learnerId: row.learner_id,
            givenName: row.given_name,
            familyName: row.family_name,
            title: row.title,
            destination: row.destination,
            tripState: row.trip_state,
            participantState: row.participant_state,
            startsAt: instant(row.starts_at),
            endsAt: instant(row.ends_at),
            permissionText: row.permission_text,
            permissionVersion: row.permission_version,
            canDecide: row.can_decide,
          })),
          nextCursor: null,
        };
      });
    },
    proposeFieldTrip(
      credential: string,
      body: {
        operationId: string;
        title: string;
        destination: string;
        startsAt: string;
        endsAt: string;
        permissionText: string;
        permissionVersion: string;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperationWorkspace(principal, body.operationId);
          const tripId = commandId(
            principal.actorPersonId,
            'field-trip',
            body.idempotencyKey,
          );
          const result = await repository.proposeFieldTrip(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            tripId,
            operationId: body.operationId,
            title: body.title,
            destination: body.destination,
            startsAt: body.startsAt,
            endsAt: body.endsAt,
            permissionText: body.permissionText,
            permissionVersion: body.permissionVersion,
          });
          requiredId(result.rows[0]?.id, tripId);
          return { tripId, state: 'planned' as const };
        },
      );
    },
    authorizeFieldTrip(credential: string, tripId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.authorizeFieldTrip(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            tripId,
          });
          requiredId(result.rows[0]?.id, tripId);
          return { tripId, state: 'authorized' as const };
        },
      );
    },
    inviteFieldTripParticipant(
      credential: string,
      tripId: string,
      body: { enrollmentId: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const participantId = commandId(
            principal.actorPersonId,
            'field-trip-participant',
            body.idempotencyKey,
          );
          const result = await repository.inviteFieldTripParticipant(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            participantId,
            tripId,
            enrollmentId: body.enrollmentId,
          });
          requiredId(result.rows[0]?.id, participantId);
          return { participantId, state: 'invited' as const };
        },
      );
    },
    decideFieldTripPermission(
      credential: string,
      participantId: string,
      decision: 'granted' | 'denied',
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.decideFieldTripPermission(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            participantId,
            decision,
          });
          requiredId(result.rows[0]?.id, participantId);
          return {
            participantId,
            state: decision === 'granted' ? 'confirmed' : 'withdrawn',
          };
        },
      );
    },
    recordFieldTripAttendance(
      credential: string,
      participantId: string,
      body: { state: 'present' | 'absent' | 'excused'; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const attendanceId = commandId(
            principal.actorPersonId,
            'field-trip-attendance',
            body.idempotencyKey,
          );
          const result = await repository.recordFieldTripAttendance(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            attendanceId,
            participantId,
            state: body.state,
          });
          requiredId(result.rows[0]?.id, attendanceId);
          return { attendanceId, state: body.state };
        },
      );
    },
    completeFieldTrip(credential: string, tripId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.completeFieldTrip(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            tripId,
          });
          requiredId(result.rows[0]?.id, tripId);
          return { tripId, state: 'completed' as const };
        },
      );
    },
    listEnrichmentSeasons(credential: string, operationId: string | null) {
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.listEnrichmentSeasons(sql, operationId);
        return {
          items: rows.rows.map((row) => ({
            programId: row.program_id,
            title: row.title,
            blueprintCode: row.blueprint_code,
            deploymentId: row.deployment_id,
            deploymentName: row.deployment_name,
            classId: row.class_id,
            classTitle: row.class_title,
            registrationOpen: row.registration_open,
            registrationHref: `/register/${row.class_id}`,
          })),
          nextCursor: null,
        };
      });
    },
    listCourseChangeClasses(credential: string, learnerId: string) {
      return withSessionSql(database, credential, true, async (sql) => ({
        items: (
          await repository.listCourseChangeClasses(sql, learnerId)
        ).rows.map((row) => ({
          classId: row.class_id,
          classTitle: row.class_title,
          programTitle: row.program_title,
          placed: row.placed,
        })),
        nextCursor: null,
      }));
    },
    listFieldTripCandidates(credential: string, tripId: string) {
      return withSessionSql(database, credential, true, async (sql) => ({
        items: (await repository.listFieldTripCandidates(sql, tripId)).rows.map(
          (row) => ({
            enrollmentId: row.enrollment_id,
            givenName: row.given_name,
            familyName: row.family_name,
            programTitle: row.program_title,
          }),
        ),
        nextCursor: null,
      }));
    },
    listReleasableRecords(credential: string, operationId: string) {
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperationWorkspace(principal, operationId);
          const rows = await repository.listReleasableRecords(sql, operationId);
          return {
            items: rows.rows.map((row) => ({
              issuanceId: row.issuance_id,
              kind: row.kind,
              issuedAt: instant(row.issued_at),
              learnerName: row.learner_name,
              recipients: row.recipients,
            })),
            nextCursor: null,
          };
        },
      );
    },
    listDiplomaCandidates(credential: string, operationId: string) {
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperationWorkspace(principal, operationId);
          const rows = await repository.listDiplomaCandidates(sql, operationId);
          return {
            items: rows.rows.map((row) => ({
              decisionId: row.decision_id,
              studentRecordId: row.student_record_id,
              studentNumber: row.student_number,
              studentName: row.student_name,
              decidedAt: instant(row.decided_at),
            })),
            nextCursor: null,
          };
        },
      );
    },
    requestCourseChange(
      credential: string,
      body: {
        learnerId: string;
        kind: 'add' | 'drop' | 'withdraw';
        classId: string;
        classEnrollmentId?: string | null;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const requestId = commandId(
            principal.actorPersonId,
            'course-change',
            body.idempotencyKey,
          );
          const result = await repository.requestCourseChange(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            requestId,
            learnerId: body.learnerId,
            kind: body.kind,
            classId: body.classId,
            classEnrollmentId: body.classEnrollmentId ?? null,
          });
          requiredId(result.rows[0]?.id, requestId);
          return { requestId, state: 'open' as const };
        },
      );
    },
    listCourseChanges(
      credential: string,
      operationId: string | null,
      mine: boolean,
    ) {
      const project = (rows: repository.CourseChangeRow[]) => ({
        items: rows.map((row) => ({
          id: row.request_id,
          learnerId: row.learner_id,
          givenName: row.given_name,
          familyName: row.family_name,
          kind: row.kind,
          classId: row.class_id,
          classEnrollmentId: row.class_enrollment_id,
          classTitle: row.class_title,
          guardianState: row.guardian_state,
          state: row.state,
          canApprove: row.can_approve,
          createdAt: instant(row.created_at),
        })),
        nextCursor: null,
      });
      if (mine) {
        return withSessionSql(database, credential, true, async (sql) =>
          project(
            (await repository.listCourseChanges(sql, operationId, true)).rows,
          ),
        );
      }
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          if (!operationId) {
            throw new ApiError(
              400,
              'invalid_request',
              'Select an operation workspace first.',
            );
          }
          requireOperationWorkspace(principal, operationId);
          return project(
            (await repository.listCourseChanges(sql, operationId, false)).rows,
          );
        },
      );
    },
    decideGuardianCourseChange(
      credential: string,
      requestId: string,
      decision: 'approved' | 'declined',
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.decideGuardianCourseChange(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            requestId,
            decision,
          });
          requiredId(result.rows[0]?.id, requestId);
          return { requestId, guardianState: decision };
        },
      );
    },
    decideCourseChange(
      credential: string,
      requestId: string,
      body: {
        decision: 'approved' | 'declined';
        reason?: string | null;
        creditMode?: 'credit' | 'noncredit' | 'audit';
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const request = requireVisibleResult(
            (await repository.getCourseChange(sql, requestId)).rows,
          );
          const result = await repository.decideCourseChange(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            requestId,
            decision: body.decision,
            reason: body.reason ?? null,
          });
          requiredId(result.rows[0]?.id, requestId);
          // A retry of a decision already made repeats no enrollment change.
          if (request.state === 'open' && body.decision === 'approved') {
            if (request.kind === 'add') {
              await repository.enrollClass(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                personId: request.learner_id,
                classId: request.class_id,
                enrollmentId: commandId(
                  principal.actorPersonId,
                  'course-change-enrollment',
                  body.idempotencyKey,
                ),
                classEnrollmentId: commandId(
                  principal.actorPersonId,
                  'course-change-class-enrollment',
                  body.idempotencyKey,
                ),
                creditMode: body.creditMode ?? 'credit',
                offerId: request.admission_offer_id,
                reason:
                  body.reason?.trim().slice(0, 500) ||
                  'Staff approved a request to join this class.',
              });
            } else {
              // Only the placement the request names: never one staff supply.
              const classEnrollmentId = request.class_enrollment_id;
              if (!classEnrollmentId) {
                throw new ApiError(
                  422,
                  'invalid_precondition',
                  'The request names no class placement.',
                );
              }
              await repository.withdrawClassEnrollment(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                classEnrollmentId,
                promotedId: commandId(
                  principal.actorPersonId,
                  'course-change-promotion',
                  body.idempotencyKey,
                ),
              });
            }
          }
          return { requestId, state: body.decision };
        },
      );
    },
    requestRecordsTransfer(
      credential: string,
      body: {
        operationId?: string | null;
        learnerId: string;
        destinationName: string;
        destinationEmail?: string | null;
        lastDay?: string | null;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const requestId = commandId(
            principal.actorPersonId,
            'records-transfer',
            body.idempotencyKey,
          );
          const result = await repository.requestRecordsTransfer(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            requestId,
            operationId: body.operationId ?? null,
            learnerId: body.learnerId,
            destinationName: body.destinationName,
            destinationEmail: body.destinationEmail ?? null,
            lastDay: body.lastDay ?? null,
          });
          requiredId(result.rows[0]?.id, requestId);
          return { requestId, state: 'open' as const };
        },
      );
    },
    listRecordsTransfers(
      credential: string,
      operationId: string | null,
      mine: boolean,
    ) {
      const project = (rows: repository.RecordsTransferRow[]) => ({
        items: rows.map((row) => ({
          id: row.request_id,
          learnerId: row.learner_id,
          givenName: row.given_name,
          familyName: row.family_name,
          destinationName: row.destination_name,
          destinationEmail: row.destination_email,
          lastDay: row.last_day,
          state: row.state,
          transcriptId: row.transcript_id,
          transcripts: row.transcripts.map((item) => ({
            id: item.id,
            issuedAt: new Date(item.issuedAt).toISOString(),
          })),
          createdAt: instant(row.created_at),
        })),
        nextCursor: null,
      });
      if (mine) {
        return withSessionSql(database, credential, true, async (sql) =>
          project(
            (await repository.listRecordsTransfers(sql, operationId, true))
              .rows,
          ),
        );
      }
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          if (!operationId) {
            throw new ApiError(
              400,
              'invalid_request',
              'Select an operation workspace first.',
            );
          }
          requireOperationWorkspace(principal, operationId);
          return project(
            (await repository.listRecordsTransfers(sql, operationId, false))
              .rows,
          );
        },
      );
    },
    completeRecordsTransfer(
      credential: string,
      requestId: string,
      body: {
        transcriptId: string;
        deliveryMethod: string;
        receipt: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.completeRecordsTransfer(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            requestId,
            transcriptId: body.transcriptId,
            deliveryMethod: body.deliveryMethod,
            receipt: body.receipt,
          });
          requiredId(result.rows[0]?.id, requestId);
          return { requestId, state: 'completed' as const };
        },
      );
    },
    listCredentialReleases(credential: string, operationId: string) {
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperationWorkspace(principal, operationId);
          const rows = await repository.listCredentialReleases(
            sql,
            operationId,
          );
          return {
            items: rows.rows.map((row) => ({
              id: row.release_id,
              issuanceId: row.issuance_id,
              kind: row.kind,
              learnerName: row.learner_name,
              recipientId: row.recipient_id,
              recipientName: row.recipient_name,
              purpose: row.purpose,
              state: row.state,
              expiresAt: instant(row.expires_at),
              createdAt: instant(row.created_at),
            })),
            nextCursor: null,
          };
        },
      );
    },
    listMyCredentialReleases(credential: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.listMyCredentialReleases(sql);
        return {
          items: rows.rows.map((row) => ({
            id: row.release_id,
            issuanceId: row.issuance_id,
            kind: row.kind,
            purpose: row.purpose,
            state: row.state,
            expiresAt: instant(row.expires_at),
            canOpen: row.can_open,
          })),
          nextCursor: null,
        };
      });
    },
    authorizeCredentialRelease(
      credential: string,
      body: {
        issuanceId: string;
        recipientId: string;
        purpose: 'transfer' | 'learner' | 'guardian';
        expiresAt: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const releaseId = commandId(
            principal.actorPersonId,
            'credential-release',
            body.idempotencyKey,
          );
          const result = await repository.authorizeCredentialRelease(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            releaseId,
            issuanceId: body.issuanceId,
            recipientId: body.recipientId,
            purpose: body.purpose,
            expiresAt: body.expiresAt,
          });
          requiredId(result.rows[0]?.id, releaseId);
          return { releaseId, state: 'authorized' as const };
        },
      );
    },
    revokeCredentialRelease(credential: string, releaseId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.revokeCredentialRelease(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            releaseId,
          });
          requiredId(result.rows[0]?.id, releaseId);
          return { releaseId, state: 'revoked' as const };
        },
      );
    },
    openCredentialRelease(credential: string, releaseId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.openCredentialRelease(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            releaseId,
          });
          const opened = requireVisibleResult(result.rows);
          return {
            releaseId,
            accessId: opened.access_id,
            kind: opened.kind,
            issuedAt: instant(opened.issued_at),
            issuerName: opened.issuer_name,
            snapshot: opened.snapshot,
          };
        },
      );
    },
    listCredentialReleaseAccess(credential: string, releaseId: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.listCredentialReleaseAccess(
          sql,
          releaseId,
        );
        return {
          items: rows.rows.map((row) => ({
            id: row.access_id,
            actorId: row.actor_id,
            actorName: row.actor_name,
            action: row.action,
            createdAt: instant(row.created_at),
          })),
          nextCursor: null,
        };
      });
    },
    submitHealthUpdate(
      credential: string,
      body: {
        operationId?: string | null;
        learnerId: string;
        details: Record<string, unknown>;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const updateId = commandId(
            principal.actorPersonId,
            'guardian-health',
            body.idempotencyKey,
          );
          const result = await repository.submitGuardianHealthUpdate(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            updateId,
            operationId: body.operationId ?? null,
            learnerId: body.learnerId,
            details: body.details,
          });
          requiredId(result.rows[0]?.id, updateId);
          return { updateId, state: 'pending' as const };
        },
      );
    },
    listHealthUpdates(
      credential: string,
      operationId: string | null,
      mine: boolean,
    ) {
      const project = (rows: repository.HealthUpdateRow[]) => ({
        items: rows.map((row) => ({
          id: row.update_id,
          learnerId: row.learner_id,
          givenName: row.given_name,
          familyName: row.family_name,
          details: row.details,
          state: row.state,
          createdAt: instant(row.created_at),
          decisionNote: row.decision_note,
        })),
        nextCursor: null,
      });
      if (mine) {
        return withSessionSql(database, credential, true, async (sql) =>
          project(
            (await repository.listGuardianHealthUpdates(sql, operationId, true))
              .rows,
          ),
        );
      }
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          if (!operationId) {
            throw new ApiError(
              400,
              'invalid_request',
              'Select an operation workspace first.',
            );
          }
          requireOperationWorkspace(principal, operationId);
          return project(
            (
              await repository.listGuardianHealthUpdates(
                sql,
                operationId,
                false,
              )
            ).rows,
          );
        },
      );
    },
    decideHealthUpdate(
      credential: string,
      updateId: string,
      body: { decision: 'accepted' | 'returned'; note?: string | null },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.decideGuardianHealthUpdate(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            updateId,
            decision: body.decision,
            note: body.note ?? null,
          });
          requiredId(result.rows[0]?.id, updateId);
          return { updateId, state: body.decision };
        },
      );
    },
    listDiplomas(credential: string, operationId: string) {
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperationWorkspace(principal, operationId);
          const rows = await repository.listDiplomas(sql, operationId);
          return {
            items: rows.rows.map((row) => ({
              id: row.issuance_id,
              studentRecordId: row.student_record_id,
              studentNumber: row.student_number,
              studentName: row.student_name,
              issuedAt: instant(row.issued_at),
              snapshot: row.snapshot,
              state: row.state,
            })),
            nextCursor: null,
          };
        },
      );
    },
    issueDiploma(
      credential: string,
      body: {
        studentRecordId: string;
        decisionId: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const issuanceId = commandId(
            principal.actorPersonId,
            'diploma',
            body.idempotencyKey,
          );
          const result = await repository.issueDiploma(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            issuanceId,
            studentRecordId: body.studentRecordId,
            decisionId: body.decisionId,
          });
          requiredId(result.rows[0]?.id, issuanceId);
          return { issuanceId, kind: 'diploma' as const };
        },
      );
    },
    listAcademicYears(credential: string, operationId: string) {
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperationWorkspace(principal, operationId);
          const rows = await repository.listAcademicYears(sql, operationId);
          return {
            items: rows.rows.map((row) => ({
              id: row.year_id,
              name: row.name,
              startsOn: row.starts_on,
              endsOn: row.ends_on,
              state: row.state,
              termCount: row.term_count,
              gradingPeriodCount: row.grading_period_count,
            })),
            nextCursor: null,
          };
        },
      );
    },
    revokeDiploma(
      credential: string,
      issuanceId: string,
      body: { reason: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const revocationId = commandId(
            principal.actorPersonId,
            'diploma-revoke',
            body.idempotencyKey,
          );
          const result = await repository.revokeDiploma(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            revocationId,
            issuanceId,
            reason: body.reason,
          });
          requiredId(result.rows[0]?.id, revocationId);
          return { issuanceId, state: 'revoked' as const };
        },
      );
    },
    listWebsiteInquiries(credential: string, operationId: string) {
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperationWorkspace(principal, operationId);
          const rows = await repository.listWebsiteInquiries(sql, operationId);
          return {
            items: rows.rows.map((row) => ({
              id: row.submission_id,
              submittedAt: instant(row.submitted_at),
              name: row.name,
              email: row.email,
              message: row.message,
              kind: row.kind,
            })),
            nextCursor: null,
          };
        },
      );
    },
    listPublicWebsiteInquiryForms(hostname: string) {
      return database.run({ readOnly: true }, async (sql) => {
        const rows = await repository.listPublicWebsiteInquiryForms(
          sql,
          hostname,
        );
        return {
          items: rows.rows.map((row) => ({
            formId: row.form_id,
            versionId: row.version_id,
            kind: row.kind,
            consentText: row.consent_text,
          })),
        };
      });
    },
    submitPublicWebsiteInquiry(
      hostname: string,
      body: {
        formId: string;
        versionId: string;
        name: string;
        email: string;
        message: string;
        idempotencyKey: string;
      },
    ) {
      return database.run({ readOnly: false }, async (sql) => {
        const submissionId = deterministicId([
          'website-inquiry',
          hostname,
          body.formId,
          body.versionId,
          body.email,
          body.idempotencyKey,
        ]);
        const result = await repository.submitPublicWebsiteInquiry(sql, {
          submissionId,
          hostname,
          formId: body.formId,
          versionId: body.versionId,
          name: body.name,
          email: body.email,
          message: body.message,
        });
        const row = result.rows[0];
        if (!row) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        return { id: row.id, submittedAt: instant(row.submitted_at) };
      });
    },
    listPublicEnrichmentSeasons(hostname: string) {
      return database.run({ readOnly: true }, async (sql) => {
        const rows = await repository.listPublicEnrichmentSeasons(
          sql,
          hostname,
        );
        return {
          items: rows.rows.map((row) => ({
            programId: row.program_id,
            title: row.title,
            blueprintCode: row.blueprint_code,
            deploymentId: row.deployment_id,
            deploymentName: row.deployment_name,
            classId: row.class_id,
            classTitle: row.class_title,
            registrationOpen: row.registration_open,
            registrationHref: `/register/${row.class_id}`,
          })),
        };
      });
    },
    listMyFavoriteSites(credential: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.listMyFavoriteSites(sql);
        return {
          items: rows.rows.map((row) => ({
            siteId: row.site_id,
            siteName: row.site_name,
            organizationName: row.organization_name,
          })),
        };
      });
    },
    listMyRelatedSites(credential: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.listMyRelatedSites(sql);
        return {
          items: rows.rows.map((row) => ({
            siteId: row.site_id,
            siteName: row.site_name,
            organizationName: row.organization_name,
            relationship: row.relationship,
          })),
        };
      });
    },
    listMyHomeSites(credential: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.listMyHomeSites(sql);
        return {
          items: rows.rows.map((row) => ({
            personId: row.person_id,
            givenName: row.given_name,
            familyName: row.family_name,
            isSelf: row.is_self,
            home:
              row.site_id && row.site_name && row.organization_name
                ? {
                    siteId: row.site_id,
                    siteName: row.site_name,
                    organizationName: row.organization_name,
                  }
                : null,
          })),
        };
      });
    },
    searchHomeSites(credential: string, query: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.searchHomeSites(sql, query);
        return {
          items: rows.rows.map((row) => ({
            siteId: row.site_id,
            siteName: row.site_name,
            organizationName: row.organization_name,
            locality: row.locality,
          })),
        };
      });
    },
    setHomeSite(credential: string, personId: string, siteId: string | null) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.setHomeSite(
            sql,
            { sessionId: principal.sessionId, digest: principal.digest },
            personId,
            siteId,
          );
          if (siteId) requiredId(result.rows[0]?.id ?? undefined, siteId);
          return { personId, siteId };
        },
      );
    },
    setMyFavoriteSite(credential: string, siteId: string, favorite: boolean) {
      return withSessionSql(database, credential, false, async (sql) => {
        const result = await repository.setMyFavoriteSite(
          sql,
          siteId,
          favorite,
        );
        requiredId(result.rows[0]?.id, siteId);
        return { siteId, favorite };
      });
    },
    listMySiteContactShares(credential: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.listMySiteContactShares(sql);
        return {
          items: rows.rows.map((row) => ({
            id: row.share_id,
            siteId: row.site_id,
            siteName: row.site_name,
            purpose: row.purpose,
            state: row.state,
          })),
        };
      });
    },
    decideMySiteContactShare(
      credential: string,
      body: {
        siteId: string;
        purpose: 'enrollment' | 'family_contact' | 'staff_contact';
        decision: 'granted' | 'revoked';
        shareId?: string | null;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const shareId =
            body.shareId ??
            commandId(
              principal.actorPersonId,
              'site-contact-share',
              body.idempotencyKey,
            );
          const result = await repository.decideMySiteContactShare(sql, {
            shareId,
            siteId: body.siteId,
            purpose: body.purpose,
            decision: body.decision,
          });
          requiredId(result.rows[0]?.id, shareId);
          return { shareId, state: body.decision };
        },
      );
    },
    createSchoolGradingPeriod(
      credential: string,
      body: {
        operationId: string;
        termId: string;
        code: string;
        title: string;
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
          const periodId = commandId(
            principal.actorPersonId,
            'school-grading-period',
            body.idempotencyKey,
          );
          const result = await repository.createSchoolGradingPeriod(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            operationId: body.operationId,
            periodId,
            termId: body.termId,
            code: body.code,
            title: body.title,
            startsOn: body.startsOn,
            endsOn: body.endsOn,
          });
          requiredId(result.rows[0]?.id, periodId);
          return { periodId };
        },
      );
    },
    activateAcademicYear(credential: string, yearId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.activateAcademicYear(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            yearId,
          });
          requiredId(result.rows[0]?.id, yearId);
          return { yearId, state: 'active' as const };
        },
      );
    },
  };
}
