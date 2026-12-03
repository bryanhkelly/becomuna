import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';

export interface ProspectRow extends QueryResultRow {
  id: string;
  owner_id: string;
  person_id: string | null;
  contact_kind: string;
  contact_value: string;
  status: string;
  created_at: Date;
}

export function createConsentedProspect(
  sql: Sql,
  input: {
    organizationId: string;
    prospectId: string;
    personId: string;
    contactKind: 'email';
    contactValue: string;
  },
) {
  return sql.query<{ prospect_id: string; prospect_status: string }>(
    `SELECT prospect_id, prospect_status
       FROM becomuna_auth.create_consented_prospect($1,$2,$3,$4,$5)`,
    [
      input.organizationId,
      input.prospectId,
      input.personId,
      input.contactKind,
      input.contactValue,
    ],
  );
}

export function listProspects(
  sql: Sql,
  organizationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<ProspectRow>(
    `SELECT id, owner_id, person_id, contact_kind, contact_value,
            status, created_at
       FROM becomuna_auth.my_organization_prospects($1,$2,$3)`,
    [organizationId, limit, after],
  );
}

export function createRecruitmentList(
  sql: Sql,
  organizationId: string,
  listId: string,
  name: string,
) {
  return sql.query<{ list_id: string; list_name: string }>(
    `SELECT list_id, list_name
       FROM becomuna_auth.create_recruitment_list($1,$2,$3)`,
    [organizationId, listId, name],
  );
}

export function addRecruitmentListMember(
  sql: Sql,
  input: {
    organizationId: string;
    listId: string;
    prospectId: string;
    membershipId: string;
  },
) {
  return sql.query<{ membership_id: string; membership_state: string }>(
    `SELECT membership_id, membership_state
       FROM becomuna_auth.add_recruitment_list_member($1,$2,$3,$4)`,
    [
      input.organizationId,
      input.listId,
      input.prospectId,
      input.membershipId,
    ],
  );
}
