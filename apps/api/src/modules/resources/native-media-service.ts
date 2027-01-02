import { randomUUID } from 'node:crypto';
import type { Database, Sql } from '../../foundation/database.js';
import {
  requireResourceInWorkspace,
  withAttributedPrincipal,
  withManageOrganizationCommand,
} from '../../foundation/context.js';
import {
  ApiError,
  requireMutationReceipt,
  requireSingleMutationRow,
} from '../../foundation/errors.js';
import type { NativeLiveKitBinding } from './native-livekit-account.js';
import * as repository from './repository.js';

type OccurrenceWork<T> = (
  sql: Sql,
  command: repository.ResourceCommand,
  operationId: string,
  siteId: string | null,
) => Promise<T>;

/** The occurrence's own organization and operation scope the command. */
function withOccurrence<T>(
  database: Database,
  credential: string,
  occurrenceId: string,
  readOnly: boolean,
  work: OccurrenceWork<T>,
) {
  return withAttributedPrincipal(
    database,
    credential,
    readOnly,
    async (sql, principal) => {
      const scope = (await repository.occurrenceScope(sql, occurrenceId))
        .rows[0];
      requireResourceInWorkspace(principal, scope, { participants: true });
      return work(
        sql,
        {
          sessionId: principal.sessionId,
          digest: principal.digest,
          organizationId: scope.organization_id,
        },
        scope.operation_id,
        principal.workspace.selectedSiteId,
      );
    },
  );
}

function usageView(
  organizationId: string,
  row: repository.NativeMediaUsageRow,
) {
  return {
    organizationId,
    periodStart: new Date(row.period_start).toISOString(),
    periodEnd: new Date(row.period_end).toISOString(),
    usedMinutes: row.used_minutes,
    monthlyParticipantMinutes: row.cap_minutes,
    state: row.state,
    revision: row.revision,
  };
}

function iso(value: Date | null | undefined) {
  return value ? new Date(value).toISOString() : null;
}

export function createNativeMediaService(
  database: Database,
  binding: NativeLiveKitBinding | undefined,
) {
  const configured = binding !== undefined;

  return {
    meetingStatus(credential: string, occurrenceId: string) {
      // The status read calls the eligibility resolver, which is volatile.
      return withOccurrence(
        database,
        credential,
        occurrenceId,
        false,
        async (sql, command, operationId, siteId) => {
          const row = (
            await repository.classSessionMeetingStatus(
              sql,
              command,
              occurrenceId,
              operationId,
              siteId,
            )
          ).rows[0];
          if (!row) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          return {
            occurrenceId,
            meetingKind: row.meeting_kind,
            canJoin: row.can_join,
            canManage: row.can_manage,
            nativeAvailable: row.native_available && configured,
          };
        },
      );
    },

    provision(credential: string, occurrenceId: string) {
      return withOccurrence(
        database,
        credential,
        occurrenceId,
        false,
        async (sql, command, operationId, siteId) => {
          if (!configured) {
            throw new ApiError(
              503,
              'unavailable',
              'Online video is not available.',
            );
          }
          const result = await repository.provisionClassSessionNativeMeeting(
            sql,
            command,
            occurrenceId,
            operationId,
            siteId,
          );
          const { id: associationId } = requireSingleMutationRow(result.rows);
          return { occurrenceId, associationId };
        },
      );
    },

    detach(credential: string, occurrenceId: string) {
      return withOccurrence(
        database,
        credential,
        occurrenceId,
        false,
        async (sql, command, operationId, siteId) => {
          const result = await repository.detachClassSessionNativeMeeting(
            sql,
            command,
            occurrenceId,
            operationId,
            siteId,
          );
          const { id: associationId } = requireSingleMutationRow(result.rows);
          return { occurrenceId, associationId };
        },
      );
    },

    readAccount(credential: string, organizationId: string) {
      return withManageOrganizationCommand(
        database,
        credential,
        organizationId,
        true,
        async (sql, command) => {
          const row = (await repository.readNativeMediaAccount(sql, command))
            .rows[0];
          return {
            organizationId,
            configured,
            // Every organization has online video until a manager turns it off.
            state: row?.state ?? (configured ? 'active' : 'inactive'),
            activatedAt: iso(row?.authorized_at),
            revokedAt: iso(row?.revoked_at),
          };
        },
      );
    },

    activateAccount(credential: string, organizationId: string) {
      return withManageOrganizationCommand(
        database,
        credential,
        organizationId,
        false,
        async (sql, command) => {
          if (!configured) {
            throw new ApiError(
              503,
              'unavailable',
              'Online video is not configured.',
            );
          }
          // The organization's own account record on the platform project.
          const current = (
            await repository.readNativeMediaAccount(sql, command)
          ).rows[0];
          const connectionId = current?.connection_id ?? randomUUID();
          const result = await repository.activateNativeMediaAccount(
            sql,
            command,
            connectionId,
          );
          requireMutationReceipt(result.rows[0]?.id, connectionId);
          const row = (await repository.readNativeMediaAccount(sql, command))
            .rows[0];
          return {
            organizationId,
            configured: true,
            state: row?.state ?? 'active',
            activatedAt: iso(row?.authorized_at),
            revokedAt: iso(row?.revoked_at),
          };
        },
      );
    },

    revokeAccount(credential: string, organizationId: string) {
      return withManageOrganizationCommand(
        database,
        credential,
        organizationId,
        false,
        async (sql, command) => {
          const current = (
            await repository.readNativeMediaAccount(sql, command)
          ).rows[0];
          // Turning it off before its first meeting needs a record to keep that.
          const connectionId = current?.connection_id ?? randomUUID();
          if (!current) {
            const result = await repository.activateNativeMediaAccount(
              sql,
              command,
              connectionId,
            );
            requireMutationReceipt(result.rows[0]?.id, connectionId);
          }
          await repository.revokeNativeMediaAccount(sql, command, connectionId);
          const row = (await repository.readNativeMediaAccount(sql, command))
            .rows[0];
          return {
            organizationId,
            configured,
            state: row?.state ?? 'revoked',
            activatedAt: iso(row?.authorized_at),
            revokedAt: iso(row?.revoked_at),
          };
        },
      );
    },

    readUsage(credential: string, organizationId: string) {
      return withManageOrganizationCommand(
        database,
        credential,
        organizationId,
        false,
        async (sql, command) =>
          usageView(
            organizationId,
            requireSingleMutationRow(
              (await repository.readNativeMediaUsage(sql, command)).rows,
            ),
          ),
      );
    },

    setUsageCap(
      credential: string,
      organizationId: string,
      monthlyParticipantMinutes: number | null,
      revision: number,
    ) {
      return withManageOrganizationCommand(
        database,
        credential,
        organizationId,
        false,
        async (sql, command) =>
          usageView(
            organizationId,
            requireSingleMutationRow(
              (
                await repository.setNativeMediaUsageCap(
                  sql,
                  command,
                  monthlyParticipantMinutes,
                  revision,
                )
              ).rows,
            ),
          ),
      );
    },
  };
}
