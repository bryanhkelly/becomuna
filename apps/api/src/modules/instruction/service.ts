import { createHash } from 'node:crypto';
import type { Database } from '../../foundation/database.js';
import {
  type Principal,
  classInWorkspace,
  classScope,
  requireTeacherWorkspace,
  withAttributedPrincipal,
  withSessionPrincipal,
  withSessionSql,
  withWorkspacePrincipal,
  requireOrganizationStaffInOperationClass,
  requireResourceInWorkspace,
  siteInWorkspace,
  withCommandAttributionBoundary,
} from '../../foundation/context.js';
import {
  ApiError,
  requireMutationReceipt,
  requireVisibleResult,
} from '../../foundation/errors.js';
import { instant, pageOf, pageInput } from '../../foundation/http.js';
import {
  requireAdministrativeScope,
  requireOperationScope,
  requireSchedulableClass,
} from './class-schedule-service.js';
import * as repository from './repository.js';

function classItem(row: repository.ClassRow, zones: Map<string, string>) {
  return {
    id: row.id,
    title: row.title,
    state: row.state,
    deliveryMode: row.delivery_mode,
    startsAt: instant(row.starts_at),
    endsAt: instant(row.ends_at),
    timezone: zones.get(row.id) ?? null,
  };
}

const instructionReceiptFailure = new ApiError(
  503,
  'unavailable',
  'Instruction command receipt unavailable.',
);

const attendanceReceiptFailure = new ApiError(
  503,
  'unavailable',
  'Attendance receipt unavailable.',
);

const presenceReceiptFailure = new ApiError(
  503,
  'unavailable',
  'Presence receipt unavailable.',
);

function instructionReceipt(actual: string | undefined, expected: string) {
  return requireMutationReceipt(actual, expected, {
    failure: instructionReceiptFailure,
  });
}

function sessionView(
  row: repository.FacilitatedSessionRow,
  timezone: string | undefined,
) {
  return {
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
    timezone: timezone ?? null,
  };
}

export async function requireInstructionResourceWorkspace(
  sql: Parameters<typeof repository.resourceScope>[0],
  principal: Principal,
  kind: Parameters<typeof repository.resourceScope>[1],
  resourceId: string,
) {
  const scope = (await repository.resourceScope(sql, kind, resourceId)).rows[0];
  // A learner without any workspace is authorized by the database through
  // active enrollment; staff keep the workspace boundary.
  requireResourceInWorkspace(principal, scope, { participants: true });
}

// Class-wide administration is operation scoped; a site-only selection
// cannot authorize an operation-wide assignment or calendar mutation.
/** Device administration addresses one site of the selected operation. A
 * workspace narrowed to another site does not reach it; the database
 * decides whether the actor manages devices at that site. */
function requireDeviceSiteScope(principal: Principal, siteId: string) {
  const scope = requireOperationScope(principal, 'manage_devices');
  if (principal.workspace.siteId && principal.workspace.siteId !== siteId) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  return { ...scope, siteId };
}

function isoOrNull(value: Date | null) {
  return value ? new Date(value).toISOString() : null;
}

function requirePlacementScope(
  principal: Principal,
  path: { organizationId: string; operationId: string },
) {
  return requireOrganizationStaffInOperationClass(
    principal,
    path,
    'Staff management is not authorized.',
  );
}

function sessionActivityPlanDto(
  occurrenceId: string,
  rows: repository.SessionActivityPlanRow[],
) {
  return {
    occurrenceId,
    items: rows.map((row) => ({
      sessionActivityId: row.session_activity_id,
      activityId: row.activity_id,
      title: row.title,
      kind: row.kind,
      position: row.position,
    })),
  };
}

async function readSessionActivityPlan(
  sql: Parameters<typeof repository.sessionActivityPlan>[0],
  occurrenceId: string,
) {
  const rows = await repository.sessionActivityPlan(sql, occurrenceId);
  return sessionActivityPlanDto(occurrenceId, rows.rows);
}

