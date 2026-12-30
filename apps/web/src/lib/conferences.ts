import { decodeUuidPathParam } from '@becomuna/sdk';
import { formatDateTimeRange } from './format.js';

export interface ConferenceBooking {
  id: string;
  seriesId: string;
  title: string;
  state: string;
  learnerId: string;
  startsAt: string | null;
  endsAt: string | null;
}

export interface ConferenceSlot {
  id: string;
  seriesId: string;
  title: string;
  startsAt: string | null;
  endsAt: string | null;
  remaining: number;
}

const byStart = (
  a: { startsAt: string | null },
  b: { startsAt: string | null },
) => (a.startsAt ?? '').localeCompare(b.startsAt ?? '');

/** When a conference or appointment is, in the reader's own format. */
export function conferenceWhen(item: {
  startsAt: string | null;
  endsAt: string | null;
}): string {
  return formatDateTimeRange(item.startsAt, item.endsAt);
}

/** Booked conferences that have not started, soonest first. */
export function upcomingConferences<T extends ConferenceBooking>(
  items: readonly T[],
  now = Date.now(),
): T[] {
  return items
    .filter(
      (item) =>
        item.state === 'booked' &&
        item.startsAt !== null &&
        Date.parse(item.startsAt) > now,
    )
    .sort(byStart);
}

/**
 * The conference an address names: by its id, or by when it starts and, when
 * known, the series it belongs to.
 */
export function requestedConference<T extends ConferenceBooking>(
  items: readonly T[],
  params: URLSearchParams,
): T | undefined {
  const named = params.get('conference');
  const id = named && (decodeUuidPathParam(named) ?? named);
  if (id) return items.find((item) => item.id === id);
  const at = Date.parse(params.get('at') ?? '');
  if (Number.isNaN(at)) return undefined;
  const among = params.get('series');
  const series = among && (decodeUuidPathParam(among) ?? among);
  const matches = items.filter(
    (item) =>
      item.startsAt !== null &&
      Date.parse(item.startsAt) === at &&
      (!series || item.seriesId === series),
  );
  // A cancelled booking can share its time with the one that replaced it.
  return matches.find((item) => item.state !== 'cancelled') ?? matches[0];
}

/** Conferences still to happen first, soonest first; then the latest past. */
export function orderedConferences<T extends ConferenceBooking>(
  items: readonly T[],
  now = Date.now(),
): T[] {
  const upcoming = upcomingConferences(items, now);
  const listed = new Set(upcoming.map((item) => item.id));
  return [
    ...upcoming,
    ...items
      .filter((item) => !listed.has(item.id))
      .sort((a, b) => byStart(b, a)),
  ];
}

export function availableSlots<T extends ConferenceSlot>(
  items: readonly T[],
  seriesId?: string,
): T[] {
  return items
    .filter(
      (item) => item.remaining > 0 && (!seriesId || item.seriesId === seriesId),
    )
    .sort(byStart);
}

const statuses: Record<
  string,
  { label: string; tone: 'info' | 'success' | 'neutral' }
> = {
  booked: { label: 'Booked', tone: 'info' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  completed: { label: 'Completed', tone: 'success' },
  no_show: { label: 'No show', tone: 'neutral' },
};

export function conferenceStatus(state: string) {
  return (
    statuses[state] ?? {
      label: state.replaceAll('_', ' '),
      tone: 'neutral' as const,
    }
  );
}

/** Whether the conversation happened, which a booking alone does not say. */
export function conferenceOutcome(state: string): string {
  return state === 'completed' ? 'Held' : state === 'no_show' ? 'No show' : '—';
}
