/** Why a student left, the same at every school. State codes map to these. */
export const exitReasons = [
  'transfer_district',
  'transfer_state',
  'transfer_other_state',
  'transfer_private',
  'home_school',
  'left_country',
  'dropped_out',
  'illness',
  'expelled',
  'aged_out',
  'deceased',
  'other',
  'unknown',
] as const;
export type ExitReason = (typeof exitReasons)[number];
