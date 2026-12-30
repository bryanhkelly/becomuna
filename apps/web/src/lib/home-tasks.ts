import type { DashboardTask, ScheduleEntry } from '@becomuna/brentwood';
import { calendarEntryPath } from './calendar-navigation.js';
import { dailyAgenda, localDayRange } from './daily-agenda.js';
import { formatDateTime } from './format.js';
import { localDateKey } from './school-operations.js';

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

/** Whole local days around today, as a half-open range. */
export function localDaysRange(now: Date, before: number, after: number) {
  const day = (offset: number) =>
    localDayRange(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset),
    );
  return { startsAt: day(-before).startsAt, endsAt: day(after).endsAt };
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
    date: localDateKey(new Date(item.startsAt)),
    title: item.title,
    timeLabel: `${formatDateTime(item.startsAt)} – ${formatDateTime(item.endsAt)}`,
    recordHref: calendarEntryPath(`${item.source}:${item.id}`),
  }));
}
