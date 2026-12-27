import type { paths } from '@becomuna/sdk';

export type EventGuest =
  paths['/api/v1/calendar-events/{eventId}/guests']['get']['responses'][200]['content']['application/json']['items'][number];

/** The complete email address in what someone typed, or undefined. The API
 * decides; this only tells an address from a name. */
export function typedEmail(value: string): string | undefined {
  const email = value.trim().toLowerCase();
  return email.length <= 254 &&
    /^[a-z0-9.!#$%&'*+/=?^_{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,63}$/.test(
      email,
    )
    ? email
    : undefined;
}

const answers: Record<EventGuest['responseState'], string> = {
  invited: 'No answer yet',
  accepted: 'Accepted',
  declined: 'Declined',
  tentative: 'Maybe',
};

/** The guest's answer, or why they have not been asked yet. */
export function guestStatus(guest: EventGuest): string {
  if (guest.responseState !== 'invited') return answers[guest.responseState];
  if (guest.emailState === 'waiting') return 'Emailed when published';
  if (guest.emailState === 'queued') return 'Email on its way';
  if (guest.emailState === 'not_delivered') return 'Email not delivered';
  return answers.invited;
}
