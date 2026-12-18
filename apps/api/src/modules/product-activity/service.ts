import {
  withSessionPrincipal,
  type Principal,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError, requireSingleMutationRow } from '../../foundation/errors.js';
import { parseActivityBatch } from './contracts.js';
import {
  eraseMyProductActivity,
  exportMyProductActivity,
  readCurrentProductActivity,
  recordProductActivity,
} from './repository.js';

/** Initial activation must remain personal-only until institutional scope and
 * policy are implemented. A represented subject is never the observing actor. */
export function requirePersonalActivityPrincipal(
  principal: Pick<
    Principal,
    'actorPersonId' | 'representedPersonId' | 'grantKind' | 'workspace'
  >,
) {
  if (
    principal.grantKind !== 'self' ||
    principal.actorPersonId !== principal.representedPersonId ||
    principal.workspace.state !== 'none'
  ) {
    throw new ApiError(
      403,
      'context_required',
      'A personal activity context is required.',
    );
  }
}

export function createProductActivityService(database: Database) {
  return {
    ingest(credential: string, value: unknown) {
      const batch = parseActivityBatch(value);
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requirePersonalActivityPrincipal(principal);
          if (
            principal.sessionId !== batch.sessionId ||
            principal.grantId !== batch.grantId
          ) {
            throw new ApiError(
              409,
              'conflict',
              'The activity context changed.',
            );
          }
          const items: { eventId: string; id: string }[] = [];
          // All receipts are committed together. Retrying the exact batch returns
          // the original database IDs; a changed replay rolls back the batch.
          for (const event of batch.events) {
            const result = await recordProductActivity(
              sql,
              principal,
              batch.clientInstanceId,
              event,
            );
            const row = requireSingleMutationRow(result.rows);
            if (!row.id)
              throw new ApiError(
                500,
                'internal_error',
                'An activity receipt was not returned.',
              );
            items.push({ eventId: event.eventId, id: row.id });
          }
          return { items };
        },
      );
    },
    listCurrent(credential: string, limit = 50) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 99) {
        throw new ApiError(
          400,
          'invalid_request',
          'The activity limit is invalid.',
        );
      }
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requirePersonalActivityPrincipal(principal);
          const result = await readCurrentProductActivity(
            sql,
            principal.digest,
            limit,
          );
          return {
            items: result.rows.map((row) => ({
              id: row.id,
              kind: row.event_kind,
              pageId: row.page_id,
              actionId: row.action_id,
              receivedAt: row.received_at.toISOString(),
            })),
          };
        },
      );
    },
    /** Erase every observation of the calling person, in all sessions. */
    /** Every retained observation of the person, oldest first, as a
     * downloadable record. The export itself is audited. */
    exportMine(credential: string) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requirePersonalActivityPrincipal(principal);
          const result = await exportMyProductActivity(sql, principal);
          return {
            exportedAt: new Date().toISOString(),
            retentionDays: 90,
            events: result.rows.map((row) => ({
              id: row.id,
              sessionId: row.auth_session_id,
              kind: row.event_kind,
              pageId: row.page_id,
              ...(row.action_id ? { actionId: row.action_id } : {}),
              receivedAt: row.received_at.toISOString(),
            })),
          };
        },
      );
    },
    eraseMine(credential: string) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requirePersonalActivityPrincipal(principal);
          const result = await eraseMyProductActivity(sql, principal);
          const erased = result.rows[0]?.erased;
          if (typeof erased !== 'number') {
            throw new ApiError(
              500,
              'internal_error',
              'Activity erasure could not be confirmed.',
            );
          }
          return { erasedCount: erased };
        },
      );
    },
  };
}
