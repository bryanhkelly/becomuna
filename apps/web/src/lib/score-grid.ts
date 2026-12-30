import type { ScoreRecord } from '@becomuna/brentwood';
import { gradeNumber } from './grading.js';

export interface ScoreItem {
  id: string;
  title: string;
  maxPoints: string | null;
  countsAt: string | null;
  source: 'assignment' | 'assessment' | 'manual';
  gradeCategory: string | null;
  extraCredit: boolean;
}
export interface ScoreRow {
  itemId: string;
  classEnrollmentId: string;
  givenName: string;
  familyName: string;
  submitted: boolean;
  expectedHead: number;
  disposition:
    'scored' | 'missing' | 'excused' | 'ungraded' | 'feedback_only' | null;
  points: string | null;
  releasedAt: string | null;
}

export const scoreKey = (enrollmentId: string, itemId: string) =>
  `${enrollmentId}:${itemId}`;

/** Work graded by points, newest first, optionally from one category. */
export function pointsWork<T extends ScoreItem>(
  items: readonly T[],
  category = '',
): T[] {
  return items
    .filter(
      (item) =>
        item.maxPoints !== null &&
        (!category || item.gradeCategory === category),
    )
    .sort((a, b) => (b.countsAt ?? '').localeCompare(a.countsAt ?? ''));
}

export const recordedScore = (row: ScoreRow) =>
  row.disposition === 'scored' && row.points !== null
    ? gradeNumber(row.points)
    : '';

/** An assessment is scored from its result, and submitted work in its review. */
export const editable = (row: ScoreRow, item: ScoreItem | undefined) =>
  item?.source !== 'assessment' &&
  !row.submitted &&
  (row.disposition === null || row.disposition === 'scored');

const otherResults: Record<string, string> = {
  missing: 'Missing',
  excused: 'Excused',
  ungraded: 'No grade',
  feedback_only: 'Feedback only',
};

export function scoreCell(
  item: ScoreItem | undefined,
  row: ScoreRow,
  draft: string | undefined,
  error: string | undefined,
): ScoreRecord {
  const value = recordedScore(row);
  if (!editable(row, item))
    return {
      value,
      state:
        row.disposition === 'excused'
          ? 'excused'
          : row.disposition === null
            ? 'not-recorded'
            : row.releasedAt
              ? 'released'
              : 'recorded',
      ...(value
        ? {}
        : {
            displayLabel:
              otherResults[row.disposition ?? ''] ??
              (row.submitted ? 'Handed in' : 'No result yet'),
          }),
    };
  const changed = draft !== undefined && draft !== value;
  return {
    value: draft ?? value,
    editable: true,
    state: changed
      ? 'draft'
      : !value
        ? 'not-recorded'
        : row.releasedAt
          ? 'released'
          : 'recorded',
    ...(error ? { error } : {}),
  };
}

/** The scores to save, and what is wrong with the ones that cannot be. */
export function scoreChanges(
  items: readonly ScoreItem[],
  rows: readonly ScoreRow[],
  drafts: Readonly<Record<string, string>>,
) {
  const changes: {
    itemId: string;
    classEnrollmentId: string;
    points: string;
    expectedHead: number;
  }[] = [];
  const errors: Record<string, string> = {};
  for (const row of rows) {
    const key = scoreKey(row.classEnrollmentId, row.itemId);
    const draft = drafts[key]?.trim();
    const item = items.find(({ id }) => id === row.itemId);
    if (
      draft === undefined ||
      !editable(row, item) ||
      draft === recordedScore(row)
    )
      continue;
    const maximum = item?.maxPoints;
    if (draft === '') errors[key] = 'Clear a recorded score under Graded work.';
    else if (!/^(0|[1-9]\d{0,11})(\.\d{1,6})?$/.test(draft))
      errors[key] = 'Enter the points earned.';
    else if (maximum && Number(draft) > Number(maximum))
      errors[key] = `The most is ${gradeNumber(maximum)}.`;
    else
      changes.push({
        itemId: row.itemId,
        classEnrollmentId: row.classEnrollmentId,
        points: draft,
        expectedHead: row.expectedHead,
      });
  }
  return { changes, errors };
}
