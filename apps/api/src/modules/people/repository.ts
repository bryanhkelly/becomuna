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
  kind: 'child' | 'person' | 'contact' | 'class' | 'program' | 'site';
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
