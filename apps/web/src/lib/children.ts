import type { paths } from '@becomuna/sdk';

type ChildBody =
  paths['/api/v1/me/children/{declarationId}']['put']['requestBody']['content']['application/json'];
export type ChildRelationship = ChildBody['relationship'];

export const relationshipLabels: Record<ChildRelationship, string> = {
  parent: 'Parent',
  legal_guardian: 'Legal guardian',
  foster_parent: 'Foster parent',
  grandparent: 'Grandparent',
  other: 'Other',
};

function isRelationship(value: string): value is ChildRelationship {
  return Object.hasOwn(relationshipLabels, value);
}

/** Why a birth date cannot be used for a child, compared on `today`
 * (`YYYY-MM-DD`). */
export function childBirthDateError(
  value: string,
  today: string,
): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'Enter a birth date.';
  if (value > today) return 'The birth date cannot be in the future.';
  const eighteenth = `${Number(value.slice(0, 4)) + 18}${value.slice(4)}`;
  return eighteenth <= today
    ? 'Someone 18 or older creates their own account.'
    : undefined;
}

/** The request for a child, or undefined while the relationship is unknown. */
export function childBody(input: {
  givenName: string;
  familyName: string;
  birthDate: string;
  relationship: string;
}): ChildBody | undefined {
  return isRelationship(input.relationship)
    ? {
        givenName: input.givenName.trim(),
        familyName: input.familyName.trim(),
        birthDate: input.birthDate,
        relationship: input.relationship,
      }
    : undefined;
}
