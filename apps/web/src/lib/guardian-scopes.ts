import type { paths } from '@becomuna/sdk';

export type GuardianScope =
  paths['/api/v1/organizations/{organizationId}/guardian-authorities']['post']['requestBody']['content']['application/json']['scope'];

export type GuardianScopeKey = keyof GuardianScope;

/** Plain-language labels for every guardian authority scope the API accepts. */
export const scopeLabels: readonly { key: GuardianScopeKey; label: string }[] =
  [
    { key: 'enrollment', label: 'Enrollment' },
    { key: 'attendance', label: 'Attendance' },
    { key: 'learning', label: 'Learning progress' },
    { key: 'instruction', label: 'Instruction and coursework' },
    { key: 'gradebook', label: 'Grades' },
    { key: 'academic_records', label: 'Report cards and academic records' },
    { key: 'credentials', label: 'Credentials' },
    { key: 'conference', label: 'Conferences' },
    { key: 'purchase', label: 'Purchases' },
    { key: 'support', label: 'Learning support' },
    { key: 'health', label: 'Health' },
    { key: 'custody', label: 'Custody' },
  ];

/** Only someone who leads where the child learns may grant these. */
const leaderScopes: readonly GuardianScopeKey[] = [
  'support',
  'health',
  'custody',
];

/** What a school may let a guardian who added their own child do. Enrollment
 * is always part of it, so it is not a choice. */
export function confirmableScopes(canGrantAll: boolean) {
  return scopeLabels.filter(
    ({ key }) =>
      key !== 'enrollment' && (canGrantAll || !leaderScopes.includes(key)),
  );
}

/** Ticked to start with: a confirmed guardian reads the child's records unless
 * staff decide otherwise. */
export const startsGranted = (key: GuardianScopeKey) =>
  key === 'academic_records' || key === 'credentials';
