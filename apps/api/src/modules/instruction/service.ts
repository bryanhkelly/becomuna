import { createHash } from 'node:crypto';
import type { Database } from '../../foundation/database.js';
import {
  type Principal,
  classInWorkspace,
  classScope,
  requireTeacherWorkspace,
  requireWorkspaceSelection,
  withPrincipal,
  requireCommandAttribution,
  explicitSiteSelection,
} from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import {
  decodeCursor,
  instant,
  limitOf,
  pageOf,
} from '../../foundation/http.js';
import * as repository from './repository.js';

function classItem(row: repository.ClassRow) {
  return {
    id: row.id,
    title: row.title,
    state: row.state,
    deliveryMode: row.delivery_mode,
    startsAt: instant(row.starts_at),
    endsAt: instant(row.ends_at),
  };
}

// An actor with no organization workspace holds no staff role; learner
// participation is then authorized by the database through active enrollment.
// Any actor with a workspace keeps the full workspace and site boundary.
function requireResourceWorkspace(
  principal: Principal,
  scope:
    | { organization_id: string; operation_id: string; site_id: string | null }
    | undefined,
) {
  requireWorkspaceSelection(principal);
  if (scope && principal.workspace.state === 'none') {
    return;
  }
  if (
    !scope ||
    principal.workspace.state !== 'resolved' ||
    !classInWorkspace(principal, scope) ||
    (principal.workspace.siteId !== null &&
      principal.workspace.siteId !== scope.site_id)
  ) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
}

function requireReceipt(actual: string | undefined, expected: string) {
  if (actual !== expected) {
    throw new ApiError(
      503,
      'unavailable',
      'Instruction command receipt unavailable.',
    );
  }
  return actual;
}

async function requireInstructionResourceWorkspace(
  sql: Parameters<typeof repository.resourceScope>[0],
  principal: Principal,
  kind: Parameters<typeof repository.resourceScope>[1],
  resourceId: string,
) {
  const scope = (await repository.resourceScope(sql, kind, resourceId)).rows[0];
  requireResourceWorkspace(principal, scope);
}

// Class-wide administration is operation scoped; a site-only selection
// cannot authorize an operation-wide assignment or calendar mutation.
function requireAdministrativeScope(principal: Principal) {
  return requireOperationScope(principal, 'write_catalog');
}

function requireOperationScope(principal: Principal, permission: string) {
  requireCommandAttribution(principal);
  requireWorkspaceSelection(principal);
  const workspace = principal.workspace;
  if (
    workspace.state !== 'resolved' ||
    !workspace.organizationId ||
    !workspace.operationId ||
    !workspace.operationIds.includes(workspace.operationId) ||
    !workspace.capabilities.includes(permission)
  ) {
    throw new ApiError(
      403,
      'context_required',
      'An authorized operation workspace is required.',
    );
  }
  return {
    sessionId: principal.sessionId,
    digest: principal.digest,
    organizationId: workspace.organizationId,
    operationId: workspace.operationId,
  };
}

function requirePlacementScope(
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
    throw new ApiError(403, 'forbidden', 'Staff management is not authorized.');
  }
  return {
    sessionId: principal.sessionId,
    digest: principal.digest,
    ...path,
  };
}

