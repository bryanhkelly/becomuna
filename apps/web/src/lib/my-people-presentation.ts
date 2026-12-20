/** Presentation helpers for the People page of learners, guardians and
 * instructors: the circles the API returned, gathered by person. */

export type CircleKind = 'class' | 'study_group' | 'teaching' | 'dependent';

export type SharedContacts = {
  sharedBy: 'self' | 'guardian';
  name: string;
  contacts: { kind: 'email' | 'phone'; value: string }[];
};

export type CirclePerson = {
  personId: string;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  relationship: string;
  context: string | null;
  messageClassId: string | null;
  shared: SharedContacts | null;
};

export type Circle = {
  kind: CircleKind;
  id: string;
  label: string;
  people: CirclePerson[];
};

/** The person as the rest of the page shows them, gathered across circles. */
export type Person = {
  personId: string;
  name: string;
  connections: { circle: Circle; person: CirclePerson }[];
};

const relationshipLabels: Record<string, string> = {
  classmate: 'Classmate',
  study_group_member: 'Study group member',
  learner: 'Learner',
  guardian: 'Guardian',
  teacher: 'Teacher',
  registrar: 'Registrar',
};

export function relationshipLabel(code: string) {
  const known = relationshipLabels[code];
  if (known) return known;
  const words = code.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function personName(person: CirclePerson) {
  return `${person.preferredName ?? person.givenName} ${person.familyName}`;
}

/** Collects a person's connections across the given circles, in order. */
export function gatherPeople(circles: readonly Circle[]) {
  const people = new Map<string, Person>();
  for (const circle of circles) {
    for (const person of circle.people) {
      const existing = people.get(person.personId);
      if (existing) existing.connections.push({ circle, person });
      else
        people.set(person.personId, {
          personId: person.personId,
          name: personName(person),
          connections: [{ circle, person }],
        });
    }
  }
  return [...people.values()];
}

export const circleView = (circle: Pick<Circle, 'kind' | 'id'>) =>
  `${circle.kind}:${circle.id}`;

/** Where a person's People come from beyond their own circles. */
export type PeopleDestinations = {
  organizations: readonly {
    organizationId: string;
    name: string;
    platform: boolean;
    canInvite: boolean;
  }[];
  platformAccounts: boolean;
};

const ORGANIZATION_VIEW = 'organization:';

/** The rail view id of an organization's people. */
export function organizationView(organizationId: string) {
  return `${ORGANIZATION_VIEW}${organizationId}`;
}

/** The organization a rail view shows, if it is one the reader may read. */
export function viewedOrganization(
  view: string,
  destinations: PeopleDestinations | undefined,
) {
  if (!view.startsWith(ORGANIZATION_VIEW)) return undefined;
  const id = view.slice(ORGANIZATION_VIEW.length);
  return destinations?.organizations.find(
    (organization) => organization.organizationId === id,
  );
}

/** The places the Add menu offers: only organizations the reader may invite
 * into, each named, the platform organization last. */
export function addDestinations(destinations: PeopleDestinations | undefined) {
  return (destinations?.organizations ?? [])
    .filter((organization) => organization.canInvite)
    .map((organization) => ({
      id: organization.organizationId,
      label: `Invite to ${organization.name}`,
    }));
}

const accountStatusLabels: Record<string, string> = {
  active: 'Active',
  pending: 'Invited',
  disabled: 'Disabled',
};

export function accountStatusLabel(status: string) {
  return accountStatusLabels[status] ?? relationshipLabel(status);
}
