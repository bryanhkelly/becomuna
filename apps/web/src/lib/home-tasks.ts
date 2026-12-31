import type { DashboardTask, ScheduleEntry } from '@becomuna/brentwood';
import { calendarEntryPath } from './calendar-navigation.js';
import { addDays, dayOf, dayRange } from './calendar-time.js';
import { dailyAgenda } from './daily-agenda.js';
import { formatDateTime } from './format.js';

/** One thing that needs the person, and where they do it. */
export type HomeTask = DashboardTask & { href: string };

interface Read {
  loading: boolean;
  error: unknown;
  data: unknown;
}

/** Whether any list behind Home is still loading or could not be read. */
export function homeReads(reads: readonly Read[]) {
  return {
    loading: reads.some((read) => read.loading && read.data === undefined),
    failed: reads.some((read) => read.error != null),
  };
}

/** The reader's whole days around today, as a half-open range. */
export function localDaysRange(now: Date, before: number, after: number) {
  return dayRange(addDays(dayOf(now), -before), before + after + 1);
}

type CalendarItem = {
  id: string;
  source: string;
  title: string;
  startsAt: string;
  endsAt: string;
};

/** Calendar items as schedule entries, in time order, that open the calendar. */
export function scheduleEntries(
  items: readonly CalendarItem[],
  range: { startsAt: string; endsAt: string },
): ScheduleEntry[] {
  return dailyAgenda(items, range).map((item) => ({
    id: `${item.source}:${item.id}`,
    date: dayOf(item.startsAt),
    title: item.title,
    timeLabel: `${formatDateTime(item.startsAt)} – ${formatDateTime(item.endsAt)}`,
    recordHref: calendarEntryPath(`${item.source}:${item.id}`),
  }));
}
