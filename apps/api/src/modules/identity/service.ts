import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import {
  createSessionCredential,
  newId,
  type IdentityVerifier,
} from '../../foundation/identity.js';
import { instant } from '../../foundation/http.js';
import { withPrincipal, type Principal } from '../../foundation/context.js';
import * as repository from './repository.js';

export interface IdentityService {
  open(idToken: string): Promise<Record<string, unknown>>;
  current(credential: string): Promise<Record<string, unknown>>;
  contexts(credential: string): Promise<Record<string, unknown>>;
  select(credential: string, grantId: string): Promise<Record<string, unknown>>;
  revoke(credential: string): Promise<void>;
}

function organizations(rows: repository.OrganizationRow[]): Array<{
  organizationId: string;
  name: string;
}> {
  return rows.map((row) => ({
    organizationId: row.organization_id,
    name: row.name,
  }));
}

export function createIdentityService(
  database: Database,
  verifier: IdentityVerifier | undefined,
): IdentityService {
  return {
    async open(idToken: string) {
      if (!verifier) {
        throw new ApiError(
          503,
          'unavailable',
          'Identity verification is unavailable.',
        );
      }
      const identity = await verifier.verify(idToken);
      const credential = createSessionCredential();
      const opened = await database.run({ readOnly: false }, async (sql) => {
        const result = await repository.openSession(sql, {
          issuer: identity.issuer,
          subject: identity.subject,
          digest: credential.digest,
          expiresAt: identity.expiresAt,
          sessionId: newId(),
          contextId: newId(),
        });
        const row = result.rows[0];
        if (!row) {
          throw new ApiError(
            403,
            'forbidden',
            'The identity is not authorized.',
          );
        }
        await sql.query(
          `SELECT set_config('becomuna.actor_person_id', $1, true)`,
          [row.person_id],
        );
        const orgs = await repository.listOrganizations(sql);
        return { row, orgs: orgs.rows };
      });
      return {
        credential: credential.credential,
        accountId: opened.row.account_id,
        personId: opened.row.person_id,
        givenName: opened.row.given_name,
        familyName: opened.row.family_name,
        sessionId: opened.row.session_id,
        expiresAt: instant(opened.row.expires_at),
        authenticationMethod: 'oidc',
        context: {
          grantId: opened.row.grant_id,
          representedPersonId: opened.row.person_id,
          givenName: opened.row.given_name,
          familyName: opened.row.family_name,
          grantKind: 'self',
          purpose: null,
        },
        organizations: organizations(opened.orgs),
      };
    },

    async current(credential: string) {
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const orgs = await repository.listOrganizations(sql);
          return sessionView(principal, orgs.rows);
        },
      );
    },

    async contexts(credential: string) {
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const rows = await repository.listContexts(
            sql,
            principal.sessionId,
            principal.digest,
          );
          return {
            items: rows.rows.map((row) => ({
              grantId: row.grant_id,
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              grantKind: row.grant_kind,
              purpose: row.purpose,
              validTo: instant(row.valid_to),
              selected: row.selected,
            })),
            nextCursor: null,
          };
        },
      );
    },

    async select(credential: string, grantId: string) {
      const next = createSessionCredential();
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const selected = await repository.selectContext(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            grantId,
            nextDigest: next.digest,
            contextId: newId(),
          });
          const row = selected.rows[0] as
            | {
                session_id: string;
                person_id: string;
                grant_id: string;
                grant_kind: string;
                purpose: string | null;
                given_name: string;
                family_name: string;
              }
            | undefined;
          if (!row) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          return {
            credential: next.credential,
            sessionId: row.session_id,
            accountId: principal.accountId,
            personId: principal.actorPersonId,
            givenName: principal.givenName,
            familyName: principal.familyName,
            expiresAt: principal.expiresAt,
            authenticationMethod: principal.authenticationMethod,
            context: {
              grantId: row.grant_id,
              representedPersonId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              grantKind: row.grant_kind,
              purpose: row.purpose,
            },
          };
        },
      );
    },

    async revoke(credential: string) {
      await withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          await repository.revokeSession(
            sql,
            principal.sessionId,
            principal.digest,
          );
        },
      );
    },
  };
}

function sessionView(
  principal: Principal,
  orgs: repository.OrganizationRow[],
): Record<string, unknown> {
  return {
    accountId: principal.accountId,
    personId: principal.actorPersonId,
    givenName: principal.givenName,
    familyName: principal.familyName,
    sessionId: principal.sessionId,
    expiresAt: principal.expiresAt,
    authenticationMethod: principal.authenticationMethod,
    context: {
      grantId: principal.grantId,
      representedPersonId: principal.representedPersonId,
      givenName: principal.representedGivenName,
      familyName: principal.representedFamilyName,
      grantKind: principal.grantKind,
      purpose: principal.purpose,
    },
    organizations: organizations(orgs),
  };
}