export function createInstructionService(database: Database) {
  return {
    placeOperationStaff(
      credential: string,
      path: { organizationId: string; operationId: string },
      body: repository.ClassStaffInput,
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requirePlacementScope(principal, path);
          const result = await repository.placeOperationStaff(sql, scope, body);
          return {
            assignmentId: instructionReceipt(
              result.rows[0]?.id,
              body.assignmentId,
            ),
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
      return withSessionPrincipal(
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
            assignmentId: instructionReceipt(
              result.rows[0]?.id,
              path.assignmentId,
            ),
            operationId: path.operationId,
          };
        },
      );
    },
    createSupervisionBlock(
      credential: string,
      body: { blockId: string; eventId: string; spaceId: string },
    ) {
      return withSessionPrincipal(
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
            blockId: instructionReceipt(result.rows[0]?.id, body.blockId),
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
      return withSessionPrincipal(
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
            supervisionStaffId: instructionReceipt(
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
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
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
            eventId: instructionReceipt(result.rows[0]?.id, body.eventId),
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
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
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
            releaseId: instructionReceipt(result.rows[0]?.id, body.releaseId),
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
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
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
            responseId: instructionReceipt(result.rows[0]?.id, body.responseId),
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
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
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
            evidenceId: instructionReceipt(result.rows[0]?.id, body.evidenceId),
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
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requireDeviceSiteScope(principal, siteId);
          const result = await repository.registerDevice(sql, scope, {
            deviceId: body.deviceId,
            deviceDigest: createHash('sha256')
              .update(body.deviceKey)
              .digest('hex'),
            label: body.label,
            category: body.category,
            managed: body.managed,
          });
          return {
            deviceId: instructionReceipt(result.rows[0]?.id, body.deviceId),
            siteId,
            state: 'active',
          };
        },
      );
    },
    listSiteDevices(credential: string, siteId: string) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const scope = requireDeviceSiteScope(principal, siteId);
          const result = await repository.listSiteDevices(sql, scope);
          return {
            siteId,
            items: result.rows.map((row) => ({
              deviceId: row.device_id,
              label: row.label,
              category: row.category,
              managed: row.managed,
              state: row.state,
              registeredAt: new Date(row.registered_at).toISOString(),
              lastSeenAt: isoOrNull(row.last_seen_at),
              openConnections: row.open_connections,
            })),
          };
        },
      );
    },
    setSiteDeviceState(
      credential: string,
      siteId: string,
      deviceId: string,
      state: 'active' | 'suspended' | 'retired',
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requireDeviceSiteScope(principal, siteId);
          const result = await repository.setSiteDeviceState(
            sql,
            scope,
            deviceId,
            state,
          );
          if (result.rows[0]?.state !== state) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return { siteId, deviceId, state };
        },
      );
    },
    readSiteDevicePolicy(credential: string, siteId: string) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const scope = requireDeviceSiteScope(principal, siteId);
          const row = (await repository.readSiteDevicePolicy(sql, scope))
            .rows[0];
          return {
            siteId,
            policy: row
              ? {
                  policyId: row.policy_id,
                  revision: row.revision,
                  sharedDeviceRequired: row.shared_device_required,
                  managedAssessmentsRequired: row.managed_assessments_required,
                  idleTimeoutMinutes: row.idle_timeout_minutes,
                  allowedCategories: row.allowed_categories,
                  approvedBy: row.approved_by,
                  validFrom: new Date(row.valid_from).toISOString(),
                }
              : null,
          };
        },
      );
    },
    setSiteDevicePolicy(
      credential: string,
      siteId: string,
      body: {
        policyId: string;
        expectedRevision: number;
        sharedDeviceRequired: boolean;
        managedAssessmentsRequired: boolean;
        idleTimeoutMinutes: number;
        allowedCategories: string[];
      },
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requireDeviceSiteScope(principal, siteId);
          const categories = body.allowedCategories.map((value) =>
            value.trim(),
          );
          const result = await repository.setSiteDevicePolicy(sql, scope, {
            ...body,
            allowedCategories: categories,
          });
          const revision = result.rows[0]?.revision;
          if (typeof revision !== 'number') {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return { siteId, policyId: body.policyId, revision };
        },
      );
    },
    setPairing(
      credential: string,
      runId: string,
      body: { pairingToken: string; ttlSeconds?: number },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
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
            runId: instructionReceipt(result.rows[0]?.id, runId),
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
        deviceKey: string;
        pairingToken: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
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
            deviceDigest: createHash('sha256')
              .update(body.deviceKey)
              .digest('hex'),
          });
          return {
            connectionId: instructionReceipt(
              result.rows[0]?.id,
              body.connectionId,
            ),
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
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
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
          return {
            eventId: instructionReceipt(result.rows[0]?.id, body.eventId),
          };
        },
      );
    },
    classroomState(credential: string, runId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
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
    classroomPresentationState(runId: string, pairingToken: string) {
      const pairingDigest = createHash('sha256')
        .update(pairingToken)
        .digest('hex');
      return database.run({ readOnly: true }, async (sql) => {
        const state = (
          await repository.classroomPresentationState(sql, runId, pairingDigest)
        ).rows[0]?.state;
        if (!state) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        return state;
      });
    },
    pairPersonalDevice(
      credential: string,
      runId: string,
      body: repository.PersonalPairingInput,
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = (await repository.resourceScope(sql, 'run', runId))
            .rows[0];
          // The device pairs at the site it reports; an explicitly selected
          // site must match it.
          requireResourceInWorkspace(
            principal,
            scope && { ...scope, site_id: body.siteId },
            { participants: true },
          );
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
            connectionId: instructionReceipt(
              result.rows[0]?.id,
              body.connectionId,
            ),
            runId,
            participantId: body.participantId,
            state: 'connected',
          };
        },
      );
    },
    /** Null unless `joinOnlineSession` would let the caller in now. */
    joinableOnlineRun(credential: string, occurrenceId: string) {
      return withCommandAttributionBoundary(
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
          const run = (
            await repository.joinableOnlineRun(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              occurrenceId,
            })
          ).rows[0];
          return {
            run: run
              ? {
                  runId: run.run_id,
                  deliveryMode: run.delivery_mode,
                  connectionId: run.connection_id,
                }
              : null,
          };
        },
      );
    },
    joinOnlineSession(
      credential: string,
      runId: string,
      body: { connectionId: string; clientId: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = (await repository.resourceScope(sql, 'run', runId))
            .rows[0];
          requireResourceInWorkspace(principal, scope, { participants: true });
          const result = await repository.joinOnlineSession(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            runId,
            connectionId: body.connectionId,
            clientId: body.clientId,
          });
          const joined = result.rows[0];
          return {
            connectionId: instructionReceipt(
              joined?.connection_id,
              body.connectionId,
            ),
            runId,
            participantId: joined?.participant_id ?? '',
            state: 'connected' as const,
          };
        },
      );
    },
    raiseHand(credential: string, connectionId: string, raised: boolean) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'connection',
            connectionId,
          );
          const result = await repository.raiseHand(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            connectionId,
            raised,
          });
          return {
            connectionId: instructionReceipt(result.rows[0]?.id, connectionId),
            raised,
          };
        },
      );
    },
    showResults(credential: string, releaseId: string, shown: boolean) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'release',
            releaseId,
          );
          const result = await repository.showResults(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            releaseId,
            shown,
          });
          return {
            releaseId: instructionReceipt(result.rows[0]?.id, releaseId),
            shown,
          };
        },
      );
    },
    closeActivity(
      credential: string,
      releaseId: string,
      body: { eventId: string; requestId: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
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
          return {
            releaseId: instructionReceipt(result.rows[0]?.id, releaseId),
          };
        },
      );
    },
    heartbeatDevice(credential: string, connectionId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'connection',
            connectionId,
          );
          const input = {
            sessionId: principal.sessionId,
            digest: principal.digest,
            connectionId,
          };
          const online = await repository.heartbeatOnline(sql, input);
          const id =
            online.rows[0]?.id ??
            (await repository.heartbeatDevice(sql, input)).rows[0]?.id;
          return { connectionId: instructionReceipt(id, connectionId) };
        },
      );
    },
    disconnectDevice(credential: string, connectionId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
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
            connectionId: instructionReceipt(result.rows[0]?.id, connectionId),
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
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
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
            presenceId: instructionReceipt(result.rows[0]?.id, presenceId),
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
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requireAdministrativeScope(principal);
          const result = await (
            cancel ? repository.cancelOccurrence : repository.moveOccurrence
          )(sql, scope, occurrenceId, body);
          return {
            occurrenceId: instructionReceipt(result.rows[0]?.id, occurrenceId),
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
      return withSessionPrincipal(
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
            assignmentId: instructionReceipt(
              result.rows[0]?.id,
              body.assignmentId,
            ),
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
      return withSessionPrincipal(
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
            occurrenceId: instructionReceipt(
              result.rows[0]?.id,
              body.occurrenceId,
            ),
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
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = requireAdministrativeScope(principal);
          // Without a chosen site the database uses the room's own.
          const result = await repository.reserveRoom(
            sql,
            scope,
            occurrenceId,
            principal.workspace.siteId,
            body,
          );
          return {
            reservationId: instructionReceipt(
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
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = (
            await repository.deliveryScope(sql, occurrenceId, null)
          ).rows[0];
          requireResourceInWorkspace(principal, scope, { participants: true });
          const result = await repository.openDelivery(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            occurrenceId,
            runId,
          });
          return {
            runId: instructionReceipt(result.rows[0]?.id, runId),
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
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = (
            await repository.deliveryScope(sql, occurrenceId, body.runId)
          ).rows[0];
          requireResourceInWorkspace(principal, scope, { participants: true });
          const result = await repository.finishDelivery(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            ...body,
          });
          return {
            runId: instructionReceipt(result.rows[0]?.id, body.runId),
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
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = (await repository.supervisionScope(sql, blockId))
            .rows[0];
          requireResourceInWorkspace(principal, scope, { participants: true });
          const result = await repository.acceptHandoff(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            blockId,
            ...body,
          });
          return {
            blockId,
            primaryAssignmentId: instructionReceipt(
              result.rows[0]?.id,
              body.newPrimaryId,
            ),
          };
        },
      );
    },
    attendanceVerificationContext(credential: string, occurrenceId: string) {
      return withCommandAttributionBoundary(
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
      const { limit, fetchLimit, after } = pageInput(query);
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          if (
            principal.workspace.state !== 'resolved' ||
            !principal.workspace.operationIds.includes(path.operationId) ||
            principal.workspace.siteId !== path.siteId ||
            // Teachers read the learners of their own sessions here; the
            // database leaves out everybody else.
            !['read_attendance', 'manage_delivery', 'facilitate_room'].some(
              (permission) =>
                principal.workspace.capabilities.includes(permission),
            )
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
            fetchLimit,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.participant_id);
          const reasons = await repository.sessionAbsenceReasons(
            sql,
            page.items.map((row) => row.revision_id),
          );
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
              reason: reasons.get(row.revision_id ?? '') ?? null,
              runId: row.run_id,
              verificationClosesAt:
                row.verification_closes_at?.toISOString() ?? null,
              canRecord: row.can_record,
              desk: row.desk && {
                ...row.desk,
                at: new Date(row.desk.at).toISOString(),
                backAt: row.desk.backAt
                  ? new Date(row.desk.backAt).toISOString()
                  : null,
              },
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
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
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
            fetchLimit,
            after,
            principal.grantKind === 'self'
              ? null
              : principal.representedPersonId,
          );
          const page = pageOf(rows.rows, limit, (row) => row.revision_id);
          const reasons = await repository.sessionAbsenceReasons(
            sql,
            page.items.map((row) => row.revision_id),
          );
          return {
            items: page.items.map((row) => ({
              revisionId: row.revision_id,
              participantId: row.participant_id,
              learnerId: row.learner_id,
              state: row.state,
              reason: reasons.get(row.revision_id) ?? null,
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
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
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
            siteId: principal.workspace.selectedSiteId,
          });
          const receiptId = requireMutationReceipt(
            row.rows[0]?.id,
            body.revisionId,
            { failure: attendanceReceiptFailure },
          );
          return { participantId, revisionId: receiptId, state: body.state };
        },
      );
    },
    recordPresence(
      credential: string,
      blockId: string,
      body: { enrollmentId: string; presenceId: string },
      depart: boolean,
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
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
          const receiptId = requireMutationReceipt(
            row.rows[0]?.id,
            body.presenceId,
            { failure: presenceReceiptFailure },
          );
          const persisted = (await repository.presenceState(sql, receiptId))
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
            presenceId: receiptId,
            blockId,
            enrollmentId: body.enrollmentId,
            state: depart ? ('departed' as const) : ('present' as const),
          };
        },
      );
    },
    sessionSupervision(credential: string, occurrenceId: string) {
      return withSessionPrincipal(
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
          const row = requireVisibleResult(
            (await repository.sessionSupervision(sql, occurrenceId)).rows,
          );
          return {
            occurrenceId: row.occurrence_id,
            eventId: row.event_id,
            deliveryMode: row.delivery_mode,
            startsAt: instant(row.starts_at) as string,
            endsAt: instant(row.ends_at) as string,
            room:
              row.space_id && row.space_name
                ? { spaceId: row.space_id, name: row.space_name }
                : null,
            blockId: row.block_id,
            // Room staffing follows the supervision block, not delivery mode alone.
            supervisionRequired: row.block_id !== null,
            canManage: row.can_manage,
          };
        },
      );
    },
    supervisionBlockStaff(
      credential: string,
      blockId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'block',
            blockId,
          );
          const rows = await repository.supervisionBlockStaff(
            sql,
            blockId,
            fetchLimit,
            after,
          );
          const page = pageOf(
            rows.rows,
            limit,
            (row) => row.supervision_staff_id,
          );
          return {
            items: page.items.map((row) => ({
              supervisionStaffId: row.supervision_staff_id,
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              role: row.role,
              assignedAt: instant(row.assigned_at) as string,
              releasedAt: instant(row.released_at),
              dutyState: row.duty_state,
              replacesId: row.replaces_id,
              isActor: row.person_id === principal.actorPersonId,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    supervisionStaffCandidates(
      credential: string,
      blockId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'block',
            blockId,
          );
          const rows = await repository.supervisionStaffCandidates(
            sql,
            blockId,
            fetchLimit,
            after,
          );
          const page = pageOf(
            rows.rows,
            limit,
            (row) => row.staff_assignment_id,
          );
          return {
            items: page.items.map((row) => ({
              staffAssignmentId: row.staff_assignment_id,
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              staffRole: row.staff_role,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    supervisionBlockPresenceRoster(
      credential: string,
      blockId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'block',
            blockId,
          );
          const rows = await repository.supervisionBlockRoster(
            sql,
            blockId,
            fetchLimit,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.enrollment_id);
          return {
            items: page.items.map((row) => ({
              enrollmentId: row.enrollment_id,
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              presenceId: row.presence_id,
              arrivedAt: instant(row.arrived_at),
              onSite: row.on_site,
              departure: row.departure,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    presenceReleaseCollectors(credential: string, presenceId: string) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'presence',
            presenceId,
          );
          const rows = await repository.presenceReleaseCollectors(
            sql,
            presenceId,
          );
          return {
            items: rows.rows.map((row) => ({
              authorizationId: row.authorization_id,
              collectorId: row.collector_id,
              givenName: row.given_name,
              familyName: row.family_name,
              relationship: row.relationship,
            })),
          };
        },
      );
    },
    teaching(credential: string, query: { limit?: number; cursor?: string }) {
      const { limit, after } = pageInput(query);
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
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
          const zones = await repository.timeZones(
            sql,
            'class',
            page.items.map((row) => row.id),
          );
          return {
            items: page.items.map((row) => classItem(row, zones)),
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
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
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
            fetchLimit,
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
    sessionActivityPlan(credential: string, occurrenceId: string) {
      return withWorkspacePrincipal(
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
          return readSessionActivityPlan(sql, occurrenceId);
        },
      );
    },
    syncSessionActivityPlan(credential: string, occurrenceId: string) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'occurrence',
            occurrenceId,
          );
          // Assigned session staff or catalog administrators; the database
          // decides which, after the workspace boundary above.
          await repository.syncSessionActivityPlan(
            sql,
            principal,
            occurrenceId,
          );
          return readSessionActivityPlan(sql, occurrenceId);
        },
      );
    },
    setSessionActivityPlan(
      credential: string,
      occurrenceId: string,
      activityIds: readonly string[],
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          await requireInstructionResourceWorkspace(
            sql,
            principal,
            'occurrence',
            occurrenceId,
          );
          await repository.setSessionActivityPlan(
            sql,
            principal,
            occurrenceId,
            activityIds,
          );
          return readSessionActivityPlan(sql, occurrenceId);
        },
      );
    },
    staffedSession(credential: string, occurrenceId: string) {
      return withSessionPrincipal(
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
          const row = (await repository.staffedSession(sql, occurrenceId))
            .rows[0];
          if (!row)
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          const zones = await repository.timeZones(sql, 'session', [
            occurrenceId,
          ]);
          return {
            ...sessionView(row, zones.get(occurrenceId)),
            deliveryMode: row.delivery_mode,
          };
        },
      );
    },
    facilitatedSessions(
      credential: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, after } = pageInput(query);
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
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
                siteInWorkspace(principal, row.site_id)
              ) {
                visible.push(row);
                if (visible.length > limit) break;
              }
            }
            if (batch.rows.length < 100 || visible.length > limit) break;
            cursor = batch.rows[batch.rows.length - 1]?.session_id ?? cursor;
          }
          const page = pageOf(visible, limit, (row) => row.session_id);
          const zones = await repository.timeZones(
            sql,
            'session',
            page.items.map((row) => row.session_id),
          );
          return {
            items: page.items.map((row) =>
              sessionView(row, zones.get(row.session_id)),
            ),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    learning(credential: string, query: { limit?: number; cursor?: string }) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.learningClasses(sql, fetchLimit, after);
        const page = pageOf(rows.rows, limit, (row) => row.enrollment_id);
        const zones = await repository.timeZones(
          sql,
          'class',
          page.items.map((row) => row.id),
        );
        return {
          items: page.items.map((row) => classItem(row, zones)),
          nextCursor: page.nextCursor,
        };
      });
    },
    async roster(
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
          const rows = await repository.roster(sql, classId, fetchLimit, after);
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
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          // The people of the class, and staff who place its sessions.
          const access = await repository.classAccess(sql, classId);
          const row = access.rows[0];
          if (!row) {
            await requireSchedulableClass(sql, principal, classId);
          } else if (!row.as_learner) {
            await requireTeacherWorkspace(sql, principal, classId);
          }
          const rows = await repository.schedule(
            sql,
            classId,
            fetchLimit,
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
              timezone: item.time_zone,
              place: item.place,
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
      const { limit, after } = pageInput(query);
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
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
          const zones = await repository.timeZones(
            sql,
            'duty',
            page.items.map((row) => row.assignment_id),
          );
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
              timezone: zones.get(row.assignment_id) ?? null,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
  };
}
