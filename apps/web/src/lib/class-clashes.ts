import type { paths } from '@becomuna/sdk';
import { explainNotFound } from './api-error.js';
import { formatDateTime, formatTime } from './format.js';

export type ClassClash =
  paths['/api/v1/classes/{classId}/schedule-check']['get']['responses'][200]['content']['application/json']['clashes'][number];

/** One clash in words. A booking the reader may not see is not described. */
export function clashText(clash: ClassClash, timeZone: string): string {
  if (clash.kind === 'closure')
    return `${clash.title ?? 'A closure'}: no classes that day.`;
  const span =
    clash.startsAt && clash.endsAt
      ? `${formatDateTime(clash.startsAt, { timeZone })} – ${formatTime(clash.endsAt, { timeZone })}`
      : '';
  if (clash.kind === 'room')
    return `${clash.title ?? 'Something else'} has the room, ${span}.`;
  const name = clash.personName ?? 'A teacher';
  if (!clash.title || !span) return `${name} is already booked then.`;
  return `${name} is teaching ${clash.title}, ${span}.`;
}

type StaffClash =
  paths['/api/v1/classes/{classId}/staff-clashes']['get']['responses'][200]['content']['application/json']['items'][number];

/** Sessions somebody is busy during, before they join the class. */
export function staffClashText(
  clashes: readonly StaffClash[],
  timeZone: string,
): string {
  const named = clashes
    .slice(0, 5)
    .map(
      (clash) =>
        `${formatDateTime(clash.startsAt, { timeZone })}${clash.otherTitle ? ` (${clash.otherTitle})` : ''}`,
    )
    .join(', ');
  const more = clashes.length - 5;
  return `This person is already booked during ${clashes.length === 1 ? 'a session' : `${clashes.length} sessions`} of this class: ${named}${more > 0 ? ` and ${more} more` : ''}.`;
}

/**
 * Reads what a person is booked for. Only people placed as staff have such a
 * read, so its "not found" is explained as the step that is still missing.
 */
export async function placedStaffRead<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    throw explainNotFound(
      error,
      'This person is not placed as staff yet. Open them under People, choose Teaching, then Place as staff. After that, assign them here.',
    );
  }
}
