import type { paths } from '@becomuna/sdk';
import { addDays, isDay, startOfDay } from './calendar-time.js';

export type PickupCollectors =
  paths['/api/v1/me/pickup-collectors']['get']['responses'][200]['content']['application/json'];
export type PickupCollector = PickupCollectors['items'][number];
export type CustodyHold =
  paths['/api/v1/student-custody-holds']['get']['responses'][200]['content']['application/json']['items'][number];
export type ReleaseBasis = NonNullable<CustodyHold['release']>['basis'];

export const custodyHoldsPath = '/student-services?section=custody-holds';

/** The holds with the one a request to lift it is about open. */
export function custodyReleasePath(releaseId: string) {
  return `${custodyHoldsPath}&request=${encodeURIComponent(releaseId)}`;
}

export const releaseBases: Record<ReleaseBasis, string> = {
  court_order: 'A court order was checked',
  guardian_agreement: 'Every guardian involved confirmed it',
  emergency_over: 'The emergency is over',
  recorded_in_error: 'The hold was recorded by mistake',
};

/** The end of a chosen day where the person is, or an error to show. */
export function lastDay(
  date: string,
  now = new Date(),
): { validTo?: string; error?: string } {
  if (!date) return {};
  if (!isDay(date)) return { error: 'Choose a date.' };
  // The last second of the day, whether the day has 23, 24 or 25 hours.
  const end = new Date(startOfDay(addDays(date, 1)).getTime() - 1000);
  return end <= now
    ? { error: 'Choose today or a later day.' }
    : { validTo: end.toISOString() };
}

const plain = (value: string) => value.trim().replace(/\s+/g, ' ');

/** An adult already on the list, so the same person is not added twice. */
export function alreadyCollects(
  items: readonly PickupCollector[],
  givenName: string,
  familyName: string,
): boolean {
  const wanted = `${plain(givenName)} ${plain(familyName)}`.toLowerCase();
  return items.some(
    (item) =>
      !item.isSelf &&
      `${item.givenName} ${item.familyName}`.toLowerCase() === wanted,
  );
}

/** Where a hold stands now. */
export function holdState(
  hold: Pick<CustodyHold, 'validFrom' | 'release'>,
  now = new Date(),
): { label: string; tone: 'danger' | 'attention' | 'info' } {
  if (hold.release) return { label: 'Lift requested', tone: 'attention' };
  return new Date(hold.validFrom) > now
    ? { label: 'Not started', tone: 'info' }
    : { label: 'In effect', tone: 'danger' };
}
