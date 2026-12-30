import type { paths } from '@becomuna/sdk';

type Rollovers = paths['/api/v1/school-year-rollovers'];
export type RolloverStudent =
  paths['/api/v1/school-year-rollovers/preview']['get']['responses'][200]['content']['application/json']['items'][number];
export type RolloverRecord =
  Rollovers['get']['responses'][200]['content']['application/json']['items'][number];
type RolloverEntry = NonNullable<
  Rollovers['post']['requestBody']
>['content']['application/json']['entries'][number];
export type RolloverAction = RolloverEntry['action'] | 'leave';
/** What happens to a student; `to` is the next grade when promoted. */
export interface RolloverChoice {
  action: RolloverAction;
  to: string;
}

export const rolloverActions: Record<RolloverAction, string> = {
  promote: 'Promote',
  retain: 'Keep in the same grade',
  graduate: 'Graduate',
  leave: 'Leave out',
};

/** "Grade 5" for "5"; a grade already written as a name stays as it is. */
export const gradeName = (grade: string) =>
  /^\d/.test(grade) && !/grade/i.test(grade) ? `Grade ${grade}` : grade;

/** The grade after this one, written the same way; empty when unclear. */
export function nextGrade(grade: string): string {
  const plain = grade.toLowerCase().replaceAll(/[^a-z0-9]/g, '');
  if (['pk', 'prek', 'prekindergarten'].includes(plain)) return 'K';
  if (['tk', 'transitionalkindergarten'].includes(plain)) return 'K';
  if (['k', 'kg', 'kindergarten'].includes(plain)) return '1';
  const number = /^(?:grade)?(\d{1,2})(?:st|nd|rd|th)?(?:grade)?$/.exec(plain);
  const next = Number(number?.[1] ?? 0) + 1;
  if (!number || next > 12 || next < 2) return '';
  const ending = next === 2 ? 'nd' : next === 3 ? 'rd' : 'th';
  return grade.replace(/\d+(st|nd|rd|th)?/i, (_, suffix?: string) =>
    suffix ? `${next}${ending}` : String(next),
  );
}

/** What a whole grade most likely does: move up, or graduate after 12th. */
export function likelyChoice(grade: string): RolloverChoice {
  const to = nextGrade(grade);
  if (to) return { action: 'promote', to };
  return /^\D*12\D*$/.test(grade)
    ? { action: 'graduate', to: '' }
    : { action: 'leave', to: '' };
}

/** Why a student cannot do what was chosen for them. */
export function rolloverProblem(
  student: RolloverStudent,
  choice: RolloverChoice,
): string | undefined {
  if (choice.action === 'leave') return undefined;
  if (choice.action === 'promote' && !choice.to.trim())
    return 'Enter the next grade.';
  if (choice.action === 'promote' && choice.to.trim() === student.gradeLevel)
    return 'Choose another grade, or keep them in the same one.';
  if (choice.action === 'graduate' && student.openClasses > 0)
    return `Finish ${student.openClasses} open ${student.openClasses === 1 ? 'class' : 'classes'} first.`;
  return undefined;
}

/** Everyone who moves, with their own choice before their grade's. */
export function rolloverPlan(
  students: readonly RolloverStudent[],
  grades: Readonly<Record<string, RolloverChoice>>,
  own: Readonly<Record<string, RolloverChoice>>,
) {
  const entries: RolloverEntry[] = [];
  const problems: { student: RolloverStudent; problem: string }[] = [];
  const totals = { promote: 0, retain: 0, graduate: 0, leave: 0 };
  for (const student of students) {
    // Someone placed already keeps that placement.
    if (student.alreadyPlaced) continue;
    const choice =
      own[student.enrollmentId] ??
      grades[student.gradeLevel] ??
      likelyChoice(student.gradeLevel);
    totals[choice.action] += 1;
    const problem = rolloverProblem(student, choice);
    if (problem) problems.push({ student, problem });
    if (choice.action === 'leave') continue;
    entries.push({
      enrollmentId: student.enrollmentId,
      gradeLevel: student.gradeLevel,
      action: choice.action,
      ...(choice.action === 'promote'
        ? { toGradeLevel: choice.to.trim() }
        : {}),
    });
  }
  return { entries, problems, totals };
}

export const undoProblems: Record<
  NonNullable<RolloverRecord['undoProblem']>,
  string
> = {
  undone: 'Undone.',
  started: 'The new year has attendance, so this can no longer be undone.',
  changed: 'A student has changed since, so this can no longer be undone.',
};
