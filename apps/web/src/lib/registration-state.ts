import { dayEverywhere, isDay } from './calendar-time.js';

/** Presentation gates only. The API remains the authority for participation. */
export interface RegistrationAuthority {
  personId: string;
  scope: Readonly<Record<string, unknown>>;
  validFrom: string | null;
  validTo: string | null;
}

export function enrollmentDependents<T extends RegistrationAuthority>(
  authorities: readonly T[],
  now: number,
): T[] {
  return Array.from(
    new Map(
      authorities
        .filter(
          (item) =>
            item.scope['enrollment'] === true &&
            (!item.validFrom || Date.parse(item.validFrom) <= now) &&
            (!item.validTo || Date.parse(item.validTo) > now),
        )
        .map((item) => [item.personId, item] as const),
    ).values(),
  );
}

export function registrationActions(input: {
  ready: boolean;
  windowState: string | null | undefined;
  remaining: number | null | undefined;
  reservationId: string | undefined;
}) {
  const available = input.ready && input.windowState === 'open';
  return {
    enroll:
      available &&
      (input.remaining === null ||
        (typeof input.remaining === 'number' && input.remaining > 0)) &&
      !input.reservationId,
    waitlist: available && input.remaining === 0 && !input.reservationId,
    claim: input.ready && Boolean(input.reservationId),
  };
}

/** Whether a `YYYY-MM-DD` birth date belongs to someone 18 or older everywhere. */
export function isAdultBirthDate(value: string, now = new Date()): boolean {
  const [year = 0] = value.split('-').map(Number);
  if (!isDay(value) || year <= 1900) return false;
  // Someone born on February 29 turns 18 on March 1 of a shorter year.
  return `${year + 18}${value.slice(4)}` <= dayEverywhere(now);
}
