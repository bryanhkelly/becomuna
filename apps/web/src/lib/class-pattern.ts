import type { paths } from '@becomuna/sdk';
import { formText } from './operation-draft.js';

type Check = paths['/api/v1/classes/{classId}/session-pattern-check']['get'];
export type PatternDate =
  Check['responses'][200]['content']['application/json']['items'][number];
export type PatternQuery = NonNullable<Check['parameters']['query']>;

export const weekdayOptions = [
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
  { value: 7, label: 'Sunday' },
] as const;

const problems: Record<NonNullable<PatternDate['problem']>, string> = {
  class_closed: 'This class does not take sessions.',
  outside_class: 'Outside the dates of the class.',
  already_scheduled: 'The class already has a session then.',
  no_teacher: 'No teacher is assigned to the class then.',
  no_such_time: 'The clocks change, and this time does not exist that day.',
};

export const problemText = (item: PatternDate) =>
  item.problem ? problems[item.problem] : undefined;

export const chosenWeekdays = (value: unknown): number[] =>
  Array.isArray(value)
    ? value.filter((day): day is number => typeof day === 'number')
    : [];

/** The pattern a form describes, once it is complete enough to look up. */
export function patternQuery(
  values: Readonly<Record<string, unknown>>,
  timezone: string,
): PatternQuery | undefined {
  const text = (name: string) => formText(values[name]);
  const weekdays = chosenWeekdays(values['weekdays']);
  const query = {
    weekdays: [...weekdays].sort((a, b) => a - b).join(','),
    firstDate: text('firstDate'),
    lastDate: text('lastDate'),
    startTime: text('startTime').slice(0, 5),
    endTime: text('endTime').slice(0, 5),
    timezone,
  };
  return Object.values(query).every(Boolean) &&
    query.lastDate >= query.firstDate &&
    query.endTime > query.startTime
    ? query
    : undefined;
}

/** Closed days start left out; a person may put them back. A date with a
 * problem cannot be chosen. */
export function dateChosen(item: PatternDate, choices: unknown): boolean {
  if (item.problem) return false;
  const chosen =
    typeof choices === 'object' && choices !== null
      ? (choices as Record<string, unknown>)[item.date]
      : undefined;
  return typeof chosen === 'boolean'
    ? chosen
    : !item.clashes.some((clash) => clash.kind === 'closure');
}

/** What is asked for: the dates left out and the clashes that were shown. */
export function patternSelection(
  items: readonly PatternDate[],
  choices: unknown,
) {
  const chosen = items.filter((item) => dateChosen(item, choices));
  return {
    count: chosen.length,
    skipDates: items
      .filter((item) => !dateChosen(item, choices))
      .map((item) => item.date),
    acceptedClashes: [
      ...new Set(
        chosen.flatMap((item) => item.clashes.map((clash) => clash.key)),
      ),
    ],
  };
}
