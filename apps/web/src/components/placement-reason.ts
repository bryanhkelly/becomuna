import { formText } from '../lib/operation-draft.js';

/** Staff may place someone whom the program's rule would not let in, and say
 * why. The program and the audit record keep it. */
export const placementReasonField = {
  name: 'placementReason',
  label: 'Why you place them yourself',
  description:
    'Needed only when the program would not let them register: for example without an invitation or an accepted offer, or after registration closed. The program keeps it.',
  validate: (value: unknown) =>
    formText(value).trim().length > 500
      ? 'Use at most 500 characters.'
      : undefined,
} as const;

export function placementReason(value: unknown) {
  const reason = formText(value).trim();
  return reason ? { placementReason: reason } : {};
}