export function createInstructionService(database: Database) {
  return {
    placeOperationStaff(
      credential: string,
      path: { organizationId: string; operationId: string },
      body: repository.ClassStaffInput,
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requirePlacementScope(principal, path);
          const result = await repository.placeOperationStaff(sql, scope, body);
          return {
            assignmentId: requireReceipt(result.rows[0]?.id, body.assignmentId),
            operationId: path.operationId,
          };
        },
      );
    },
    endOperationStaff(
      credential: string,
      path: {
        organizationId: string;
        operationId: string;
        assignmentId: string;
      },
      body: { validTo: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requirePlacementScope(principal, path);
          const result = await repository.endOperationStaff(
            sql,
            scope,
            path.assignmentId,
            body.validTo,
          );
          return {
            assignmentId: requireReceipt(result.rows[0]?.id, path.assignmentId),
            operationId: path.operationId,
          };
        },
      );
    },
    createSupervisionBlock(
      credential: string,
      body: { blockId: string; eventId: string; spaceId: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requireOperationScope(principal, 'manage_supervision');
          const result = await repository.createSupervisionBlock(
            sql,
            scope,
            body,
          );
          return {
            blockId: requireReceipt(result.rows[0]?.id, body.blockId),
            eventId: body.eventId,
            spaceId: body.spaceId,
          };
        },
      );
    },
    assignSupervisionStaff(
      credential: string,
      blockId: string,
      body: {
        assignmentId: string;
        personId: string;
        supervisionStaffId: string;
        role: string;
      },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const workspace = requireOperationScope(
            principal,
            'manage_supervision',
          );
          const result = await repository.assignSupervisionStaff(
            sql,
            workspace,
            blockId,
            body,
          );
          return {
            supervisionStaffId: requireReceipt(
              result.rows[0]?.id,
              body.supervisionStaffId,
            ),
            blockId,
            role: body.role,
          };
        },
      );
    },
    recordSupervisionDuty(
      credential: string,
      supervisionStaffId: string,
      body: { eventId: string; requestId: string; action: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'supervision_staff',
            supervisionStaffId,
          );
          const result = await repository.recordSupervisionDuty(
            sql,
            supervisionStaffId,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              ...body,
            },
          );
          return {
            eventId: requireReceipt(result.rows[0]?.id, body.eventId),
            supervisionStaffId,
            action: body.action,
          };
        },
      );
    },
    releaseActivity(
      credential: string,
      runId: string,
      body: {
        releaseId: string;
        sessionActivityId?: string | null;
        eventId: string;
        requestId: string;
        prompt: unknown;
      },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'run',
            runId,
          );
          const result = await repository.releaseActivity(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            runId,
            ...body,
          });
          return {
            releaseId: requireReceipt(result.rows[0]?.id, body.releaseId),
            runId,
          };
        },
      );
    },
    recordActivityResponse(
      credential: string,
      releaseId: string,
      body: {
        participantId: string;
        responseId: string;
        submissionId: string;
        response: unknown;
        assisted: boolean;
      },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const result = await repository.recordActivityResponse(
            sql,
            releaseId,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              ...body,
            },
          );
          return {
            responseId: requireReceipt(result.rows[0]?.id, body.responseId),
            releaseId,
            participantId: body.participantId,
          };
        },
      );
    },
    recordParticipation(
      credential: string,
      runId: string,
      participantId: string,
      body: { evidenceId: string; kind: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'run',
            runId,
          );
          const result = await repository.recordParticipation(
            sql,
            runId,
            participantId,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              ...body,
            },
          );
          return {
            evidenceId: requireReceipt(result.rows[0]?.id, body.evidenceId),
            runId,
            participantId,
            kind: body.kind,
          };
        },
      );
    },
    registerDevice(
      credential: string,
      siteId: string,
      body: {
        deviceId: string;
        deviceKey: string;
        label: string;
        category: string;
        managed: boolean;
      },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requireOperationScope(principal, 'manage_devices');
          if (
            !principal.workspace.siteId ||
            principal.workspace.siteId !== siteId
          ) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const result = await repository.registerDevice(
            sql,
            { ...scope, siteId },
            {
              deviceId: body.deviceId,
              deviceDigest: createHash('sha256')
                .update(body.deviceKey)
                .digest('hex'),
              label: body.label,
              category: body.category,
              managed: body.managed,
            },
          );
          return {
            deviceId: requireReceipt(result.rows[0]?.id, body.deviceId),
            siteId,
            state: 'active',
          };
        },
      );
    },
    setPairing(
      credential: string,
      runId: string,
      body: { pairingToken: string; ttlSeconds?: number },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'run',
            runId,
          );
          const result = await repository.setPairing(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            runId,
            pairingDigest: createHash('sha256')
              .update(body.pairingToken)
              .digest('hex'),
            ttlSeconds: body.ttlSeconds ?? 300,
          });
          return {
            runId: requireReceipt(result.rows[0]?.id, runId),
            expiresInSeconds: body.ttlSeconds ?? 300,
          };
        },
      );
    },
    pairDevice(
      credential: string,
      runId: string,
      body: {
        participantId: string;
        connectionId: string;
        clientId: string;
        deviceId: string;
        pairingToken: string;
      },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const result = await repository.pairDevice(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            runId,
            participantId: body.participantId,
            connectionId: body.connectionId,
            clientId: body.clientId,
            deviceId: body.deviceId,
            pairingDigest: createHash('sha256')
              .update(body.pairingToken)
              .digest('hex'),
          });
          return {
            connectionId: requireReceipt(result.rows[0]?.id, body.connectionId),
            runId,
            participantId: body.participantId,
            state: 'connected',
          };
        },
      );
    },
    controlClassroomMedia(
      credential: string,
      runId: string,
      body: repository.ClassroomPlaybackInput,
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'run',
            runId,
          );
          const result = await repository.controlClassroomMedia(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            runId,
            ...body,
          });
          return { eventId: requireReceipt(result.rows[0]?.id, body.eventId) };
        },
      );
    },
    classroomState(credential: string, runId: string) {
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'run',
            runId,
          );
          const state = (await repository.classroomState(sql, runId)).rows[0]
            ?.state;
          if (!state) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          return state;
        },
      );
    },
    pairPersonalDevice(
      credential: string,
      runId: string,
      body: repository.PersonalPairingInput,
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireWorkspaceSelection(principal);
          const scope = (await repository.resourceScope(sql, 'run', runId))
            .rows[0];
          if (
            !scope ||
            (principal.workspace.state !== 'none' &&
              (principal.workspace.state !== 'resolved' ||
                !classInWorkspace(principal, scope) ||
                (principal.workspace.siteId !== null &&
                  principal.workspace.siteId !== body.siteId)))
          ) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const result = await repository.pairPersonalDevice(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            runId,
            participantId: body.participantId,
            connectionId: body.connectionId,
            clientId: body.clientId,
            siteId: body.siteId,
            category: body.category,
            pairingDigest: createHash('sha256')
              .update(body.pairingToken)
              .digest('hex'),
          });
          return {
            connectionId: requireReceipt(result.rows[0]?.id, body.connectionId),
            runId,
            participantId: body.participantId,
            state: 'connected',
          };
        },
      );
    },
    closeActivity(
      credential: string,
      releaseId: string,
      body: { eventId: string; requestId: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'release',
            releaseId,
          );
          const result = await repository.closeActivity(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            releaseId,
            ...body,
          });
          return { releaseId: requireReceipt(result.rows[0]?.id, releaseId) };
        },
      );
    },
    heartbeatDevice(credential: string, connectionId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'connection',
            connectionId,
          );
          const result = await repository.heartbeatDevice(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            connectionId,
          });
          return {
            connectionId: requireReceipt(result.rows[0]?.id, connectionId),
          };
        },
      );
    },
    disconnectDevice(credential: string, connectionId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'connection',
            connectionId,
          );
          const result = await repository.disconnectDevice(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            connectionId,
          });
          return {
            connectionId: requireReceipt(result.rows[0]?.id, connectionId),
            state: 'disconnected',
          };
        },
      );
    },
    checkoutPresence(
      credential: string,
      presenceId: string,
      body: {
        collectorId: string;
        authorizationId: string;
        eventId: string;
      },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'presence',
            presenceId,
          );
          const result = await repository.checkoutPresence(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            presenceId,
            ...body,
          });
          return {
            presenceId: requireReceipt(result.rows[0]?.id, presenceId),
            eventId: body.eventId,
            state: 'departed',
          };
        },
      );
    },
    changeOccurrence(
      credential: string,
      occurrenceId: string,
      body: repository.ScheduleChangeInput,
      cancel: boolean,
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requireAdministrativeScope(principal);
          const result = await repository.changeOccurrence(
            sql,
            scope,
            occurrenceId,
            body,
            cancel,
          );
          return {
            occurrenceId: requireReceipt(result.rows[0]?.id, occurrenceId),
            state: cancel ? 'cancelled' : 'scheduled',
          };
        },
      );
    },
    assignClassStaff(
      credential: string,
      classId: string,
      body: repository.ClassStaffInput,
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requireAdministrativeScope(principal);
          const result = await repository.assignClassStaff(
            sql,
            scope,
            classId,
            body,
          );
          return {
            assignmentId: requireReceipt(result.rows[0]?.id, body.assignmentId),
            classId,
          };
        },
      );
    },
    scheduleOccurrence(
      credential: string,
      classId: string,
      body: repository.OccurrenceInput,
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requireAdministrativeScope(principal);
          const result = await repository.scheduleOccurrence(
            sql,
            scope,
            classId,
            body,
          );
          return {
            occurrenceId: requireReceipt(result.rows[0]?.id, body.occurrenceId),
            classId,
            eventId: body.eventId,
          };
        },
      );
    },
    reserveRoom(
      credential: string,
      occurrenceId: string,
      body: { spaceId: string; reservationId: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requireAdministrativeScope(principal);
          const siteId = principal.workspace.siteId;
          if (!siteId) {
            throw new ApiError(
              403,
              'context_required',
              'Choose a site before reserving a room.',
            );
          }
          const result = await repository.reserveRoom(
            sql,
            scope,
            occurrenceId,
            siteId,
            body,
          );
          return {
            reservationId: requireReceipt(
              result.rows[0]?.id,
              body.reservationId,
            ),
            occurrenceId,
            spaceId: body.spaceId,
          };
        },
      );
    },
    openDelivery(credential: string, occurrenceId: string, runId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const scope = (
            await repository.deliveryScope(sql, occurrenceId, null)
          ).rows[0];
          requireResourceWorkspace(principal, scope);
          const result = await repository.openDelivery(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            occurrenceId,
            runId,
          });
          return {
            runId: requireReceipt(result.rows[0]?.id, runId),
            occurrenceId,
          };
        },
      );
    },
    finishDelivery(
      credential: string,
      occurrenceId: string,
      body: { runId: string; eventId: string; requestId: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const scope = (
            await repository.deliveryScope(sql, occurrenceId, body.runId)
          ).rows[0];
          requireResourceWorkspace(principal, scope);
          const result = await repository.finishDelivery(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            ...body,
          });
          return {
            runId: requireReceipt(result.rows[0]?.id, body.runId),
            occurrenceId,
          };
        },
      );
    },
    acceptHandoff(
      credential: string,
      blockId: string,
      body: {
        outgoingId: string;
        incomingId: string;
        newPrimaryId: string;
        eventId: string;
        requestId: string;
        reason: string;
      },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const scope = (await repository.supervisionScope(sql, blockId))
            .rows[0];
          requireResourceWorkspace(principal, scope);
          const result = await repository.acceptHandoff(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            blockId,
            ...body,
          });
          return {
            blockId,
            primaryAssignmentId: requireReceipt(
              result.rows[0]?.id,
              body.newPrimaryId,
            ),
          };
        },
      );
    },
    attendanceVerificationContext(credential: string, occurrenceId: string) {
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'occurrence',
            occurrenceId,
          );
          const row = (
            await repository.attendanceVerificationContext(sql, occurrenceId)
          ).rows[0];
          if (!row)
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          return {
            requiresVerification: row.requires_verification,
            runId: row.run_id,
            closesAt: row.closes_at?.toISOString() ?? null,
            verificationOpen: row.verification_open,
          };
        },
      );
    },
    siteSessionAttendanceRoster(
      credential: string,
      path: { operationId: string; siteId: string },
      query: { date: string; limit?: number; cursor?: string },
    ) {
      const limit = limitOf(query.limit);
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireWorkspaceSelection(principal);
          if (
            principal.workspace.state !== 'resolved' ||
            !principal.workspace.operationIds.includes(path.operationId) ||
            principal.workspace.siteId !== path.siteId ||
            !principal.workspace.capabilities.includes('read_attendance')
          ) {
            throw new ApiError(
              403,
              'forbidden',
              'Select the exact authorized attendance site.',
            );
          }
          const rows = await repository.siteSessionAttendanceRoster(
            sql,
            path.operationId,
            path.siteId,
            query.date,
            limit + 1,
            query.cursor ? decodeCursor(query.cursor) : null,
          );
          const page = pageOf(rows.rows, limit, (row) => row.participant_id);
          return {
            items: page.items.map((row) => ({
              participantId: row.participant_id,
              occurrenceId: row.occurrence_id,
              classId: row.class_id,
              classTitle: row.class_title,
              enrollmentId: row.enrollment_id,
              learnerId: row.learner_id,
              givenName: row.given_name,
              familyName: row.family_name,
              startsAt: row.starts_at.toISOString(),
              endsAt: row.ends_at.toISOString(),
              sessionState: row.session_state,
              revisionId: row.revision_id,
              attendanceState: row.attendance_state,
              runId: row.run_id,
              verificationClosesAt:
                row.verification_closes_at?.toISOString() ?? null,
              canRecord: row.can_record,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    sessionAttendanceHistory(
      credential: string,
      occurrenceId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const limit = limitOf(query.limit);
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          if (principal.workspace.state !== 'none') {
            await requireInstructionResourceWorkspace(
              sql,
              principal,
              'occurrence',
              occurrenceId,
            );
          }
          const rows = await repository.sessionAttendanceHistory(
            sql,
            occurrenceId,
            limit + 1,
            query.cursor ? decodeCursor(query.cursor) : null,
            principal.grantKind === 'self'
              ? null
              : principal.representedPersonId,
          );
          const page = pageOf(rows.rows, limit, (row) => row.revision_id);
          return {
            items: page.items.map((row) => ({
              revisionId: row.revision_id,
              participantId: row.participant_id,
              learnerId: row.learner_id,
              state: row.state,
              recordedBy: row.recorded_by,
              observedAt: row.observed_at.toISOString(),
              isCurrent: row.is_current,
              supersedesId: row.supersedes_id,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    recordAttendance(
      credential: string,
      participantId: string,
      body: {
        revisionId: string;
        expectedHead?: string | null;
        state: string;
        runId?: string | null;
        explanation?: string | null;
      },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'participant',
            participantId,
          );
          const row = await repository.recordVerifiedSessionAttendance(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            participantId,
            revisionId: body.revisionId,
            expectedHead: body.expectedHead ?? null,
            state: body.state,
            runId: body.runId ?? null,
            explanation: body.explanation ?? null,
            siteId: explicitSiteSelection(),
          });
          const receipt = row.rows[0];
          if (receipt?.id !== body.revisionId) {
            throw new ApiError(
              503,
              'unavailable',
              'Attendance receipt unavailable.',
            );
          }
          return { participantId, revisionId: receipt.id, state: body.state };
        },
      );
    },
    recordPresence(
      credential: string,
      blockId: string,
      body: { enrollmentId: string; presenceId: string },
      depart: boolean,
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'block',
            blockId,
          );
          const row = await repository.recordPresence(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            blockId,
            enrollmentId: body.enrollmentId,
            presenceId: body.presenceId,
            depart,
          });
          const receipt = row.rows[0];
          if (receipt?.id !== body.presenceId) {
            throw new ApiError(
              503,
              'unavailable',
              'Presence receipt unavailable.',
            );
          }
          const persisted = (await repository.presenceState(sql, receipt.id))
            .rows[0];
          if (!persisted) {
            throw new ApiError(
              503,
              'unavailable',
              'Presence readback unavailable.',
            );
          }
          if (Boolean(persisted.departed_at) !== depart) {
            throw new ApiError(
              409,
              'conflict',
              'Presence is already departed.',
            );
          }
          return {
            presenceId: receipt.id,
            blockId,
            enrollmentId: body.enrollmentId,
            state: depart ? ('departed' as const) : ('present' as const),
          };
        },
      );
    },
    teaching(credential: string, query: { limit?: number; cursor?: string }) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireWorkspaceSelection(principal);
          const visible: Array<repository.ClassRow & { operation_id: string }> =
            [];
          let cursor = after;
          for (;;) {
            const batch = await repository.teachingClasses(sql, 100, cursor);
            if (batch.rows.length === 0) {
              break;
            }
            for (const row of batch.rows) {
              const scope = await classScope(sql, row.id);
              if (scope?.as_teacher && classInWorkspace(principal, scope)) {
                visible.push(row);
              }
              if (visible.length > limit) {
                break;
              }
            }
            cursor = batch.rows[batch.rows.length - 1]?.id ?? cursor;
            if (visible.length > limit || batch.rows.length < 100) {
              break;
            }
          }
          const page = pageOf(visible, limit, (row) => row.id);
          return {
            items: page.items.map((row) => classItem(row)),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    participants(
      credential: string,
      occurrenceId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'occurrence',
            occurrenceId,
          );
          const rows = await repository.sessionParticipants(
            sql,
            occurrenceId,
            limit + 1,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.participant_id);
          return {
            items: page.items.map((row) => ({
              id: row.participant_id,
              enrollmentId: row.enrollment_id,
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    facilitatedSessions(
      credential: string,
      query: { limit?: number; cursor?: string },
    ) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireWorkspaceSelection(principal);
          const visible: repository.FacilitatedSessionRow[] = [];
          let cursor = after;
          while (visible.length <= limit) {
            const batch = await repository.facilitatedSessions(
              sql,
              100,
              cursor,
            );
            for (const row of batch.rows) {
              if (
                principal.workspace.state === 'resolved' &&
                principal.workspace.operationIds.includes(row.operation_id) &&
                (!principal.workspace.operationId ||
                  principal.workspace.operationId === row.operation_id) &&
                (!principal.workspace.siteId ||
                  principal.workspace.siteId === row.site_id)
              ) {
                visible.push(row);
                if (visible.length > limit) break;
              }
            }
            if (batch.rows.length < 100 || visible.length > limit) break;
            cursor = batch.rows[batch.rows.length - 1]?.session_id ?? cursor;
          }
          const page = pageOf(visible, limit, (row) => row.session_id);
          return {
            items: page.items.map((row) => ({
              id: row.session_id,
              classId: row.class_id,
              runId: row.run_id,
              state: row.state,
              title: row.title,
              startsAt: instant(row.starts_at),
              endsAt: instant(row.ends_at),
              actualStart: instant(row.actual_start),
              actualEnd: instant(row.actual_end),
              operationId: row.operation_id,
              siteId: row.site_id,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    learning(credential: string, query: { limit?: number; cursor?: string }) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(database, credential, true, async (sql) => {
        const rows = await repository.learningClasses(sql, limit + 1, after);
        const page = pageOf(rows.rows, limit, (row) => row.enrollment_id);
        return {
          items: page.items.map((row) => classItem(row)),
          nextCursor: page.nextCursor,
        };
      });
    },
    async roster(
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
          const rows = await repository.roster(sql, classId, limit + 1, after);
          const page = pageOf(rows.rows, limit, (item) => item.id);
          return {
            items: page.items.map((item) => ({
              id: item.id,
              personId: item.person_id,
              givenName: item.given_name,
              familyName: item.family_name,
              state: item.state,
              creditMode: item.credit_mode,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    schedule(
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
          const access = await repository.classAccess(sql, classId);
          const row = access.rows[0];
          if (!row) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          if (!row.as_learner) {
            await requireTeacherWorkspace(sql, principal, classId);
          }
          const rows = await repository.schedule(
            sql,
            classId,
            limit + 1,
            after,
          );
          const page = pageOf(rows.rows, limit, (item) => item.id);
          return {
            items: page.items.map((item) => ({
              id: item.id,
              state: item.state,
              deliveryMode: item.delivery_mode,
              title: item.event_title,
              startsAt: instant(item.scheduled_start),
              endsAt: instant(item.scheduled_end),
              actualStart: instant(item.actual_start),
              actualEnd: instant(item.actual_end),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    supervision(
      credential: string,
      query: { limit?: number; cursor?: string },
    ) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireWorkspaceSelection(principal);
          const workspace = principal.workspace;
          const visible: repository.SupervisionRow[] = [];
          let cursor = after;
          while (visible.length <= limit) {
            const batch = await repository.supervision(sql, 100, cursor);
            for (const row of batch.rows) {
              if (
                workspace.state === 'resolved' &&
                workspace.operationIds.includes(row.operation_id) &&
                (!workspace.operationId ||
                  workspace.operationId === row.operation_id)
              ) {
                visible.push(row);
                if (visible.length > limit) break;
              }
            }
            if (batch.rows.length < 100 || visible.length > limit) break;
            cursor = batch.rows[99]!.assignment_id;
          }
          const page = pageOf(visible, limit, (row) => row.assignment_id);
          return {
            items: page.items.map((row) => ({
              id: row.assignment_id,
              blockId: row.block_id,
              operationId: row.operation_id,
              role: row.role,
              spaceName: row.space_name,
              startsAt: instant(row.starts_at),
              endsAt: instant(row.ends_at),
              assignedAt: instant(row.assigned_at),
              releasedAt: instant(row.released_at),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
  };
}
