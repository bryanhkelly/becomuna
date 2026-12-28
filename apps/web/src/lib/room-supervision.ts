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

/** Whether someone may supervise a program's rooms, and what is missing. */
export function roomSupervisionStatus(
  placement: RoomSupervisionPlacement,
  formatDate: (value: string) => string,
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
  return placement.blocker === 'role'
    ? {
        label: 'Role missing',
        tone: 'attention',
        detail: [...facts, missing.role].join(' · '),
      }
    : { label: 'Approved', tone: 'success', detail: facts.join(' · ') };
}
