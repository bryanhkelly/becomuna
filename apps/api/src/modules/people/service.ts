import { withCommandAttributionBoundary } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError, requireSingleMutationRow } from '../../foundation/errors.js';
import {
  assertOrganization,
  instant,
  pageInput,
  pageOf,
} from '../../foundation/http.js';
import { newId } from '../../foundation/identity.js';
import * as repository from './repository.js';

function contactOf(row: repository.ContactRow) {
  return {
    contactId: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    organization: row.organization_name,
    notes: row.notes,
    updatedAt: instant(row.updated_at),
  };
}

/** Matches whose page is addressed by more than the record's id. */
const placedKinds: ReadonlySet<repository.RecordMatchRow['kind']> = new Set([
  'assignment',
  'class_assignment',
  'application',
  'my_application',
  'credential',
  'child_credential',
]);
/** Matches whose page opens within the selected program workspace. */
const selectedProgramKinds: ReadonlySet<repository.RecordMatchRow['kind']> =
  new Set(['class_assignment', 'application']);

/** The most rows the circles read returns; more are reported as truncated. */
const PEOPLE_LIMIT = 1000;

type Circle = {
  kind: repository.MyPersonRow['circle_kind'];
  id: string;
  label: string;
  people: {
    personId: string;
    givenName: string;
    familyName: string;
    preferredName: string | null;
    relationship: string;
    context: string | null;
    messageClassId: string | null;
    shared: repository.SharedContacts | null;
  }[];
};

/** People for everyone who is not reading a staff directory: the people a
 * class, a study group or guardianship connects them to, and the choice to
 * share contact details with a class. The database derives every circle
 * from the signed-in person's own records. */
export type ChildInput = repository.ChildInput;

