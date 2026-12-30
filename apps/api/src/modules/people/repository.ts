import type { Sql } from '../../foundation/database.js';

export type SharedContacts = {
  sharedBy: 'self' | 'guardian';
  name: string;
  contacts: { kind: 'email' | 'phone'; value: string }[];
};

export type MyPersonRow = {
  circle_kind:
    'class' | 'study_group' | 'teaching' | 'dependent' | 'organization';
  circle_id: string;
  circle_label: string;
  person_id: string;
  given_name: string;
  family_name: string;
  preferred_name: string | null;
  relationship: string;
  context: string | null;
  message_class_id: string | null;
  shared: SharedContacts | null;
};

/** The signed-in person's circles, one row per person in each circle. */
export function myPeople(sql: Sql, limit: number) {
  return sql.query<MyPersonRow>(
    `SELECT circle_kind, circle_id, circle_label, person_id, given_name, family_name,
       preferred_name, relationship, context, message_class_id, shared
     FROM becomuna_auth.my_people($1)`,
    [limit],
  );
}

export type ContactSharingRow = {
  class_id: string;
  class_title: string;
  subject_id: string;
  given_name: string;
  family_name: string;
  preferred_name: string | null;
  is_self: boolean;
  can_decide: boolean;
  shared: boolean;
  shared_by: string | null;
  decided_at: Date | null;
};

/** The contact sharing choices the signed-in person makes. */
export function myContactSharing(sql: Sql) {
  return sql.query<ContactSharingRow>(
    `SELECT class_id, class_title, subject_id, given_name, family_name, preferred_name,
       is_self, can_decide, shared, shared_by, decided_at
     FROM becomuna_auth.my_contact_sharing()`,
  );
}

export function setContactSharing(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    classId: string;
    personId: string;
    shared: boolean;
  },
) {
  return sql.query<{ shared: boolean }>(
    'SELECT becomuna_auth.set_contact_sharing($1, $2, $3, $4, $5) AS shared',
    [
      input.sessionId,
      input.digest,
      input.classId,
      input.personId,
      input.shared,
    ],
  );
}

export type PeopleDestinations = {
  organizations: {
    organizationId: string;
    name: string;
    platform: boolean;
    canInvite: boolean;
  }[];
  platformAccounts: boolean;
};

/** Which organizations' people the signed-in person may read and invite
 * into, and whether they may search platform accounts. */
export function myPeopleDestinations(sql: Sql) {
  return sql.query<{ destinations: PeopleDestinations }>(
    'SELECT becomuna_auth.my_people_destinations() AS destinations',
  );
}

export type PlatformAccountRow = {
  person_id: string;
  given_name: string;
  family_name: string;
  preferred_name: string | null;
  email: string | null;
  account_status: string;
  organizations: { organizationId: string; name: string }[];
};

/** Accounts matching a name or email, for an account administrator. Every
 * search is audited by the database. */
export function platformFindAccounts(
  sql: Sql,
  input: { sessionId: string; digest: string; query: string; limit: number },
) {
  return sql.query<PlatformAccountRow>(
    `SELECT person_id, given_name, family_name, preferred_name, email, account_status, organizations
     FROM becomuna_auth.platform_find_accounts($1, $2, $3, $4)`,
    [input.sessionId, input.digest, input.query, input.limit],
  );
}

export type RecordMatchRow = {
  kind:
    | 'child'
    | 'person'
    | 'contact'
    | 'class'
    | 'assignment'
    | 'class_assignment'
    | 'program'
    | 'site'
    | 'application'
    | 'my_application'
    | 'event'
    | 'personal_event'
    | 'conversation'
    | 'credential'
    | 'child_credential'
    | 'purchase'
    | 'invoice';
  id: string;
  organization_id: string | null;
  title: string;
  detail: string | null;
};

/** Records whose name matches and whose page the signed-in person may open. */
export function searchMyRecords(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId?: string | undefined;
    query: string;
  },
) {
  return sql.query<RecordMatchRow>(
    `SELECT kind, id, organization_id, title, detail
     FROM becomuna_auth.search_my_records($1, $2, $3, $4)`,
    [input.sessionId, input.digest, input.organizationId ?? null, input.query],
  );
}

export type RecordPlaceRow = {
  kind: RecordMatchRow['kind'];
  id: string;
  class_id: string | null;
  operation_id: string | null;
  deployment_id: string | null;
  person_id: string | null;
};

