import type { paths } from '@becomuna/sdk';
import {
  gradeCategoriesText,
  gradeCategorySettings,
} from './grade-categories.js';
import { formText, type OperationField } from './operation-draft.js';

type SettingsRequest = NonNullable<
  paths['/api/v1/classes/{classId}/class-result']['post']['requestBody']
>['content']['application/json']['settings'];
export type GradingSettings = NonNullable<SettingsRequest>;
export type GradingSettingsView =
  paths['/api/v1/classes/{classId}/class-result']['get']['responses'][200]['content']['application/json']['defaultSettings'];

export type GradeBreakdown = NonNullable<
  paths['/api/v1/learners/{learnerId}/classes/{classId}/current-grade']['get']['responses'][200]['content']['application/json']['breakdown']
>;

export interface GradeBand {
  label: string;
  minPercent: number;
}

const missingChoices = [
  { value: 'block', label: 'Teacher decides before a final grade' },
  { value: 'zero', label: 'Counts as zero' },
  { value: 'percent', label: 'Counts as a set percentage' },
  { value: 'exclude', label: 'Left out of the grade' },
] as const;
const waitingChoices = [
  { value: 'block', label: 'Must be resolved before a final grade' },
  { value: 'exclude', label: 'Left out of the grade' },
] as const;

function choice<T extends string>(
  choices: readonly { value: T; label: string }[],
  value: unknown,
): T {
  const found = choices.find((item) => item.value === value);
  if (!found) throw new Error('Choose one of the listed options.');
  return found.value;
}

/** Fields for the grading settings a class policy or an organization sets. */
export function gradingSettingsFields(
  initial: GradingSettingsView,
): OperationField[] {
  return [...missingWorkFields(initial), ...waitingWorkFields(initial)];
}

/** Whole days for a recording wait, never earlier than the wait itself. */
export function recordingDays(afterHours: number): number {
  return Math.ceil(afterHours / 24);
}

/** The most days automatic recording can wait. */
const recordingLimit = 14;

/** When work becomes missing and, where the class may choose, how it counts. */
export function missingWorkFields(
  initial: GradingSettingsView,
  counting = true,
): OperationField[] {
  const counts: OperationField[] = [
    {
      name: 'missing',
      label: 'Missing work',
      type: 'select',
      required: true,
      options: missingChoices,
      initialValue: initial.missing,
      description:
        'Assigned work past its due time with nothing handed in, or marked missing. A teacher can always excuse or score it.',
    },
    {
      name: 'missingPercent',
      label: 'Percentage for missing work',
      type: 'number',
      description: 'Only used when missing work counts as a set percentage.',
      ...(initial.missingPercent === null
        ? {}
        : { initialValue: initial.missingPercent }),
      validate: (value, values) => {
        if (values['missing'] !== 'percent') return undefined;
        const percent = Number(value);
        return formText(value) !== '' && percent > 0 && percent < 100
          ? undefined
          : 'Enter a percentage between 0 and 100.';
      },
    },
  ];
  return [
    ...(counting ? counts : []),
    {
      name: 'missingGraceDays',
      label: 'Days after the due time before work is missing',
      type: 'number',
      initialValue: initial.missingGraceDays,
      validate: (value, values) => {
        const days = Number(value);
        if (values['record'] === true && days > recordingLimit)
          return `Work can be recorded automatically up to ${recordingLimit} days after it is due.`;
        return Number.isInteger(days) && days >= 0 && days <= 90
          ? undefined
          : 'Enter a whole number of days from 0 to 90.';
      },
    },
  ];
}

/** Fields for work that has no grade or no due date. */
export function waitingWorkFields(
  initial: GradingSettingsView,
): OperationField[] {
  return [
    {
      name: 'ungraded',
      label: 'Work without a grade yet',
      type: 'select',
      required: true,
      options: waitingChoices,
      initialValue: initial.ungraded,
    },
    {
      name: 'undated',
      label: 'Work without a due date',
      type: 'select',
      required: true,
      options: waitingChoices,
      initialValue: initial.undated,
    },
  ];
}

function label(
  choices: readonly { value: string; label: string }[],
  value: string,
) {
  return choices.find((item) => item.value === value)?.label ?? value;
}

