import type { Database } from '../../foundation/database.js';
import {
  requireCommandAttribution,
  withPrincipal,
} from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import {
  decodeCursor,
  instant,
  limitOf,
  pageOf,
} from '../../foundation/http.js';
import * as repository from './repository.js';

export function createNotificationService(database: Database) {
  return {
    list(credential: string, query: { limit?: number; cursor?: string }) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(database, credential, true, async (sql) => {
        const result = await repository.listNotifications(
          sql,
          limit + 1,
          after,
        );
        const page = pageOf(result.rows, limit, (row) => row.id);
        return {
          items: page.items.map((row) => ({
            id: row.id,
            eventKind: row.event_kind,
            bookingId: row.booking_id,
            state: row.state,
            createdAt: instant(row.created_at),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    process(credential: string, limit: number) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const result = await repository.processNotifications(
            sql,
            principal.sessionId,
            principal.digest,
            limit,
          );
          const row = result.rows[0];
          if (!row) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return { processed: row.processed };
        },
      );
    },
    markRead(credential: string, notificationId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const result = await repository.readNotification(
            sql,
            principal.sessionId,
            principal.digest,
            notificationId,
          );
          const row = result.rows[0];
          if (!row) {
            throw new ApiError(
              500,
              'internal_error',
              'An unexpected error occurred.',
            );
          }
          return { id: row.id, state: 'read' as const };
        },
      );
    },
  };
}
