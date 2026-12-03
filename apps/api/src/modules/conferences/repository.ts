import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';

export interface DependentRow extends QueryResultRow {
  id: string;
  person_id: string;
  given_name: string;
  family_name: string;
  valid_from: Date;
  valid_to: Date | null;
}

export interface SlotRow extends QueryResultRow {
  id: string;
  series_id: string;
  title: string;
  starts_at: Date;
  ends_at: Date;
  capacity: number;
  booked: number;
  remaining: number;
}

export interface BookingRow extends QueryResultRow {
  id: string;
  series_id: string;
  title: string;
  state: string;
  learner_id: string;
  starts_at: Date;
  ends_at: Date;
}

export function dependents(sql: Sql, limit: number, after: string | null) {
  return sql.query<DependentRow>(
    `SELECT authority_id AS id, person_id, given_name, family_name, valid_from, valid_to
     FROM becomuna_auth.my_dependents($1, $2)`,
    [limit, after],
  );
}

export function slots(
  sql: Sql,
  learnerId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<SlotRow>(
    `SELECT slot_id AS id, series_id, title, starts_at, ends_at, capacity, booked, remaining
     FROM becomuna_auth.available_conference_slots($1, $2, $3)`,
    [learnerId, limit, after],
  );
}

export function bookings(sql: Sql, limit: number, after: string | null) {
  return sql.query<BookingRow>(
    `SELECT booking_id AS id, series_id, title, state, learner_id, starts_at, ends_at
     FROM becomuna_auth.my_conferences($1, $2)`,
    [limit, after],
  );
}

export function book(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    slotId: string;
    learnerId: string;
    bookingId: string;
    replaceId: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.book_conference($1, $2, $3, $4, $5, $6) AS id`,
    [
      input.sessionId,
      input.digest,
      input.slotId,
      input.learnerId,
      input.bookingId,
      input.replaceId,
    ],
  );
}

export function cancel(
  sql: Sql,
  input: { sessionId: string; digest: string; bookingId: string },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.cancel_conference($1, $2, $3) AS id`,
    [input.sessionId, input.digest, input.bookingId],
  );
}
