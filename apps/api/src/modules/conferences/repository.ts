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

export interface SeriesRow extends QueryResultRow {
  id: string;
  operation_id: string;
  organizer_id: string;
  title: string;
  state: string;
  slot_count: string;
}

export interface NoteRow extends QueryResultRow {
  id: string;
  booking_id: string;
  author_id: string;
  body: string;
  visibility: 'staff_private' | 'authorized_participants';
  created_at: Date;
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

export function createSeries(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    seriesId: string;
    operationId: string;
    title: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.create_conference_series($1, $2, $3, $4, $5) AS id`,
    [
      input.sessionId,
      input.digest,
      input.seriesId,
      input.operationId,
      input.title,
    ],
  );
}

export function publishSeries(
  sql: Sql,
  input: { sessionId: string; digest: string; seriesId: string },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.publish_conference_series($1, $2, $3) AS id`,
    [input.sessionId, input.digest, input.seriesId],
  );
}

export function createSlot(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    seriesId: string;
    slotId: string;
    eventId: string;
    calendarId: string;
    title: string;
    startsAt: string;
    endsAt: string;
    capacity: number;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.create_conference_slot(
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      input.seriesId,
      input.slotId,
      input.eventId,
      input.calendarId,
      input.title,
      input.startsAt,
      input.endsAt,
      input.capacity,
    ],
  );
}

export function createSlotRun(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    seriesId: string;
    runId: string;
    calendarId: string;
    title: string;
    firstStartsAt: string;
    slotMinutes: number;
    slotsPerDay: number;
    weeks: number;
    capacity: number;
  },
) {
  return sql.query<{
    slot_id: string;
    event_id: string;
    starts_at: Date;
    ends_at: Date;
  }>(
    `SELECT slot_id, event_id, starts_at, ends_at
     FROM becomuna_auth.create_conference_slot_run(
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
     )`,
    [
      input.sessionId,
      input.digest,
      input.seriesId,
      input.runId,
      input.calendarId,
      input.title,
      input.firstStartsAt,
      input.slotMinutes,
      input.slotsPerDay,
      input.weeks,
      input.capacity,
    ],
  );
}

export function complete(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    bookingId: string;
    noteId: string;
    body: string;
    visibility: 'staff_private' | 'authorized_participants';
    outcome: 'held' | 'no_show';
    followUpActionId: string | null;
    followUpTitle: string | null;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.complete_conference_booking(
       $1, $2, $3, $4, $5, $6, $7, $8, $9
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      input.bookingId,
      input.noteId,
      input.body,
      input.visibility,
      input.outcome,
      input.followUpActionId,
      input.followUpTitle,
    ],
  );
}

export function prepare(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    bookingId: string;
    noteId: string;
    body: string;
    visibility: 'staff_private' | 'authorized_participants';
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.prepare_conference_booking(
       $1, $2, $3, $4, $5, $6
     ) AS id`,
    [
      input.sessionId,
      input.digest,
      input.bookingId,
      input.noteId,
      input.body,
      input.visibility,
    ],
  );
}

export function series(
  sql: Sql,
  operationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<SeriesRow>(
    `SELECT series_id AS id, operation_id, organizer_id, title, state, slot_count
     FROM becomuna_auth.organizer_conference_series($1, $2, $3)`,
    [operationId, limit, after],
  );
}

export function notes(
  sql: Sql,
  bookingId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<NoteRow>(
    `SELECT note_id AS id, booking_id, author_id, body, visibility, created_at
     FROM becomuna_auth.conference_booking_notes($1, $2, $3)`,
    [bookingId, limit, after],
  );
}
