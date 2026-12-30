import type { QueryResultRow } from 'pg';
import { withAttributedPrincipal } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { pageInput, pageOf } from '../../foundation/http.js';

interface SessionRow extends QueryResultRow {
  occurrence_id: string;
  class_title: string;
  starts_at: Date;
  ends_at: Date;
  site_name: string | null;
  attended: number;
  waiting: number;
  confirmed_minutes: number;
}

interface RosterRow extends QueryResultRow {
  participant_id: string;
  learner_name: string;
  attendance_id: string;
  attendance_state: string;
  proposed_minutes: number | null;
  time_id: string | null;
  minutes: number | null;
  note: string | null;
  confirmed_by: string | null;
  confirmed_at: Date | null;
  waiting: boolean;
  may_confirm: boolean;
}

export interface HoursEntry {
  participantId: string;
  attendanceId: string;
  previousId?: string | null;
  minutes: number;
  reason?: string | null;
}

/** Hours a site leader confirms from the attendance teachers take. The
 * database decides who may confirm which session. */
export function createLearningHoursService(database: Database) {
  return {
    sessions(
      credential: string,
      query: {
        operationId?: string;
        state: 'waiting' | 'confirmed';
        limit?: number;
        cursor?: string;
      },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql) => {
          const { rows } = await sql.query<SessionRow>(
            'SELECT * FROM becomuna_auth.learning_hours_sessions($1,$2,$3,$4,$5)',
            [
              query.operationId ?? null,
              null,
              query.state === 'waiting',
              fetchLimit,
              after,
            ],
          );
          const page = pageOf(rows, limit, (row) => row.occurrence_id);
          return {
            items: page.items.map((row) => ({
              occurrenceId: row.occurrence_id,
              classTitle: row.class_title,
              startsAt: row.starts_at.toISOString(),
              endsAt: row.ends_at.toISOString(),
              siteName: row.site_name,
              attended: row.attended,
              waiting: row.waiting,
              confirmedMinutes: row.confirmed_minutes,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    roster(credential: string, occurrenceId: string) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql) => {
          const { rows } = await sql.query<RosterRow>(
            'SELECT * FROM becomuna_auth.learning_hours_roster($1)',
            [occurrenceId],
          );
          return {
            items: rows.map((row) => ({
              participantId: row.participant_id,
              learnerName: row.learner_name,
              attendanceId: row.attendance_id,
              attendanceState: row.attendance_state,
              proposedMinutes: row.proposed_minutes,
              timeId: row.time_id,
              minutes: row.minutes,
              note: row.note,
              confirmedBy: row.confirmed_by,
              confirmedAt: row.confirmed_at?.toISOString() ?? null,
              waiting: row.waiting,
              mayConfirm: row.may_confirm,
            })),
          };
        },
      );
    },

    confirm(
      credential: string,
      occurrenceId: string,
      entries: readonly HoursEntry[],
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const { rows } = await sql.query<{ decisions: number }>(
            'SELECT becomuna_auth.confirm_learning_hours($1,$2,$3,$4) AS decisions',
            [
              principal.sessionId,
              principal.digest,
              occurrenceId,
              JSON.stringify(entries),
            ],
          );
          return { occurrenceId, decisions: rows[0]?.decisions ?? 0 };
        },
      );
    },
  };
}
