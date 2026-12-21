/**
 * The span of an event that runs past the day it starts: the last day it covers
 * and a time label naming both dates. Undefined for an event within one day.
 * An event that ends at midnight ends on the day before.
 */
export function multiDaySpan(
  startsAt: string,
  endsAt: string,
  timeZone?: string,
): { endDate: string; timeLabel: string } | undefined {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (!(end > start)) return undefined;
  const zone = timeZone ? { timeZone } : {};
  const day = new Intl.DateTimeFormat('en-CA', {
    ...zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const endDate = day.format(new Date(end.getTime() - 1));
  if (endDate <= day.format(start)) return undefined;
  const at = new Intl.DateTimeFormat(undefined, {
    ...zone,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  return { endDate, timeLabel: `${at.format(start)} – ${at.format(end)}` };
}
