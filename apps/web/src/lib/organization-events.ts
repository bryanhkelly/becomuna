import type { ScheduleEntry } from '@becomuna/brentwood';
import { recordPath } from './record-routes.js';
import { multiDaySpan, scheduledTimes } from './calendar-span.js';
import { dayOf } from './calendar-time.js';
import { formatTime } from './format.js';

/** Subset of Brentwood status tones used for event state. */
type EventStatusTone = 'neutral' | 'success' | 'danger';

export const eventPurposes = [
  ['community', 'Community event'],
  ['organization', 'Organization event'],
  ['recruitment', 'Recruitment event'],
] as const;

export const eventVisibilities = [
  ['public', 'Public'],
  ['members', 'Organization members'],
  ['invited', 'Invited people'],
] as const;

export interface OrganizationEventSummary {
  id: string;
  purpose: string;
  visibility: string;
  publicationState: string;
  state: string;
  title: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
}

export function eventPurposeLabel(value: string) {
  return eventPurposes.find(([key]) => key === value)?.[1] ?? value;
}

export function eventVisibilityLabel(value: string) {
  return eventVisibilities.find(([key]) => key === value)?.[1] ?? value;
}

/** One status for the organizer: cancellation and drafts outrank the schedule. */
export function eventStatus(event: OrganizationEventSummary): {
  label: string;
  tone: EventStatusTone;
} {
  if (event.state === 'cancelled')
    return { label: 'Cancelled', tone: 'danger' };
  if (event.publicationState === 'draft')
    return { label: 'Draft', tone: 'neutral' };
  if (event.state === 'completed')
    return { label: 'Completed', tone: 'neutral' };
  return { label: 'Published', tone: 'success' };
}

/** An event on a public website, in the event's own time zone. */
export function organizationEventEntry(
  event: OrganizationEventSummary,
): ScheduleEntry {
  const status = eventStatus(event);
  return {
    id: event.id,
    date: dayOf(event.startsAt, event.timezone),
    title: event.title,
    timeLabel: `${formatTime(event.startsAt, { timeZone: event.timezone })} – ${formatTime(event.endsAt, { timeZone: event.timezone })}`,
    ...(multiDaySpan(event.startsAt, event.endsAt, event.timezone) ?? {}),
    sourceLabel: eventPurposeLabel(event.purpose),
    description: `${eventVisibilityLabel(event.visibility)} · ${status.label}`,
    record: { kind: 'event', id: event.id, occurrenceId: event.id },
    recordHref: recordPath({ kind: 'event', eventId: event.id }),
    activity: 'community-event',
  };
}

/** The event on the reader's calendar: their day and clock, and the time there. */
export function organizationCalendarEntry(
  event: OrganizationEventSummary,
): ScheduleEntry {
  const { there, ...times } = scheduledTimes(
    event.startsAt,
    event.endsAt,
    'timed',
    event.timezone,
  );
  const entry = organizationEventEntry(event);
  delete entry.endDate;
  return {
    ...entry,
    ...times,
    description: [entry.description, there].filter(Boolean).join(' · '),
  };
}
