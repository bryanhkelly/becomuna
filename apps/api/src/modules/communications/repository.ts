import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';

export interface NotificationRow extends QueryResultRow {
  id: string;
  person_id: string;
  kind: string;
  state: 'unread' | 'read' | 'archived';
  payload: Record<string, unknown>;
  created_at: Date;
}

/** Only restricted becomuna_auth functions; never query notification tables as app. */
export function listNotifications(
  sql: Sql,
  limit: number,
  after: string | null,
) {
  return sql.query<NotificationRow>(
    `SELECT id, person_id, kind, state, payload, created_at
       FROM becomuna_auth.my_notifications($1, $2)`,
    [limit, after],
  );
}

export function enqueueConferenceBooking(
  sql: Sql,
  input: { bookingId: string; notificationId: string },
) {
  return sql.query<{ id: string; state: 'unread' | 'read' | 'archived' }>(
    `SELECT notification_id AS id, notification_state AS state
       FROM becomuna_auth.enqueue_conference_booking_notification($1, $2)`,
    [input.bookingId, input.notificationId],
  );
}

export function markRead(sql: Sql, notificationId: string) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.mark_my_notification_read($1) AS id`,
    [notificationId],
  );
}
