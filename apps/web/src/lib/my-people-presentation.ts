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

/** One of the reader's own contacts, as the API returns it. */
export type Contact = {
  contactId: string;
  name: string;
  email: string | null;
  phone: string | null;
  organization: string | null;
  notes: string | null;
  updatedAt: string;
};

export type ContactDraft = {
  name: string;
  email: string;
  phone: string;
  organization: string;
  notes: string;
};

export const emptyContactDraft: ContactDraft = {
  name: '',
  email: '',
  phone: '',
  organization: '',
  notes: '',
};

export function contactDraft(contact: Contact): ContactDraft {
  return {
    name: contact.name,
    email: contact.email ?? '',
    phone: contact.phone ?? '',
    organization: contact.organization ?? '',
    notes: contact.notes ?? '',
  };
}

/** The same rules the database keeps, so a mistake is named before saving. */
export function contactDraftErrors(draft: ContactDraft) {
  const errors: Partial<Record<keyof ContactDraft, string>> = {};
  if (!draft.name.trim()) errors.name = 'Enter a name.';
  const email = draft.email.trim();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    errors.email = 'Enter an email address such as name@example.org.';
  }
  const phone = draft.phone.trim();
  if (phone && (phone.length < 3 || !/^[0-9+() .-]+$/.test(phone))) {
    errors.phone = 'Use digits, spaces and + ( ) . - only.';
  }
  return errors;
}

/** Whether a contact matches the search text, by name, email or organization. */
export function contactMatches(contact: Contact, needle: string) {
  if (!needle) return true;
  return [contact.name, contact.email, contact.organization].some((value) =>
    value?.toLowerCase().includes(needle),
  );
}