export function createPeopleService(database: Database) {
  return {
    myPeople(credential: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const result = await repository.myPeople(sql, PEOPLE_LIMIT);
          const circles: Circle[] = [];
          const byKey = new Map<string, Circle>();
          for (const row of result.rows) {
            const key = `${row.circle_kind}:${row.circle_id}`;
            let circle = byKey.get(key);
            if (!circle) {
              circle = {
                kind: row.circle_kind,
                id: row.circle_id,
                label: row.circle_label,
                people: [],
              };
              byKey.set(key, circle);
              circles.push(circle);
            }
            circle.people.push({
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              preferredName: row.preferred_name,
              relationship: row.relationship,
              context: row.context,
              messageClassId: row.message_class_id,
              shared: row.shared,
            });
          }
          return {
            circles,
            truncated: result.rows.length >= PEOPLE_LIMIT,
          };
        },
      );
    },

    myContactSharing(credential: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const result = await repository.myContactSharing(sql);
          return {
            items: result.rows.map((row) => ({
              classId: row.class_id,
              classTitle: row.class_title,
              personId: row.subject_id,
              givenName: row.given_name,
              familyName: row.family_name,
              preferredName: row.preferred_name,
              isSelf: row.is_self,
              canDecide: row.can_decide,
              shared: row.shared,
              sharedBy: row.shared_by,
              decidedAt: instant(row.decided_at),
            })),
          };
        },
      );
    },

    setContactSharing(
      credential: string,
      classId: string,
      personId: string,
      shared: boolean,
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.setContactSharing(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            classId,
            personId,
            shared,
          });
          return { classId, personId, shared: result.rows[0]?.shared ?? false };
        },
      );
    },

    myPeopleDestinations(credential: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const result = await repository.myPeopleDestinations(sql);
          return (
            result.rows[0]?.destinations ?? {
              organizations: [],
              platformAccounts: false,
            }
          );
        },
      );
    },

    /** Finds accounts by name or email. It writes an audit event, so it runs
     * in a read-write transaction. */
    findPlatformAccounts(credential: string, query: string, limit?: number) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.platformFindAccounts(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            query,
            limit: limit ?? 25,
          });
          return {
            items: result.rows.map((row) => ({
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              preferredName: row.preferred_name,
              email: row.email,
              accountStatus: row.account_status,
              organizations: row.organizations,
            })),
          };
        },
      );
    },

    searchMyRecords(
      credential: string,
      query: string,
      organizationId: string | undefined,
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const scope = {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
          };
          const { rows } = await repository.searchMyRecords(sql, {
            ...scope,
            query,
          });
          // A database without these kinds finds none, and is not asked.
          const ids = rows
            .filter((row) => placedKinds.has(row.kind))
            .map((row) => row.id);
          const places = ids.length
            ? (await repository.searchMatchPlaces(sql, { ...scope, ids })).rows
            : [];
          const operationId = principal.workspace.operationId;
          return {
            items: rows.flatMap((row) => {
              const place = places.find(
                (item) => item.kind === row.kind && item.id === row.id,
              );
              // Without its place there is no page to open. A page also refuses
              // a class or application of a program other than the selected one.
              if (
                placedKinds.has(row.kind) &&
                (!place ||
                  (selectedProgramKinds.has(row.kind) &&
                    operationId &&
                    place.operation_id !== operationId))
              )
                return [];
              return [
                {
                  kind: row.kind,
                  id: row.id,
                  organizationId: row.organization_id,
                  title: row.title,
                  detail: row.detail,
                  classId: place?.class_id ?? null,
                  deploymentId: place?.deployment_id ?? null,
                  personId: place?.person_id ?? null,
                },
              ];
            }),
          };
        },
      );
    },

    myContacts(credential: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const result = await repository.myContacts(sql);
          return { items: result.rows.map(contactOf) };
        },
      );
    },

    saveMyContact(
      credential: string,
      contactId: string,
      input: repository.ContactInput,
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.saveMyContact(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            contactId,
            ...input,
          });
          const row = result.rows[0];
          if (!row)
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          return contactOf(row);
        },
      );
    },

    deleteMyContact(credential: string, contactId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.deleteMyContact(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            contactId,
          });
          return { contactId, deleted: result.rows[0]?.deleted ?? false };
        },
      );
    },

    birthDateRequired(credential: string, classId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => ({
          required:
            (await repository.birthDateRequired(sql, classId)).rows[0]
              ?.required ?? false,
        }),
      );
    },

    setMyBirthDate(credential: string, birthDate: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => ({
          birthDate: requireSingleMutationRow(
            (
              await repository.setBirthDate(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                birthDate,
              })
            ).rows,
          ).birth_date,
        }),
      );
    },

    addMyChild(
      credential: string,
      declarationId: string,
      input: repository.ChildInput,
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const row = requireSingleMutationRow(
            (
              await repository.declareChild(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                declarationId,
                personId: newId(),
                authorityId: newId(),
                ...input,
              })
            ).rows,
          );
          return {
            declarationId: row.declaration_id,
            personId: row.person_id,
            authorityId: row.authority_id,
          };
        },
      );
    },

    guardianDeclarations(
      credential: string,
      organizationId: string,
      header: string | undefined,
      query: { limit?: number; cursor?: string },
    ) {
      assertOrganization(header, organizationId);
      const { limit, fetchLimit, after } = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const result = await repository.guardianDeclarations(
            sql,
            organizationId,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.declaration_id);
          return {
            items: page.items.map((row) => ({
              declarationId: row.declaration_id,
              declaredAt: instant(row.declared_at),
              relationship: row.relationship,
              guardianId: row.guardian_id,
              guardianGivenName: row.guardian_given_name,
              guardianFamilyName: row.guardian_family_name,
              guardianEmail: row.guardian_email,
              learnerId: row.learner_id,
              learnerGivenName: row.learner_given_name,
              learnerFamilyName: row.learner_family_name,
              birthDate: row.birth_date,
              canGrantAll: row.can_grant_all,
              authorityId: row.authority_id,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    confirmGuardian(
      credential: string,
      organizationId: string,
      header: string | undefined,
      declarationId: string,
      input: { authorityId: string; scope: Record<string, unknown> },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const row = requireSingleMutationRow(
            (
              await repository.confirmGuardianDeclaration(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                organizationId,
                declarationId,
                ...input,
              })
            ).rows,
          );
          return {
            declarationId: row.declaration_id,
            authorityId: row.authority_id,
            scope: row.scope,
            confirmedAt: instant(row.confirmed_at),
          };
        },
      );
    },
  };
}
