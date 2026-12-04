import type { Database } from '../../foundation/database.js';
import {
  type Principal,
  classInWorkspace,
  classScope,
  requireTeacherWorkspace,
  requireWorkspaceSelection,
  withPrincipal,
  requireCommandAttribution,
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

function requireResourceWorkspace(
  principal: Principal,
  scope:
    | { organization_id: string; operation_id: string; site_id: string | null }
    | undefined,
) {
  requireWorkspaceSelection(principal);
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

// Class-wide administration is operation scoped; a site-only selection
// cannot authorize an operation-wide assignment or calendar mutation.
function requireAdministrativeScope(
  principal: Principal,
  siteSpecific: boolean,
) {
  requireCommandAttribution(principal);
  requireWorkspaceSelection(principal);
  const workspace = principal.workspace;
  if (
    workspace.state !== 'resolved' ||
    !workspace.organizationId ||
    !workspace.operationId ||
    !workspace.operationIds.includes(workspace.operationId) ||
    !workspace.capabilities.includes('write_catalog') ||
    (!siteSpecific && !workspace.organizationWide && workspace.siteId !== null)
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

export function createInstructionService(database: Database) {
  return {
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
          const scope = requireAdministrativeScope(principal, false);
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
          const scope = requireAdministrativeScope(principal, false);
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
          const scope = requireAdministrativeScope(principal, false);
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
          const scope = requireAdministrativeScope(principal, true);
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
    recordAttendance(
      credential: string,
      participantId: string,
      body: { revisionId: string; expectedHead?: string | null; state: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const row = await repository.recordAttendance(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            participantId,
            revisionId: body.revisionId,
            expectedHead: body.expectedHead ?? null,
            state: body.state,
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
