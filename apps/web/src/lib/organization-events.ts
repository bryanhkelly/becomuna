import type { ScheduleEntry } from '@becomuna/brentwood';
import { recordPath } from './record-routes.js';
import { multiDaySpan } from './calendar-span.js';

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

function localDate(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
}

function localTime(value: string, timeZone: string) {
  return new Intl.DateTimeFormat(undefined, {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

/** Agenda rows in the event's own time zone. */
export function organizationEventEntry(
  event: OrganizationEventSummary,
): ScheduleEntry {
  const status = eventStatus(event);
  return {
    id: event.id,
    date: localDate(event.startsAt, event.timezone),
    title: event.title,
    timeLabel: `${localTime(event.startsAt, event.timezone)} – ${localTime(event.endsAt, event.timezone)}`,
    ...(multiDaySpan(event.startsAt, event.endsAt, event.timezone) ?? {}),
    sourceLabel: eventPurposeLabel(event.purpose),
    description: `${eventVisibilityLabel(event.visibility)} · ${status.label}`,
    record: { kind: 'event', id: event.id, occurrenceId: event.id },
    recordHref: recordPath({ kind: 'event', eventId: event.id }),
    activity: 'community-event',
  };
}