/** What the pages of these matches are addressed by, besides the record. */
export function searchMatchPlaces(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId?: string | undefined;
    ids: string[];
  },
) {
  return sql.query<RecordPlaceRow>(
    `SELECT kind, id, class_id, operation_id, deployment_id, person_id
     FROM becomuna_auth.my_search_match_places($1, $2, $3, $4)`,
    [input.sessionId, input.digest, input.organizationId ?? null, input.ids],
  );
}

export type ContactRow = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  organization_name: string | null;
  notes: string | null;
  updated_at: Date;
};

const contactColumns =
  'id, name, email, phone, organization_name, notes, updated_at';

/** The contacts the signed-in person keeps for themselves. */
export function myContacts(sql: Sql) {
  return sql.query<ContactRow>(
    `SELECT ${contactColumns} FROM becomuna_auth.my_contacts()`,
  );
}

export type ContactInput = {
  name: string;
  email?: string | null;
  phone?: string | null;
  organization?: string | null;
  notes?: string | null;
};

/** Adds or changes one of the signed-in person's contacts. */
export function saveMyContact(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    contactId: string;
  } & ContactInput,
) {
  return sql.query<ContactRow>(
    `SELECT ${contactColumns}
     FROM becomuna_auth.save_my_contact($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      input.sessionId,
      input.digest,
      input.contactId,
      input.name,
      input.email ?? null,
      input.phone ?? null,
      input.organization ?? null,
      input.notes ?? null,
    ],
  );
}

/** Deletes one of the signed-in person's contacts. */
export function deleteMyContact(
  sql: Sql,
  input: { sessionId: string; digest: string; contactId: string },
) {
  return sql.query<{ deleted: boolean }>(
    'SELECT becomuna_auth.delete_my_contact($1, $2, $3) AS deleted',
    [input.sessionId, input.digest, input.contactId],
  );
}

export type ChildRelationship =
  'parent' | 'legal_guardian' | 'foster_parent' | 'grandparent' | 'other';

export type ChildInput = {
  givenName: string;
  familyName: string;
  birthDate: string;
  relationship: ChildRelationship;
};

/** Adds a child without an account; the adult vouches for the relationship. */
export function birthDateRequired(sql: Sql, classId: string) {
  return sql.query<{ required: boolean }>(
    `SELECT becomuna_auth.my_birth_date_required($1) AS required`,
    [classId],
  );
}

export function setBirthDate(
  sql: Sql,
  input: { sessionId: string; digest: string; birthDate: string },
) {
  return sql.query<{ birth_date: string }>(
    `SELECT becomuna_auth.set_my_birth_date($1, $2, $3::date)::text AS birth_date`,
    [input.sessionId, input.digest, input.birthDate],
  );
}

export function declareChild(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    declarationId: string;
    personId: string;
    authorityId: string;
  } & ChildInput,
) {
  return sql.query<{
    declaration_id: string;
    person_id: string;
    authority_id: string;
  }>(
    `SELECT declaration_id, person_id, authority_id
     FROM becomuna_auth.declare_child($1, $2, $3, $4, $5, $6, $7, $8::date, $9)`,
    [
      input.sessionId,
      input.digest,
      input.declarationId,
      input.personId,
      input.authorityId,
      input.givenName,
      input.familyName,
      input.birthDate,
      input.relationship,
    ],
  );
}

/** Guardians who added a child themselves and wait for a school to confirm. */
export function guardianDeclarations(
  sql: Sql,
  organizationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    declaration_id: string;
    declared_at: Date;
    relationship: ChildRelationship;
    guardian_id: string;
    guardian_given_name: string;
    guardian_family_name: string;
    guardian_email: string | null;
    learner_id: string;
    learner_given_name: string;
    learner_family_name: string;
    birth_date: string;
    can_grant_all: boolean;
    authority_id: string;
  }>(
    `SELECT declaration_id, declared_at, relationship, guardian_id,
            guardian_given_name, guardian_family_name, guardian_email,
            learner_id, learner_given_name, learner_family_name,
            birth_date::text AS birth_date, can_grant_all, authority_id
     FROM becomuna_auth.guardian_declarations_to_confirm($1, $2, $3)`,
    [organizationId, limit, after],
  );
}

export function confirmGuardianDeclaration(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    declarationId: string;
    authorityId: string;
    scope: Record<string, unknown>;
  },
) {
  return sql.query<{
    declaration_id: string;
    authority_id: string;
    scope: Record<string, unknown>;
    confirmed_at: Date;
  }>(
    `SELECT declaration_id, authority_id, scope, confirmed_at
     FROM becomuna_auth.confirm_guardian_declaration($1, $2, $3, $4, $5, $6::jsonb)`,
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.declarationId,
      input.authorityId,
      JSON.stringify(input.scope),
    ],
  );
}
