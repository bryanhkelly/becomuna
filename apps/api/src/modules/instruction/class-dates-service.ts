import type { QueryResultRow } from 'pg';
import { withSessionPrincipal } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { requireVisibleResult } from '../../foundation/errors.js';
import {
  clashItem,
  requireAdministrativeScope,
  requireSchedulableClass,
  type ClashRow,
} from './class-schedule-service.js';

type Place = 'in_person' | 'online' | null;
type Problem =
  | 'class_closed'
  | 'outside_class'
  | 'already_scheduled'
  | 'no_teacher'
  | 'no_such_time'
  | 'in_the_past'
  | 'staff_not_assigned'
  | 'room_taken'
  | 'room_too_small';

interface Slot {
  weekday: number;
  startTime: string;
  endTime?: string;
  place?: 'in_person' | 'online';
}
interface SessionDate {
  date: string;
  startTime: string;
}
interface SessionTimes {
  sessionId: string;
  expectedStart: string;
  expectedEnd: string;
}

interface Setup {
  deliveryMode: string;
  plans: {
    key: string;
    mode: string;
    sessions: {
      number: number;
      title: string;
      minutes: number;
      lessons: string[];
      startsAt: string | null;
    }[];
  }[];
  upcoming: {
    sessionId: string;
    title: string;
    startsAt: string;
    endsAt: string;
    place: Place;
    planned: boolean;
    changeable: boolean;
    room: string | null;
    lessons: string[];
  }[];
  upcomingComplete: boolean;
}

interface DateRow extends QueryResultRow {
  day: string;
  clock: string;
  starts_at: Date;
  ends_at: Date;
  place: Place;
  problem: Problem | null;
  chosen: boolean;
  clashes: (Omit<ClashRow, 'starts_at' | 'ends_at'> & {
    starts_at: string | null;
    ends_at: string | null;
  })[];
  item: {
    number?: number;
    title: string;
    minutes?: number;
    lessons?: string[];
    sessionId?: string;
    startsAt?: string;
    endsAt?: string;
  } | null;
}

/** Times on the clock of the class, as the database compares them. */
const localTimes = (dates: SessionDate[] = []) =>
  dates.map(({ date, startTime }) => `${date} ${startTime}`);
/** A time from JSON, as every other time is written. */
const moment = (value: string) => new Date(value).toISOString();
const optionalMoment = (value: string | null | undefined) =>
  value ? moment(value) : null;

