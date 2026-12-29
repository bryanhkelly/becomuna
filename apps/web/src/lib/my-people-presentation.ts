/** Presentation helpers for the People page of learners, guardians and
 * instructors: the circles the API returned, gathered by person. */

export type CircleKind =
  | 'class'
  | 'study_group'
  | 'teaching'
  | 'session'
  | 'dependent'
  | 'organization';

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
  organization_administrator: 'Organization administrator',
  site_leader: 'Site leader',
  child: 'Your child',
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

/** People opened at one organization, with its directory and access tools. */
export function organizationPeopleHref(organizationId: string) {
  return `/people?view=${encodeURIComponent(organizationView(organizationId))}`;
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

/** The staff circles of organizations whose whole directory the reader may
 * read add nothing to it, so the directory stands for them. */
export function circlesBesideDirectories<
  Item extends Pick<Circle, 'kind' | 'id'>,
>(
  circles: readonly Item[],
  destinations: Pick<PeopleDestinations, 'organizations'> | undefined,
) {
  const directories = new Set(
    destinations?.organizations.map((item) => item.organizationId),
  );
  return circles.filter(
    (circle) => circle.kind !== 'organization' || !directories.has(circle.id),
  );
}

/** One organization's visible people, as the first page of its people view. */
export type OrganizationPeople<Item extends { personId: string }> = {
  organizationId: string;
  name: string;
  people: readonly Item[];
};

/** A person's places in the reader's organizations, gathered by person. */
export function gatherOrganizationPeople<Item extends { personId: string }>(
  organizations: readonly OrganizationPeople<Item>[],
  readerId: string | undefined,
) {
  const people = new Map<
    string,
    { organization: OrganizationPeople<Item>; person: Item }[]
  >();
  for (const organization of organizations) {
    for (const person of organization.people) {
      if (person.personId === readerId) continue;
      const places = people.get(person.personId) ?? [];
      places.push({ organization, person });
      people.set(person.personId, places);
    }
  }
  return people;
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

/** Where Add saves a person: the reader's own contacts, or an organization they invite into. */
export const SAVE_TO_CONTACTS = 'my-contacts';

/** The Add panel's draft. The destination is chosen last, when saving. */
export type AddPersonDraft = {
  givenName: string;
  familyName: string;
  email: string;
  phone: string;
  organization: string;
  notes: string;
  /** SAVE_TO_CONTACTS, or the id of an organization the reader may invite into. */
  saveTo: string;
  roleCode: string;
  scopeKind: string;
  scopeId: string;
};

export const emptyAddPersonDraft: AddPersonDraft = {
  givenName: '',
  familyName: '',
  email: '',
  phone: '',
  organization: '',
  notes: '',
  saveTo: SAVE_TO_CONTACTS,
  roleCode: '',
  scopeKind: 'organization',
  scopeId: '',
};

/**
 * Where each invitable role may apply, as the database's staff_role accepts
 * it. A role sent with any other scope is refused.
 */
const invitationRoleScopes: Record<string, readonly string[]> = {
  teacher: ['operation', 'site', 'class'],
  registrar: ['organization', 'operation', 'site', 'network'],
  room_facilitator: ['operation', 'site'],
  site_leader: ['site'],
  learner: ['operation', 'site', 'class'],
  guardian: ['organization', 'operation'],
  partner_administrator: ['organization'],
  organization_administrator: ['organization'],
  credential_author: ['operation'],
  credential_approver: ['operation'],
  credential_issuer: ['operation'],
  credential_revoker: ['operation'],
  safeguarding_team: ['organization', 'operation'],
  health_staff: ['organization', 'operation'],
  support_coordinator: ['organization', 'operation'],
  finance: ['organization', 'operation'],
};

/** The scope kinds a role may be invited to; every kind before a role is chosen. */
export function invitationScopeKinds<Kind extends string>(
  roleCode: string,
  kinds: readonly Kind[],
): Kind[] {
  const allowed = invitationRoleScopes[roleCode];
  return allowed ? kinds.filter((kind) => allowed.includes(kind)) : [...kinds];
}

/** The contact an Add draft saves when it goes to My contacts. */
export function addPersonContact(draft: AddPersonDraft): ContactDraft {
  return {
    name: `${draft.givenName.trim()} ${draft.familyName.trim()}`.trim(),
    email: draft.email,
    phone: draft.phone,
    organization: draft.organization,
    notes: draft.notes,
  };
}

/**
 * Messages for an Add draft, keyed by field. A contact needs only a name; an
 * invitation needs both names, an email, a role and where the role applies.
 */
export function addPersonErrors(draft: AddPersonDraft) {
  const errors: Partial<Record<keyof AddPersonDraft, string>> = {};
  if (draft.saveTo === SAVE_TO_CONTACTS) {
    const contact = contactDraftErrors(addPersonContact(draft));
    if (contact.name) errors.givenName = 'Enter a name.';
    if (contact.email) errors.email = contact.email;
    if (contact.phone) errors.phone = contact.phone;
    return errors;
  }
  if (!draft.givenName.trim()) errors.givenName = 'Enter a first name.';
  if (!draft.familyName.trim()) errors.familyName = 'Enter a last name.';
  const email = draft.email.trim();
  if (!email) errors.email = 'Enter an email address to invite them.';
  else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    errors.email = 'Enter an email address such as name@example.org.';
  if (!draft.roleCode) errors.roleCode = 'Choose a role.';
  else if (invitationScopeKinds(draft.roleCode, [draft.scopeKind]).length === 0)
    errors.scopeKind = 'This role cannot apply there. Choose another place.';
  if (!draft.scopeId) errors.scopeId = 'Choose where the role applies.';
  return errors;
}
