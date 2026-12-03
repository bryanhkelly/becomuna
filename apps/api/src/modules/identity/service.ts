import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import {
  createSessionCredential,
  newId,
  type IdentityVerifier,
} from '../../foundation/identity.js';
import {
  decodeCursor,
  instant,
  limitOf,
  pageOf,
} from '../../foundation/http.js';
import {
  projectWorkspace,
  requireCommandAttribution,
  withPrincipal,
  type OrganizationChoice,
  type Principal,
  type Workspace,
} from '../../foundation/context.js';
import * as repository from './repository.js';

export interface IdentityService {
  open(
    idToken: string,
    organizationId?: string,
  ): Promise<Record<string, unknown>>;
  current(
    credential: string,
    organizationId?: string,
  ): Promise<Record<string, unknown>>;
  contexts(credential: string): Promise<Record<string, unknown>>;
  select(
    credential: string,
    grantId: string,
    organizationId?: string,
  ): Promise<Record<string, unknown>>;
  revoke(credential: string): Promise<void>;
  dependents(
    credential: string,
    query: { limit?: number; cursor?: string },
  ): Promise<Record<string, unknown>>;
  revokeGuardian(
    credential: string,
    authorityId: string,
  ): Promise<Record<string, unknown>>;
}

export function createIdentityService(
  database: Database,
  verifier: IdentityVerifier | undefined,
): IdentityService {
  return {
    async open(idToken: string, organizationId?: string) {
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
        const workspaces = await repository.listWorkspaces(sql);
        return {
          row,
          projected: projectWorkspace(workspaces.rows, organizationId),
        };
      });
      return {
        credential: credential.credential,
        ...sessionBody(
          {
            accountId: opened.row.account_id,
            personId: opened.row.person_id,
            givenName: opened.row.given_name,
            familyName: opened.row.family_name,
            sessionId: opened.row.session_id,
            expiresAt: instant(opened.row.expires_at) ?? '',
            authenticationMethod: 'oidc',
            representedPersonId: opened.row.person_id,
            representedGivenName: opened.row.given_name,
            representedFamilyName: opened.row.family_name,
            grantId: opened.row.grant_id,
            grantKind: 'self',
            purpose: null,
          },
          opened.projected,
        ),
      };
    },

    async current(credential: string, organizationId?: string) {
      return withPrincipal(
        database,
        credential,
        true,
        (_sql, principal) => Promise.resolve(sessionView(principal)),
        organizationId,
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

    async select(credential: string, grantId: string, organizationId?: string) {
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
          const workspaces = await repository.listWorkspaces(sql);
          return {
            credential: next.credential,
            sessionId: row.session_id,
            ...sessionBody(
              {
                accountId: principal.accountId,
                personId: principal.actorPersonId,
                givenName: principal.givenName,
                familyName: principal.familyName,
                sessionId: row.session_id,
                expiresAt: principal.expiresAt,
                authenticationMethod: principal.authenticationMethod,
                representedPersonId: row.person_id,
                representedGivenName: row.given_name,
                representedFamilyName: row.family_name,
                grantId: row.grant_id,
                grantKind: row.grant_kind,
                purpose: row.purpose,
              },
              projectWorkspace(workspaces.rows, organizationId),
            ),
          };
        },
        organizationId,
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

    async dependents(
      credential: string,
      query: { limit?: number; cursor?: string },
    ) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const rows = await repository.listGuardianAuthorities(
            sql,
            limit + 1,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.authority_id);
          return {
            items: page.items.map((row) => ({
              authorityId: row.authority_id,
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              scope: row.scope,
              verifiedBy: row.verified_by,
              validFrom: instant(row.valid_from),
              validTo: instant(row.valid_to),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    async revokeGuardian(credential: string, authorityId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const revoked = await repository.revokeGuardianAuthority(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            authorityId,
          });
          const row = revoked.rows[0];
          if (!row) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          return {
            authorityId: row.authority_id,
            revokedAt: instant(row.revoked_at),
          };
        },
      );
    },
  };
}

interface SessionFacts {
  accountId: string;
  personId: string;
  givenName: string;
  familyName: string;
  sessionId: string;
  expiresAt: string;
  authenticationMethod: string;
  representedPersonId: string;
  representedGivenName: string;
  representedFamilyName: string;
  grantId: string;
  grantKind: string;
  purpose: string | null;
}

function sessionView(principal: Principal): Record<string, unknown> {
  return sessionBody(
    {
      accountId: principal.accountId,
      personId: principal.actorPersonId,
      givenName: principal.givenName,
      familyName: principal.familyName,
      sessionId: principal.sessionId,
      expiresAt: principal.expiresAt,
      authenticationMethod: principal.authenticationMethod,
      representedPersonId: principal.representedPersonId,
      representedGivenName: principal.representedGivenName,
      representedFamilyName: principal.representedFamilyName,
      grantId: principal.grantId,
      grantKind: principal.grantKind,
      purpose: principal.purpose,
    },
    {
      workspace: principal.workspace,
      organizations: principal.organizations,
    },
  );
}

function sessionBody(
  facts: SessionFacts,
  projected: { workspace: Workspace; organizations: OrganizationChoice[] },
): Record<string, unknown> {
  const workspace = {
    state: projected.workspace.state,
    organizationId: projected.workspace.organizationId,
    organizationName: projected.workspace.organizationName,
    operationId: projected.workspace.operationId,
    operationName: projected.workspace.operationName,
    siteId: projected.workspace.siteId,
    siteName: projected.workspace.siteName,
    roles: projected.workspace.roles,
    capabilities: projected.workspace.capabilities,
  };
  return {
    accountId: facts.accountId,
    personId: facts.personId,
    givenName: facts.givenName,
    familyName: facts.familyName,
    sessionId: facts.sessionId,
    expiresAt: facts.expiresAt,
    authenticationMethod: facts.authenticationMethod,
    actor: {
      personId: facts.personId,
      givenName: facts.givenName,
      familyName: facts.familyName,
    },
    representation: {
      grantId: facts.grantId,
      personId: facts.representedPersonId,
      givenName: facts.representedGivenName,
      familyName: facts.representedFamilyName,
      grantKind: facts.grantKind,
      purpose: facts.purpose,
    },
    context: {
      grantId: facts.grantId,
      representedPersonId: facts.representedPersonId,
      givenName: facts.representedGivenName,
      familyName: facts.representedFamilyName,
      grantKind: facts.grantKind,
      purpose: facts.purpose,
    },
    workspace,
    organizations: projected.organizations,
  };
}
