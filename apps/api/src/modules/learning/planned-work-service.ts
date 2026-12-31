import {
  requireTeacherWorkspace,
  withCommandAttributionBoundary,
  withSessionSql,
  type Principal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { requireVisibleResult } from '../../foundation/errors.js';
import { plannedGradingOf } from '../../foundation/planned-grading.js';

interface PlannedWork {
  grading: Record<string, unknown> | null;
  gradingConfigured: boolean;
  assignments: {
    assignmentId: string;
    lessonTitle: string;
    title: string;
    instructions: string;
    points: number;
    gradeCategory: string | null;
    rubric: { title: string; description?: string; points: number }[];
    state: 'planned' | 'draft' | 'published' | 'closed' | 'withdrawn';
  }[];
  assessments: {
    assessmentVersionId: string;
    lessonTitle: string;
    title: string;
    purpose: 'assessed' | 'formative';
    points: number;
    gradeCategory: string | null;
    questionCount: number;
    administrationCount: number;
  }[];
}

/**
 * Work that came from the class's curriculum plan gets the rubric and grade
 * category planned for it. Other work is left alone.
 */
export async function applyPlannedGrading(
  sql: Sql,
  principal: Principal,
  classId: string,
  work: { assignmentId: string } | { administrationId: string },
) {
  await sql.query(
    'SELECT becomuna_auth.apply_planned_grading($1,$2,$3,$4,$5)',
    [
      principal.sessionId,
      principal.digest,
      classId,
      'assignmentId' in work ? work.assignmentId : null,
      'administrationId' in work ? work.administrationId : null,
    ],
  );
}

export function createClassPlannedWorkService(database: Database) {
  return {
    classPlannedWork(credential: string, classId: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const { work } = requireVisibleResult(
          (
            await sql.query<{ work: PlannedWork }>(
              `SELECT planned.work
                 FROM becomuna_auth.class_planned_work($1) AS planned(work)
                WHERE planned.work IS NOT NULL`,
              [classId],
            )
          ).rows,
        );
        return {
          grading: plannedGradingOf(work.grading),
          gradingConfigured: work.gradingConfigured,
          assignments: work.assignments.map((item) => ({
            ...item,
            points: String(item.points),
            rubric: item.rubric.map((criterion) => ({
              title: criterion.title,
              description: criterion.description ?? null,
              points: String(criterion.points),
            })),
          })),
          assessments: work.assessments.map((item) => ({
            ...item,
            points: String(item.points),
          })),
        };
      });
    },

    addPlannedAssignments(
      credential: string,
      classId: string,
      assignmentIds: string[],
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          const { added } = requireVisibleResult(
            (
              await sql.query<{ added: string[] }>(
                'SELECT becomuna_auth.add_class_planned_assignments($1,$2,$3,$4::uuid[]) AS added',
                [principal.sessionId, principal.digest, classId, assignmentIds],
              )
            ).rows,
          );
          return { addedAssignmentIds: added };
        },
      );
    },
  };
}
