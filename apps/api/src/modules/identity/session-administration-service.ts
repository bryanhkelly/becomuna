import { withCommandAttributionBoundary } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError, requireMutationReceipt } from '../../foundation/errors.js';
import { pageInput, pageOf } from '../../foundation/http.js';
import * as repository from './session-administration-repository.js';

/** Account ownership is independent of the selected institutional workspace.
 * Authorization uses the authenticated self grant, not a represented subject
 * or an organization administrator's permissions. */
export function createSessionAdministrationService(database: Database) {
  return {
    list(credential: string, query: { limit?: number; cursor?: string }) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const result = await repository.listAccountSessions(
            sql,
            principal,
            fetchLimit,
            after,
          );
          return pageOf(
            result.rows.map((row) => ({
              id: row.id,
              authenticationMethod: row.authentication_method,
              authenticatedAt: row.authenticated_at.toISOString(),
              lastRecordedActivityAt: row.last_activity_at.toISOString(),
              expiresAt: row.expires_at.toISOString(),
              current: row.current_session,
              managedDevice: row.managed_device,
              sharedDevice: row.shared_device,
            })),
            limit,
            (row) => row.id,
          );
        },
      );
    },
    revokeOther(credential: string, target: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          if (target === principal.sessionId) {
            throw new ApiError(
              409,
              'conflict',
              'Use current-session sign-out to end this session.',
            );
          }
          const result = await repository.revokeOtherAccountSession(
            sql,
            principal,
            target,
          );
          requireMutationReceipt(result.rows[0]?.id, target, { exact: true });
        },
      );
    },
    revokeAllOther(credential: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.revokeOtherAccountSessions(
            sql,
            principal,
          );
          const revoked = result.rows[0]?.revoked;
          if (typeof revoked !== 'number') {
            throw new ApiError(
              500,
              'internal_error',
              'Other sessions could not be confirmed as signed out.',
            );
          }
          return { revokedCount: revoked };
        },
      );
    },
    /** The most recent observations recorded by one of the caller's own
     * sessions, newest first. */
    sessionActivity(credential: string, target: string, limit: number) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const result = await repository.listSessionActivity(
            sql,
            principal,
            target,
            limit,
          );
          return {
            data: result.rows.map((row) => ({
              id: row.id,
              kind: row.event_kind,
              pageId: row.page_id,
              ...(row.action_id ? { actionId: row.action_id } : {}),
              receivedAt: row.received_at.toISOString(),
            })),
          };
        },
      );
    },
    /** Idle state of the calling session; `record` is the explicit
     * stay-signed-in action and records activity before reporting. */
    idleState(credential: string, record: boolean) {
      return withCommandAttributionBoundary(
        database,
        credential,
        !record,
        async (sql, principal) => {
          const result = await repository.currentSessionIdleState(
            sql,
            principal,
            record,
          );
          const row = result.rows[0];
          if (!row) {
            throw new ApiError(
              401,
              'unauthenticated',
              'Authentication is required.',
            );
          }
          return {
            lastRecordedActivityAt: row.last_activity_at.toISOString(),
            idleTimeoutMinutes: row.idle_timeout_minutes,
            idleExpiresAt: row.idle_expires_at?.toISOString() ?? null,
          };
        },
      );
    },
    /** The caller's own sign-in devices, most recently seen first. */
    devices(credential: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const result = await repository.listSignInDevices(sql, principal);
          return {
            data: result.rows.map((row) => ({
              id: row.id,
              label: row.label,
              firstSeenAt: row.first_seen_at.toISOString(),
              lastSeenAt: row.last_seen_at.toISOString(),
              current: row.current_device,
              activeSessions: row.active_sessions,
            })),
          };
        },
      );
    },
    renameDevice(credential: string, device: string, label: string | null) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const trimmed = label?.trim() || null;
          const result = await repository.renameSignInDevice(
            sql,
            principal,
            device,
            trimmed,
          );
          requireMutationReceipt(result.rows[0]?.id, device, { exact: true });
          return { id: device, label: trimmed };
        },
      );
    },
    /** Signs the device out and forgets it; needs a recent confirmation. */
    forgetDevice(credential: string, device: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.forgetSignInDevice(
            sql,
            principal,
            device,
          );
          return { revokedCount: revokedOf(result.rows[0]?.revoked) };
        },
      );
    },
    /** "This wasn't me": signs out the reported sign-in and its device and
     * forgets the device; needs a recent confirmation. */
    reportUnrecognized(credential: string, reported: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          if (reported === principal.sessionId) {
            throw new ApiError(
              409,
              'conflict',
              'The current sign-in cannot be reported.',
            );
          }
          const result = await repository.reportUnrecognizedSignIn(
            sql,
            principal,
            reported,
          );
          return { revokedCount: revokedOf(result.rows[0]?.revoked) };
        },
      );
    },
  };
}

function revokedOf(value: number | undefined) {
  if (typeof value !== 'number') {
    throw new ApiError(
      500,
      'internal_error',
      'The sign-out could not be confirmed.',
    );
  }
  return value;
}