/** Setting up, changing and cancelling the dates of a class together. */
export function createClassDatesService(database: Database) {
  return {
    setup(credential: string, classId: string) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireSchedulableClass(sql, principal, classId);
          const { rows } = await sql.query<{ setup: Setup }>(
            `SELECT setup FROM becomuna_auth.class_date_setup($1) setup
             WHERE setup IS NOT NULL`,
            [classId],
          );
          const { setup } = requireVisibleResult(rows);
          return {
            ...setup,
            plans: setup.plans.map((plan) => ({
              ...plan,
              sessions: plan.sessions.map((session) => ({
                ...session,
                startsAt: optionalMoment(session.startsAt),
              })),
            })),
            upcoming: setup.upcoming.map((session) => ({
              ...session,
              startsAt: moment(session.startsAt),
              endsAt: moment(session.endsAt),
            })),
          };
        },
      );
    },
    check(
      credential: string,
      classId: string,
      body: {
        slots: Slot[];
        firstDate: string;
        lastDate?: string;
        sessions?: number;
        timezone: string;
        skipDates?: SessionDate[];
        includeDates?: SessionDate[];
        planKey?: string;
        sessionIds?: string[];
        spaceId?: string;
      },
    ) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireSchedulableClass(sql, principal, classId);
          const { rows } = await sql.query<DateRow>(
            `SELECT to_char(occurs_at,'YYYY-MM-DD') AS day, to_char(occurs_at,'HH24:MI') AS clock, starts_at, ends_at, place, problem, chosen, clashes, item
             FROM becomuna_auth.class_dates_check($1,$2,$3,$4,$5,$6,$7::timestamp[],$8::timestamp[],$9,$10,$11)
             ORDER BY occurs_at`,
            [
              classId,
              JSON.stringify(body.slots),
              body.firstDate,
              body.lastDate ?? null,
              body.sessions ?? null,
              body.timezone,
              localTimes(body.skipDates),
              localTimes(body.includeDates),
              body.planKey ?? null,
              body.sessionIds ?? null,
              body.spaceId ?? null,
            ],
          );
          return {
            items: rows.map((row) => ({
              date: row.day,
              startTime: row.clock,
              startsAt: row.starts_at.toISOString(),
              endsAt: row.ends_at.toISOString(),
              place: row.place,
              chosen: row.chosen,
              problem: row.problem,
              clashes: row.clashes.map((clash) =>
                clashItem({
                  ...clash,
                  starts_at: clash.starts_at && new Date(clash.starts_at),
                  ends_at: clash.ends_at && new Date(clash.ends_at),
                } as ClashRow),
              ),
              plannedSession: row.item?.number ?? null,
              title: row.item?.title ?? null,
              minutes: row.item?.minutes ?? null,
              lessons: row.item?.lessons ?? [],
              sessionId: row.item?.sessionId ?? null,
              movesFrom: optionalMoment(row.item?.startsAt),
              movesFromEnd: optionalMoment(row.item?.endsAt),
            })),
          };
        },
      );
    },
    create(
      credential: string,
      classId: string,
      patternId: string,
      body: {
        calendarId?: string;
        title?: string;
        slots: Slot[];
        dates: (SessionDate & { plannedSession?: number })[];
        timezone: string;
        planKey?: string;
        spaceId?: string;
        acceptedClashes?: string[];
      },
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const { sessionId, digest, organizationId, operationId } =
            requireAdministrativeScope(principal);
          const { rows } = await sql.query<{
            session_count: number;
            repeated: boolean;
          }>(
            `SELECT session_count, repeated
             FROM becomuna_auth.create_class_dates(
               $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
            [
              sessionId,
              digest,
              patternId,
              classId,
              body.calendarId ?? null,
              body.title ?? null,
              JSON.stringify(body.slots),
              JSON.stringify(body.dates),
              body.timezone,
              body.planKey ?? null,
              body.spaceId ?? null,
              organizationId,
              operationId,
              body.acceptedClashes ?? [],
            ],
          );
          const created = requireVisibleResult(rows);
          return {
            patternId,
            sessions: created.session_count,
            repeated: created.repeated,
          };
        },
      );
    },
    change(
      credential: string,
      classId: string,
      body: {
        slots: Slot[];
        sessions: (SessionTimes & SessionDate)[];
        timezone: string;
        acceptedClashes?: string[];
      },
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const { sessionId, digest, organizationId, operationId } =
            requireAdministrativeScope(principal);
          const { rows } = await sql.query<{ changed: number }>(
            'SELECT changed FROM becomuna_auth.change_class_dates($1,$2,$3,$4,$5,$6,$7,$8,$9)',
            [
              sessionId,
              digest,
              classId,
              JSON.stringify(body.sessions),
              JSON.stringify(body.slots),
              body.timezone,
              organizationId,
              operationId,
              body.acceptedClashes ?? [],
            ],
          );
          return { changed: requireVisibleResult(rows).changed };
        },
      );
    },
    lessonOrder(
      credential: string,
      classId: string,
      cancelSessionIds: string[],
    ) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireSchedulableClass(sql, principal, classId);
          const { rows } = await sql.query<{
            session_id: string | null;
            starts_at: Date | null;
            session_number: number;
            title: string;
            lesson_titles: string[];
            moves: boolean;
          }>(
            `SELECT session_id, starts_at, session_number, title, lesson_titles, moves
             FROM becomuna_auth.class_lesson_order_check($1,$2)`,
            [classId, cancelSessionIds],
          );
          return {
            items: rows.map((row) => ({
              plannedSession: row.session_number,
              title: row.title,
              lessons: row.lesson_titles,
              sessionId: row.session_id,
              startsAt: row.starts_at?.toISOString() ?? null,
              moves: row.moves,
            })),
          };
        },
      );
    },
    cancel(
      credential: string,
      classId: string,
      body: { sessions: SessionTimes[]; moveLessons: boolean },
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const { sessionId, digest, organizationId, operationId } =
            requireAdministrativeScope(principal);
          const { rows } = await sql.query<{
            cancelled: number;
            lessons_moved: number;
            without_date: number;
          }>(
            `SELECT cancelled, lessons_moved, without_date
             FROM becomuna_auth.cancel_class_dates($1,$2,$3,$4,$5,$6,$7)`,
            [
              sessionId,
              digest,
              classId,
              JSON.stringify(body.sessions),
              body.moveLessons,
              organizationId,
              operationId,
            ],
          );
          const done = requireVisibleResult(rows);
          return {
            cancelled: done.cancelled,
            lessonsMoved: done.lessons_moved,
            withoutDate: done.without_date,
          };
        },
      );
    },
    staffClashes(
      credential: string,
      classId: string,
      query: { personId: string; from?: string; to?: string },
    ) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireSchedulableClass(sql, principal, classId);
          const { rows } = await sql.query<{
            session_id: string;
            session_title: string;
            starts_at: Date;
            ends_at: Date;
            other_title: string | null;
          }>(
            `SELECT session_id, session_title, starts_at, ends_at, other_title
             FROM becomuna_auth.class_staff_clashes($1,$2,$3,$4)`,
            [classId, query.personId, query.from ?? null, query.to ?? null],
          );
          return {
            items: rows.map((row) => ({
              sessionId: row.session_id,
              title: row.session_title,
              startsAt: row.starts_at.toISOString(),
              endsAt: row.ends_at.toISOString(),
              otherTitle: row.other_title,
            })),
          };
        },
      );
    },
  };
}
