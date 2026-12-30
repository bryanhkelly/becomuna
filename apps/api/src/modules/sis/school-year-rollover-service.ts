import { withAttributedPrincipal as withActor } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { requireMutationRowReceipt } from '../../foundation/errors.js';
import { instant } from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';

export const rolloverActions = ['promote', 'retain', 'graduate'] as const;
export const undoProblems = ['undone', 'started', 'changed'] as const;

type Years = { operationId: string; fromYearId: string; toYearId: string };
export type RolloverInput = Years & {
  entries: {
    enrollmentId: string;
    /** The grade the person saw; the student is refused if it has changed. */
    gradeLevel: string;
    action: (typeof rolloverActions)[number];
    toGradeLevel?: string;
  }[];
  idempotencyKey: string;
};

/** Moving whole grades to the next school year, and taking it back. */
export function createSchoolYearRolloverService(database: Database) {
  return {
    preview(credential: string, query: Years) {
      return withActor(database, credential, true, async (sql) => {
        const result = await sql.query<{
          enrollment_id: string;
          learner_id: string;
          given_name: string;
          family_name: string;
          student_number: string;
          program_name: string;
          grade_level: string;
          already_placed: boolean;
          open_classes: number;
          graduation_approved: boolean;
        }>('SELECT * FROM becomuna_auth.school_rollover_preview($1,$2,$3)', [
          query.operationId,
          query.fromYearId,
          query.toYearId,
        ]);
        return {
          items: result.rows.map((row) => ({
            enrollmentId: row.enrollment_id,
            learnerId: row.learner_id,
            givenName: row.given_name,
            familyName: row.family_name,
            studentNumber: row.student_number,
            programName: row.program_name,
            gradeLevel: row.grade_level,
            alreadyPlaced: row.already_placed,
            openClasses: row.open_classes,
            graduationApproved: row.graduation_approved,
          })),
        };
      });
    },
    list(credential: string, operationId: string) {
      return withActor(database, credential, true, async (sql) => {
        const result = await sql.query<{
          id: string;
          recorded_at: Date;
          recorded_by_name: string;
          from_year: string;
          to_year: string;
          promoted: number;
          retained: number;
          graduated: number;
          undone_at: Date | null;
          undo_problem: (typeof undoProblems)[number] | null;
        }>('SELECT * FROM becomuna_auth.school_rollovers($1)', [operationId]);
        return {
          items: result.rows.map((row) => ({
            rolloverId: row.id,
            recordedAt: instant(row.recorded_at),
            recordedByName: row.recorded_by_name,
            fromYear: row.from_year,
            toYear: row.to_year,
            promoted: row.promoted,
            retained: row.retained,
            graduated: row.graduated,
            undoneAt: row.undone_at ? instant(row.undone_at) : null,
            undoProblem: row.undo_problem,
          })),
        };
      });
    },
    record(credential: string, body: RolloverInput) {
      return withActor(database, credential, false, async (sql, principal) => {
        const rolloverId = deterministicId([
          'school-year-rollover',
          principal.actorPersonId,
          body.operationId,
          body.idempotencyKey,
        ]);
        const result = await sql.query<{ id: string }>(
          'SELECT becomuna_auth.record_school_rollover($1,$2,$3,$4,$5,$6,$7) AS id',
          [
            principal.sessionId,
            principal.digest,
            rolloverId,
            body.operationId,
            body.fromYearId,
            body.toYearId,
            JSON.stringify(body.entries),
          ],
        );
        requireMutationRowReceipt(result.rows, rolloverId, (row) => row.id);
        return { rolloverId, students: body.entries.length };
      });
    },
    undo(credential: string, rolloverId: string) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await sql.query<{ id: string }>(
          'SELECT becomuna_auth.undo_school_rollover($1,$2,$3) AS id',
          [principal.sessionId, principal.digest, rolloverId],
        );
        requireMutationRowReceipt(result.rows, rolloverId, (row) => row.id);
        return { rolloverId };
      });
    },
  };
}
