import {
  withAttributedPrincipal as withActor,
  type Principal,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { requireMutationRowReceipt } from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import type {
  EmergencyContact,
  EmergencyContactInput,
  HouseholdInput,
} from './school-office-service.js';

/** Who is acting: a guardian from their own page, or staff at the school. */
export type ContactSide = 'family' | 'school';

const command = (principal: Principal, kind: string, ...keys: string[]) =>
  deterministicId([kind, principal.actorPersonId, ...keys]);

/** Who to call about a student, and who lives with them. */
export function createSchoolOfficeRecordsService(database: Database) {
  return {
    myContacts(credential: string, learnerId: string) {
      return withActor(database, credential, true, async (sql, principal) => {
        const result = await sql.query<{
          items: {
            operationId: string;
            operationName: string;
            mayName: boolean;
            others: number;
            items: EmergencyContact[];
          }[];
        }>('SELECT becomuna_auth.my_emergency_contacts($1,$2,$3) AS items', [
          principal.sessionId,
          principal.digest,
          learnerId,
        ]);
        return { items: result.rows[0]?.items ?? [] };
      });
    },
    addContact(
      credential: string,
      side: ContactSide,
      body: EmergencyContactInput,
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        const id = (kind: string) =>
          command(principal, kind, body.learnerId, body.idempotencyKey);
        const contactId = id('emergency-contact');
        const result = await sql.query<{ id: string }>(
          `SELECT becomuna_auth.add_emergency_contact(
             $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) AS id`,
          [
            principal.sessionId,
            principal.digest,
            contactId,
            body.operationId,
            body.learnerId,
            side === 'family',
            body.givenName,
            body.familyName,
            body.relationship,
            body.phone,
            body.otherPhone ?? null,
            body.mayCollect ?? false,
            id('emergency-contact-pickup'),
            id('emergency-contact-person'),
          ],
        );
        requireMutationRowReceipt(result.rows, contactId, (row) => row.id);
        return { contactId };
      });
    },
    endContact(credential: string, side: ContactSide, contactId: string) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await sql.query<{ id: string }>(
          'SELECT becomuna_auth.end_emergency_contact($1,$2,$3,$4) AS id',
          [principal.sessionId, principal.digest, contactId, side === 'family'],
        );
        requireMutationRowReceipt(result.rows, contactId, (row) => row.id);
        return { contactId };
      });
    },
    orderContacts(
      credential: string,
      side: ContactSide,
      body: { operationId: string; learnerId: string; contactIds: string[] },
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await sql.query<{ ids: string[] }>(
          'SELECT becomuna_auth.order_emergency_contacts($1,$2,$3,$4,$5,$6) AS ids',
          [
            principal.sessionId,
            principal.digest,
            body.operationId,
            body.learnerId,
            side === 'family',
            body.contactIds,
          ],
        );
        return { contactIds: result.rows[0]!.ids };
      });
    },
    householdCandidates(
      credential: string,
      query: { operationId: string; learnerId: string; search?: string },
    ) {
      return withActor(database, credential, true, async (sql) => {
        const result = await sql.query<{
          person_id: string;
          given_name: string;
          family_name: string;
          is_student: boolean;
          is_member: boolean;
        }>('SELECT * FROM becomuna_auth.household_candidates($1,$2,$3)', [
          query.operationId,
          query.learnerId,
          query.search ?? null,
        ]);
        return {
          items: result.rows.map((row) => ({
            personId: row.person_id,
            givenName: row.given_name,
            familyName: row.family_name,
            isStudent: row.is_student,
            isMember: row.is_member,
          })),
        };
      });
    },
    saveHousehold(
      credential: string,
      householdId: string,
      body: HouseholdInput,
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await sql.query<{ id: string }>(
          'SELECT becomuna_auth.save_household($1,$2,$3,$4,$5,$6,$7,$8) AS id',
          [
            principal.sessionId,
            principal.digest,
            householdId,
            body.operationId,
            body.name,
            body.address ?? null,
            body.phone ?? null,
            body.memberIds,
          ],
        );
        requireMutationRowReceipt(result.rows, householdId, (row) => row.id);
        return { householdId };
      });
    },
  };
}
