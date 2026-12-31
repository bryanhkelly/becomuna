import type { WaitingPerson } from './admission-follow-up.js';

/** Classes on this page with a free seat and someone waiting for it. */
export function classesWithSeatToOffer(items: readonly WaitingPerson[]) {
  const found = new Map<string, string>();
  for (const item of items)
    if (
      item.state === 'waiting' &&
      item.registrationOpen &&
      !item.waitsForEarlier &&
      item.openSeats !== 0
    )
      found.set(item.classId, item.classTitle);
  return [...found].map(([value, label]) => ({ value, label }));
}
