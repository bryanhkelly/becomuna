import type { paths } from '@becomuna/sdk';
import type { StatusTone } from './person-record.js';

export type RoomSupervisionPlacement =
  paths['/api/v1/organizations/{organizationId}/people/{personId}/room-supervision']['get']['responses'][200]['content']['application/json']['items'][number];

const missing: Record<
  NonNullable<RoomSupervisionPlacement['blocker']>,
  string
> = {
  self: 'You cannot approve yourself. Ask another manager.',
  minor: 'People under 18 cannot supervise rooms.',
  role: 'They need the Room facilitator role for this program first. Give it under Access.',
  clearance:
    'They need a current clearance that someone else has verified. Add or verify it under Professional records.',
};

const soon = 30 * 24 * 60 * 60 * 1000;

/** Whether an approval ends within 30 days, as professional records count. */
export function roomSupervisionEndsSoon(
  placement: RoomSupervisionPlacement,
  now = Date.now(),
): boolean {
  return (
    placement.approved &&
    placement.approvedUntil !== null &&
    Date.parse(placement.approvedUntil) - now <= soon
  );
}

/** Whether someone may supervise a program's rooms, and what is missing. */
export function roomSupervisionStatus(
  placement: RoomSupervisionPlacement,
  formatDate: (value: string) => string,
  now = Date.now(),
): { label: string; tone: StatusTone; detail: string } {
  const need = placement.blocker ? missing[placement.blocker] : '';
  if (!placement.approved)
    return {
      label: 'Not approved',
      tone: 'neutral',
      detail: need || 'Ready to approve.',
    };
  const facts = [
    placement.approvedUntil
      ? `Until ${formatDate(placement.approvedUntil)}`
      : 'No end date',
    placement.approvedBy ? `Approved by ${placement.approvedBy}` : '',
    placement.clearance ? `On ${placement.clearance}` : '',
  ].filter(Boolean);
  // Approved, but without the role they cannot check learners in.
  if (placement.blocker === 'role')
    return {
      label: 'Role missing',
      tone: 'attention',
      detail: [...facts, missing.role].join(' · '),
    };
  // Sessions running past the end date cannot be given to them.
  return roomSupervisionEndsSoon(placement, now)
    ? {
        label: 'Ends soon',
        tone: 'attention',
        detail: [
          ...facts,
          placement.blocker
            ? missing[placement.blocker]
            : 'Renew it to keep them on later sessions.',
        ].join(' · '),
      }
    : { label: 'Approved', tone: 'success', detail: facts.join(' · ') };
}
