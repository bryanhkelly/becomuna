import type { paths } from '@becomuna/sdk';
import { formatDateTime, formatTime } from './format.js';

export type ClassClash =
  paths['/api/v1/classes/{classId}/schedule-check']['get']['responses'][200]['content']['application/json']['clashes'][number];

/** One clash in words. A booking the reader may not see is not described. */
export function clashText(clash: ClassClash, timeZone: string): string {
  if (clash.kind === 'closure')
    return `${clash.title ?? 'A closure'}: no classes that day.`;
  const name = clash.personName ?? 'A teacher';
  if (!clash.title || !clash.startsAt || !clash.endsAt)
    return `${name} is already booked then.`;
  return `${name} is teaching ${clash.title}, ${formatDateTime(clash.startsAt, { timeZone })} – ${formatTime(clash.endsAt, { timeZone })}.`;
}