/** How missing work counts, in one line. */
export function missingWorkText(settings: GradingSettingsView): string {
  const missing =
    settings.missing === 'percent'
      ? `Counts as ${settings.missingPercent ?? 0}%`
      : label(missingChoices, settings.missing);
  const grace = settings.missingGraceDays
    ? ` after ${settings.missingGraceDays} ${settings.missingGraceDays === 1 ? 'day' : 'days'}`
    : '';
  return `Missing: ${missing}${grace}`;
}

/** What missing work does to a learner's current grade, for the family. */
export function missingCountsText(
  countsAs: GradingSettingsView['missing'],
  percent: string | null,
): string {
  if (countsAs === 'zero') return 'Counts as zero';
  if (countsAs === 'percent')
    return `Counts as ${gradeNumber(percent ?? '0')}%`;
  if (countsAs === 'exclude') return 'Left out of the grade';
  return 'Not in the grade yet';
}

/** The settings in one line, for a list of policies. */
export function gradingSettingsText(settings: GradingSettingsView): string {
  return [
    missingWorkText(settings),
    `No grade yet: ${label(waitingChoices, settings.ungraded)}`,
    `No due date: ${label(waitingChoices, settings.undated)}`,
    gradeCategoriesText(settings),
  ].join(' · ');
}

/** The settings a submitted form asks for. */
export function gradingSettingsFrom(
  values: Readonly<Record<string, unknown>>,
): GradingSettings {
  const missing = choice(missingChoices, values['missing']);
  return {
    ...gradeCategorySettings(values),
    missing,
    ...(missing === 'percent'
      ? { missingPercent: Number(values['missingPercent']) }
      : {}),
    missingGraceDays: Number(values['missingGraceDays'] ?? 0),
    ungraded: choice(waitingChoices, values['ungraded']),
    undated: choice(waitingChoices, values['undated']),
  };
}

/** One "label: percentage" per line, including a zero threshold. */
export function parseGradeBands(text: string): GradeBand[] {
  const bands = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(':');
      if (parts.length !== 2 || !parts[0]?.trim() || !parts[1]?.trim())
        throw new Error(
          'Each threshold must contain a label and a percentage separated by a colon.',
        );
      const minPercent = Number(parts[1]);
      if (!Number.isFinite(minPercent) || minPercent < 0 || minPercent > 100)
        throw new Error('Grade thresholds must be between zero and 100.');
      return { label: parts[0].trim(), minPercent };
    });
  if (
    !bands.some((band) => band.minPercent === 0) ||
    new Set(bands.map((band) => band.minPercent)).size !== bands.length ||
    new Set(bands.map((band) => band.label)).size !== bands.length
  )
    throw new Error(
      'Include a zero threshold and unique labels and percentages.',
    );
  return bands;
}

export function gradeBandsText(bands: readonly GradeBand[]): string {
  return bands.map((band) => `${band.label}: ${band.minPercent}`).join('\n');
}

/** Points and percentages without the trailing zeros the record keeps. */
export function gradeNumber(value: string): string {
  return value.includes('.') ? value.replace(/\.?0+$/, '') : value;
}

/** Each category's standing in one line. */
export function breakdownText(breakdown: GradeBreakdown | null): string {
  return (breakdown?.categories ?? [])
    .map(({ name, percentage, dropped }) =>
      [
        name,
        percentage === null ? 'not graded yet' : `${gradeNumber(percentage)}%`,
        dropped.length ? `(${dropped.length} dropped)` : '',
      ]
        .filter(Boolean)
        .join(' '),
    )
    .join(' · ');
}

export function currentGradeLabel(grade: {
  percentage: string | null;
  label: string | null;
}): string {
  if (grade.percentage === null) return 'No graded work yet';
  const percentage = `${gradeNumber(grade.percentage)}%`;
  return grade.label ? `${grade.label} (${percentage})` : percentage;
}

/** Work a weighted grade leaves out for any of these learners, named once. */
export function uncategorizedWork(
  breakdowns: readonly (GradeBreakdown | null)[],
): string[] {
  return [
    ...new Set(
      breakdowns.flatMap((breakdown) =>
        breakdown?.method === 'weighted_categories'
          ? breakdown.uncategorized
          : [],
      ),
    ),
  ];
}
