import type { paths } from '@becomuna/sdk';
import { sameClock, timeZoneLabel } from './calendar-time.js';
import {
  codeLabel,
  formatClockTime,
  formatDate,
  formatDateTime,
} from './format.js';
import { deliveryLabels } from './program-detail.js';

type RegistrationMeetings = NonNullable<
  paths['/api/v1/classes/{classId}/registration']['get']['responses'][200]['content']['application/json']['meetings']
>;
export type ClassMeetings = Omit<RegistrationMeetings, 'finishBy'>;

const weekdays = [
  'Mondays',
  'Tuesdays',
  'Wednesdays',
  'Thursdays',
  'Fridays',
  'Saturdays',
  'Sundays',
] as const;

const deliveryLabel = (mode: string) => deliveryLabels[mode] ?? codeLabel(mode);

/** The clock's name, only where it is not the reader's own. */
const clockName = ({ startsAt, timeZone }: ClassMeetings) =>
  startsAt && !sameClock(startsAt, timeZone)
    ? ` ${timeZoneLabel(timeZone)}`
    : '';

/** The weekly times, such as "Mondays, 6:00 PM to 8:00 PM". Nothing when the
 * class has no dates yet. */
export function meetingTimes(meetings: ClassMeetings): string | undefined {
  const { times, sessions, timesComplete } = meetings;
  if (!sessions || !times.length) return undefined;
  if (!timesComplete) return 'On different days and times';
  return (
    times
      .map(
        (time) =>
          `${weekdays[time.weekday - 1]}, ${formatClockTime(time.startTime)} to ${formatClockTime(time.endTime)}`,
      )
      .join('; ') + clockName(meetings)
  );
}

/** Where it meets. The street address is only there for people who joined. */
export const meetingPlaces = ({ places }: ClassMeetings): string | undefined =>
  places
    .map((place) =>
      [place.name, place.address ?? place.town].filter(Boolean).join(', '),
    )
    .join('; ') || undefined;

const day = (at: string, { timeZone }: ClassMeetings) =>
  formatDate(at, { timeZone });

/** When, where and how a class meets, as labelled facts. */
export function meetingFacts(
  deliveryMode: string,
  meetings: ClassMeetings | null | undefined,
): { label: string; value: string }[] {
  const how = { label: 'How', value: deliveryLabel(deliveryMode) };
  if (!meetings) return [how];
  const { startsAt, endsAt, sessions } = meetings;
  const times = meetingTimes(meetings);
  const where = meetingPlaces(meetings);
  const once = sessions === 1 && startsAt;
  return [
    ...(once
      ? [
          {
            label: 'When',
            value:
              formatDateTime(startsAt, { timeZone: meetings.timeZone }) +
              clockName(meetings),
          },
        ]
      : [
          ...(startsAt
            ? [{ label: 'Starts', value: day(startsAt, meetings) }]
            : []),
          ...(endsAt ? [{ label: 'Ends', value: day(endsAt, meetings) }] : []),
          ...(times ? [{ label: 'Meets', value: times }] : []),
          ...(sessions ? [{ label: 'Sessions', value: String(sessions) }] : []),
        ]),
    ...(where ? [{ label: 'Where', value: where }] : []),
    how,
  ];
}

/** What the learners of a class read above their work: when and where it meets,
 * and until when they can still finish. */
export function learnerClassLine(
  deliveryMode: string,
  meetings: RegistrationMeetings | null | undefined,
): string {
  const line = meetingLine(deliveryMode, meetings);
  return meetings?.finishBy
    ? `${line}. You can study and hand in work until ${day(meetings.finishBy, meetings)}.`
    : line;
}

/** The same in one line, for a list of classes. */
export function meetingLine(
  deliveryMode: string,
  meetings: ClassMeetings | null | undefined,
): string {
  if (!meetings) return deliveryLabel(deliveryMode);
  const { startsAt, sessions } = meetings;
  return [
    startsAt
      ? sessions === 1
        ? formatDateTime(startsAt, { timeZone: meetings.timeZone }) +
          clockName(meetings)
        : `Starts ${day(startsAt, meetings)}`
      : undefined,
    sessions === 1 ? undefined : meetingTimes(meetings),
    meetingPlaces(meetings),
    deliveryLabel(deliveryMode),
  ]
    .filter(Boolean)
    .join(' · ');
}
