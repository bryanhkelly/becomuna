import { withSessionSql } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { requireVisibleResult } from '../../foundation/errors.js';
import { plannedGradingOf } from '../../foundation/planned-grading.js';

interface PlannedItem {
  prompt: {
    text: string;
    responseKind: string;
    instructions?: string;
    options?: { id: string; label: string }[];
  };
  maxPoints: number;
  scoringKey: { answer: string; criteria?: string; explanation?: string };
  objectives?: number[];
}
interface PlannedLesson {
  lessonId: string;
  title: string;
  assignments: {
    title: string;
    instructions: string;
    points: number;
    gradeCategory?: string;
    rubric?: { title: string; description?: string; points: number }[];
  }[];
  assessments: {
    title: string;
    purpose: 'assessed' | 'formative';
    points: number;
    gradeCategory?: string;
    items: PlannedItem[];
  }[];
}

function questionView({
  prompt,
  maxPoints,
  scoringKey,
  objectives,
}: PlannedItem) {
  const options = prompt.options ?? [];
  // A key names options by id; an author reads the options themselves.
  const answers = options.length
    ? scoringKey.answer
        .split('\n')
        .map((id) => options.find((option) => option.id === id)?.label ?? id)
    : [scoringKey.answer];
  return {
    prompt: prompt.text,
    kind: prompt.responseKind,
    instructions: prompt.instructions ?? null,
    options: options.map((option) => option.label),
    answers,
    criteria: scoringKey.criteria ?? null,
    explanation: scoringKey.explanation ?? null,
    objectives: objectives ?? [],
    points: String(maxPoints),
  };
}

function lessonView(lesson: PlannedLesson) {
  return {
    lessonId: lesson.lessonId,
    title: lesson.title,
    assignments: lesson.assignments.map((item) => ({
      title: item.title,
      instructions: item.instructions,
      points: String(item.points),
      gradeCategory: item.gradeCategory ?? null,
      rubric: (item.rubric ?? []).map((criterion) => ({
        title: criterion.title,
        description: criterion.description ?? null,
        points: String(criterion.points),
      })),
    })),
    assessments: lesson.assessments.map((item) => ({
      title: item.title,
      purpose: item.purpose,
      points: String(item.points),
      gradeCategory: item.gradeCategory ?? null,
      questions: item.items.map(questionView),
    })),
  };
}

export function createCoursePlannedWorkService(database: Database) {
  return {
    /** The work a course's imported plan calls for, with its answer keys. */
    coursePlannedWork(credential: string, courseVersionId: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const { work } = requireVisibleResult(
          (
            await sql.query<{
              work: {
                grading: Record<string, unknown> | null;
                lessons: PlannedLesson[];
              };
            }>(
              `SELECT planned.work
                 FROM becomuna_auth.course_planned_work($1) AS planned(work)
                WHERE planned.work IS NOT NULL`,
              [courseVersionId],
            )
          ).rows,
        );
        return {
          grading: plannedGradingOf(work.grading),
          lessons: work.lessons.map(lessonView),
        };
      });
    },
  };
}
