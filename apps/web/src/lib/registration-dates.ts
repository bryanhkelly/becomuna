import {
  dateTimeInput,
  momentOfInput,
  sameClock,
  timeZoneLabel,
} from './calendar-time.js';
import { formatDate, formatDateTime, viewerTimeZone } from './format.js';

/** When a program takes applications or a class takes registrations. */
export interface OpenDates {
  opensAt: string | null;
  closesAt: string | null;
  /** The zone of the institution, whose clock the dates are set on. */
  timeZone: string;
}

/** A deadline on the institution's clock, which is named when it is not the
 * reader's own. */
export function deadlineText(at: string, timeZone: string): string {
  const shown = formatDateTime(at, { timeZone });
  return sameClock(at, timeZone)
    ? shown
    : `${shown} ${timeZoneLabel(timeZone)}`;
}

/** What the dates say now, or undefined when they set no limit. */
export function openDatesText(
  what: 'Applications' | 'Registration',
  dates: OpenDates | null | undefined,
  now = Date.now(),
): string | undefined {
  if (!dates) return undefined;
  const verb = (open: string, close: string) =>
    what === 'Applications' ? [open, close] : [`${open}s`, `${close}s`];
  const [opens, closes] = verb('open', 'close');
  const { opensAt, closesAt, timeZone } = dates;
  if (opensAt && Date.parse(opensAt) > now)
    return `${what} ${opens} on ${deadlineText(opensAt, timeZone)}.`;
  if (!closesAt) return undefined;
  return Date.parse(closesAt) > now
    ? `${what} ${closes} on ${deadlineText(closesAt, timeZone)}.`
    : `${what} closed on ${deadlineText(closesAt, timeZone)}.`;
}

/** Whether the opening time is still to come. */
export const opensLater = (
  dates: Pick<OpenDates, 'opensAt'> | null | undefined,
  now = Date.now(),
): boolean => Boolean(dates?.opensAt && Date.parse(dates.opensAt) > now);

/** The two dates as typed on the institution's clock. Empty means no limit. */
export function readOpenDates(
  values: Readonly<Record<string, unknown>>,
  timeZone: string,
): { opensAt: string | null; closesAt: string | null } | { error: string } {
  const read = (value: unknown) => {
    if (value === '' || value === undefined || value === null) return null;
    return momentOfInput(value, timeZone)?.toISOString();
  };
  const opensAt = read(values['opensAt']);
  const closesAt = read(values['closesAt']);
  if (opensAt === undefined || closesAt === undefined)
    return { error: 'Choose a day and a time.' };
  if (opensAt && closesAt && Date.parse(closesAt) <= Date.parse(opensAt))
    return {
      error: 'Choose a closing time that is later than the opening time.',
    };
  return { opensAt, closesAt };
}

/** The form fields for the two dates, filled with what was saved. */
export function openDateFields(dates: OpenDates) {
  const { timeZone } = dates;
  const shown = (at: string | null) => (at ? dateTimeInput(at, timeZone) : '');
  return [
    {
      name: 'opensAt',
      label: 'Opens',
      type: 'datetime-local' as const,
      description: `In ${timeZoneLabel(timeZone)}. Leave empty to open now.`,
      initialValue: shown(dates.opensAt),
    },
    {
      name: 'closesAt',
      label: 'Closes',
      type: 'datetime-local' as const,
      description: `In ${timeZoneLabel(timeZone)}. Leave empty for no closing time.`,
      initialValue: shown(dates.closesAt),
      validate: (
        _value: unknown,
        values: Readonly<Record<string, unknown>>,
      ) => {
        const result = readOpenDates(values, timeZone);
        return 'error' in result ? result.error : undefined;
      },
    },
  ];
}

/** What a program's public page says about its dates at one place. */
export function offeringDates(
  offering: {
    takesApplications: boolean;
    registrationOpen: boolean;
    registrationOpensAt: string | null;
    registrationClosesAt: string | null;
    applicationsOpenAt: string | null;
    applicationsCloseAt: string | null;
    timeZone: string | null;
  },
  now = Date.now(),
): { label: string; value: string }[] {
  const zone = offering.timeZone ?? viewerTimeZone();
  const line = (
    [opens, closes, closed]: readonly [string, string, string],
    opensAt: string | null,
    closesAt: string | null,
  ) => {
    if (opensAt && Date.parse(opensAt) > now)
      return [{ label: opens, value: deadlineText(opensAt, zone) }];
    if (!closesAt) return [];
    return [
      {
        label: Date.parse(closesAt) > now ? closes : closed,
        value: deadlineText(closesAt, zone),
      },
    ];
  };
  return offering.takesApplications
    ? line(
        ['Applications open', 'Applications close', 'Applications closed'],
        offering.applicationsOpenAt,
        offering.applicationsCloseAt,
      )
    : line(
        ['Registration opens', 'Registration closes', 'Registration closed'],
        offering.registrationOpen ? null : offering.registrationOpensAt,
        offering.registrationClosesAt,
      );
}

/** The last whole day before something ends at the start of the next one. */
export function lastDayText(
  endsAt: string,
  timeZone: string | null | undefined,
): string {
  return formatDate(new Date(Date.parse(endsAt) - 1).toISOString(), {
    dateStyle: 'long',
    ...(timeZone ? { timeZone } : {}),
  });
}
