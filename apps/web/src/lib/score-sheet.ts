import { currentGradeLabel, gradeNumber } from './grading.js';
import {
  editable,
  recordedScore,
  scoreCell,
  scoreChanges,
  scoreKey,
  type ScoreItem,
  type ScoreRow,
} from './score-grid.js';

/** What one save takes. */
export const MOST_SCORES = 200;
const LEARNER_ID = 'Learner ID';
const WORK_ID =
  /\[([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]\s*$/i;

export interface SheetGrade {
  classEnrollmentId: string;
  percentage: string | null;
  label: string | null;
}

/** Learners down the side and work across the top, to open in a spreadsheet. */
export function scoreSheet(
  items: readonly ScoreItem[],
  rows: readonly ScoreRow[],
  grades: readonly SheetGrade[],
): string[][] {
  const learners = new Map<string, ScoreRow>();
  const results = new Map<string, ScoreRow>();
  for (const row of rows) {
    learners.set(row.classEnrollmentId, row);
    results.set(scoreKey(row.classEnrollmentId, row.itemId), row);
  }
  return [
    [
      'Family name',
      'Given name',
      LEARNER_ID,
      'Current grade',
      ...items.map(
        (item) =>
          `${item.title}${item.maxPoints ? ` (out of ${gradeNumber(item.maxPoints)})` : ''} [${item.id}]`,
      ),
    ],
    ...[...learners.values()]
      .sort(
        (a, b) =>
          a.familyName.localeCompare(b.familyName) ||
          a.givenName.localeCompare(b.givenName),
      )
      .map((learner) => {
        const grade = grades.find(
          (row) => row.classEnrollmentId === learner.classEnrollmentId,
        );
        return [
          learner.familyName,
          learner.givenName,
          learner.classEnrollmentId,
          grade ? currentGradeLabel(grade) : '',
          ...items.map((item) => {
            const row = results.get(
              scoreKey(learner.classEnrollmentId, item.id),
            );
            if (!row) return 'Not assigned';
            const cell = scoreCell(item, row, undefined, undefined);
            return cell.displayLabel ?? cell.value;
          }),
        ];
      }),
  ];
}

/** Rows of a comma, semicolon or tab separated file, whichever it uses. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, '');
  const heading = source.split(/\r?\n/, 1)[0] ?? '';
  const separator =
    [',', ';', '\t'].find((mark) =>
      heading.split(mark).some((cell) => /^"?Learner ID"?$/.test(cell.trim())),
    ) ?? ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.some((value) => value.trim())) rows.push(row);
    row = [];
    cell = '';
  };
  for (let at = 0; at < source.length; at += 1) {
    const mark = source[at] ?? '';
    if (quoted) {
      if (mark !== '"') cell += mark;
      else if (source[at + 1] === '"') {
        cell += '"';
        at += 1;
      } else quoted = false;
    } else if (mark === '"' && cell === '') quoted = true;
    else if (mark === separator) {
      row.push(cell);
      cell = '';
    } else if (mark === '\n') endRow();
    else if (mark !== '\r') cell += mark;
  }
  endRow();
  return rows;
}

export interface LoadedScores {
  itemIds: string[];
  drafts: Record<string, string>;
  /** Changed scores left out because one save is full. */
  remaining: number;
  /** Scores typed where this sheet cannot change the result. */
  locked: number;
  /** Rows for people who are not in the class now. */
  unknownLearners: number;
  /** Columns for work that is not graded by points here now. */
  unknownWork: number;
}

/**
 * The scores in a file that differ from what is recorded. Empty cells and the
 * words the download uses in place of a score change nothing.
 */
export function readScoreSheet(
  text: string,
  items: readonly ScoreItem[],
  rows: readonly ScoreRow[],
): LoadedScores | string {
  const [heading, ...lines] = parseCsv(text);
  const learnerAt =
    heading?.findIndex((cell) => cell.trim() === LEARNER_ID) ?? -1;
  if (!heading || learnerAt < 0)
    return 'This file has no Learner ID column. Download the scores, change that file, and choose it here.';
  const columns = heading.flatMap((cell, at) => {
    const id = WORK_ID.exec(cell)?.[1]?.toLowerCase();
    return id ? [{ at, id }] : [];
  });
  if (!columns.length)
    return 'No column names a piece of work from the download. Keep the headings as they were.';
  if (new Set(columns.map(({ id }) => id)).size < columns.length)
    return 'A piece of work has two columns. Keep one of them.';
  const learnerIds = lines.map((line) =>
    (line[learnerAt] ?? '').trim().toLowerCase(),
  );
  const named = learnerIds.filter(Boolean);
  if (new Set(named).size < named.length)
    return 'A learner has two rows. Keep one of them.';

  const learners = new Set(rows.map((row) => row.classEnrollmentId));
  const results = new Map(
    rows.map((row) => [scoreKey(row.classEnrollmentId, row.itemId), row]),
  );
  const loaded: LoadedScores = {
    itemIds: [],
    drafts: {},
    remaining: 0,
    locked: 0,
    unknownLearners: learnerIds.filter((id) => !learners.has(id)).length,
    unknownWork: columns.filter(({ id }) => !items.some((i) => i.id === id))
      .length,
  };
  let taken = 0;
  for (const { at, id } of columns) {
    const item = items.find((entry) => entry.id === id);
    if (!item) continue;
    for (const [index, line] of lines.entries()) {
      const typed = (line[at] ?? '').trim();
      const row = results.get(scoreKey(learnerIds[index] ?? '', id));
      if (!typed || !row) continue;
      // A spreadsheet may write 8.5 as 8.50.
      const value = /^\d+(\.\d+)?$/.test(typed) ? gradeNumber(typed) : typed;
      if (!editable(row, item)) {
        if (/^\d/.test(value) && value !== recordedScore(row))
          loaded.locked += 1;
        continue;
      }
      const key = scoreKey(row.classEnrollmentId, id);
      const { changes, errors } = scoreChanges([item], [row], { [key]: value });
      if (!changes.length && !errors[key]) continue;
      if (taken === MOST_SCORES) {
        loaded.remaining += 1;
        continue;
      }
      taken += 1;
      loaded.drafts[key] = value;
      if (!loaded.itemIds.includes(id)) loaded.itemIds.push(id);
    }
  }
  return loaded;
}

const count = (number: number, one: string, many: string) =>
  `${number} ${number === 1 ? one : many}`;

/** What was read from a file, for the person to check before saving. */
export function loadedScoresText(loaded: LoadedScores): string {
  const scores = Object.keys(loaded.drafts).length;
  return [
    scores
      ? `${count(scores, 'changed score is', 'changed scores are')} in the table. Check the table, then save.`
      : 'Nothing in this file differs from the recorded scores.',
    loaded.remaining
      ? `After saving, choose the file again for the other ${loaded.remaining}.`
      : '',
    loaded.locked
      ? `${count(loaded.locked, 'score was', 'scores were')} left out: handed-in work, assessments, and missing or excused results are not changed here.`
      : '',
    loaded.unknownLearners
      ? `${count(loaded.unknownLearners, 'row is', 'rows are')} not for a learner in this class.`
      : '',
    loaded.unknownWork
      ? `${count(loaded.unknownWork, 'column is', 'columns are')} for work not graded by points here.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}
