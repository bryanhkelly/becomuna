import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';

export interface NotificationRow extends QueryResultRow {
  id: string;
  event_kind: 'conference.booked' | 'conference.cancelled';
  booking_id: string;
  state: 'unread' | 'read';
  created_at: Date;
}

export function listNotifications(
  sql: Sql,
  limit: number,
  after: string | null,
) {
  return sql.query<NotificationRow>(
    'SELECT id, event_kind, booking_id, state, created_at FROM becomuna_auth.ws07_my_conference_notifications($1, $2)',
    [limit, after],
  );
}

export function processNotifications(
  sql: Sql,
  sessionId: string,
  digest: string,
  limit: number,
) {
  return sql.query<{ processed: number }>(
    'SELECT becomuna_auth.ws07_process_conference_notifications($1, $2, $3) AS processed',
    [sessionId, digest, limit],
  );
}

export function readNotification(
  sql: Sql,
  sessionId: string,
  digest: string,
  notificationId: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.ws07_read_conference_notification($1, $2, $3) AS id',
    [sessionId, digest, notificationId],
  );
}
