import { orderPersonalCalendar } from './personal-calendar.js';

export function localDayRange(now: Date) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { startsAt: start.toISOString(), endsAt: end.toISOString() };
}

type TimedRecord = { id: string; startsAt: string; endsAt: string };

/** Preserve overnight items, and use half-open local civil-day boundaries. */
export function dailyAgenda<T extends TimedRecord>(
  items: readonly T[],
  range: ReturnType<typeof localDayRange>,
): T[] {
  const start = Date.parse(range.startsAt);
  const end = Date.parse(range.endsAt);
  return orderPersonalCalendar(
    items.filter(
      (item) =>
        Date.parse(item.startsAt) < end &&
        Date.parse(item.endsAt) > start &&
        Date.parse(item.endsAt) > Date.parse(item.startsAt),
    ),
  );
}

/** The account calendar is self-authorized across all organizations.
 * Only surface learning events in the resolved workspace on workspace screens.
 */
export function workspaceLearningAgenda<
  T extends TimedRecord & {
    source: string;
    organizationId: string | null;
    operationId: string | null;
  },
>(
  items: readonly T[],
  range: ReturnType<typeof localDayRange>,
  organizationId: string,
  operationId?: string | null,
): T[] {
  return dailyAgenda(
    items.filter(
      (item) =>
        item.source === 'learning' &&
        item.organizationId === organizationId &&
        (!operationId || item.operationId === operationId),
    ),
    range,
  );
}
