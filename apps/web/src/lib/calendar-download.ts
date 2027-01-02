import { exportCalendar, type CalendarOccurrence } from '@becomuna/sdk';

/** File name for an .ics download: lower-case words, no path characters. */
export function calendarFileName(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || 'calendar'}.ics`;
}

/** Prefer the occurrence ID when an institutional record has its own ID.
 * Unknown states export as scheduled. */
export function calendarOccurrence(event: {
  id: string;
  calendarEventId?: string;
  title: string;
  startsAt: string;
  endsAt: string;
  state: string;
}): CalendarOccurrence {
  return {
    id: event.calendarEventId ?? event.id,
    title: event.title,
    startsAt: new Date(event.startsAt),
    endsAt: new Date(event.endsAt),
    state:
      event.state === 'cancelled' || event.state === 'completed'
        ? event.state
        : 'scheduled',
  };
}

/** Save an RFC 5545 snapshot through the SDK export. Nothing leaves the browser. */
export function downloadCalendar(
  filename: string,
  occurrences: readonly CalendarOccurrence[],
) {
  saveCalendarFile(
    filename,
    exportCalendar({ occurrences, generatedAt: new Date() }),
  );
}

/** Save RFC 5545 text the SDK produced as a file download. */
export function saveCalendarFile(filename: string, content: string) {
  const url = URL.createObjectURL(
    new Blob([content], { type: 'text/calendar;charset=utf-8' }),
  );
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
