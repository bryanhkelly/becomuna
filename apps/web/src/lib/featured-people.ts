/** Public presentation only. Never convert a private person or selection into a public profile. */
const roles = {
  teacher: 'Teacher',
  faculty: 'Faculty',
  instructor: 'Instructor',
  speaker: 'Guest speaker',
  mentor: 'Mentor',
  facilitator: 'Facilitator',
  leader: 'Institutional leader',
  expert: 'Subject matter expert',
  author: 'Content author',
  advisor: 'Advisor',
} as const;

export type FeaturedRole = keyof typeof roles;

export interface FeaturedPerson {
  displayName: string;
  title: string;
  biography: string;
  expertise: string[];
  role: FeaturedRole;
}

export const featuredRoleOptions = (Object.keys(roles) as FeaturedRole[]).map(
  (value) => ({ value, label: roles[value] }),
);

export function featuredRoleLabel(role: FeaturedRole): string {
  return roles[role];
}

function isRole(value: unknown): value is FeaturedRole {
  return typeof value === 'string' && Object.hasOwn(roles, value);
}

function textField(value: unknown, maximum: number): value is string {
  return typeof value === 'string' && value.length <= maximum;
}

function isExpertise(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= 20 &&
    value.every(
      (item: unknown) => textField(item, 100) && item.trim().length > 0,
    )
  );
}

/**
 * Parse an already authorized server projection, not a website draft.
 * This structural check is defense in depth; it does not authorize disclosure.
 * Reject the entire malformed entry rather than displaying partial private data.
 */
export function parseFeaturedPeople(value: unknown): FeaturedPerson[] {
  if (!Array.isArray(value) || value.length > 30) return [];
  const result: FeaturedPerson[] = [];
  for (const item of value as unknown[]) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    if (
      Object.keys(record).length !== 5 ||
      !textField(record['displayName'], 200) ||
      !record['displayName'].trim() ||
      !textField(record['title'], 200) ||
      !record['title'].trim() ||
      !textField(record['biography'], 4000) ||
      !isExpertise(record['expertise']) ||
      !isRole(record['role'])
    ) {
      continue;
    }
    result.push({
      displayName: record['displayName'],
      title: record['title'],
      biography: record['biography'],
      expertise: [...record['expertise']],
      role: record['role'],
    });
  }
  return result;
}
