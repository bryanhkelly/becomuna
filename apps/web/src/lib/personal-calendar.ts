import { formatMonth } from './format.js';
export function personalCalendarMonth(year: number, month: number) {
  const start = new Date(year, month, 1);
  const end = new Date(year, month + 1, 1);
  return {
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    label: formatMonth(start),
  };
}

export function orderPersonalCalendar<
  T extends { id: string; startsAt: string },
>(items: readonly T[]): T[] {
  return [...items].sort(
    (a, b) =>
      Date.parse(a.startsAt) - Date.parse(b.startsAt) ||
      a.id.localeCompare(b.id),
  );
}
