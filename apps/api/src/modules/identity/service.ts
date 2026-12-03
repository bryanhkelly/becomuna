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
        return { row, workspaces: workspaces.rows };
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
          opened.workspaces,
          organizationId,
        ),
      };
    },

    async current(credential: string, organizationId?: string) {
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const workspaces = await repository.listWorkspaces(sql);
          return sessionView(principal, workspaces.rows, organizationId);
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
              workspaces.rows,
              organizationId,
            ),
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

function sessionView(
  principal: Principal,
  rows: repository.WorkspaceRow[],
  organizationId?: string,
): Record<string, unknown> {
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
    rows,
    organizationId,
  );
}

function sessionBody(
  facts: SessionFacts,
  rows: repository.WorkspaceRow[],
  organizationId?: string,
): Record<string, unknown> {
  const organizations = uniqueOrganizations(rows);
  if (
    organizationId &&
    !organizations.some((item) => item.organizationId === organizationId)
  ) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  const selected =
    organizationId ??
    (organizations.length === 1 ? organizations[0]?.organizationId : undefined);
  const scoped = selected
    ? rows.filter((row) => row.organization_id === selected)
    : [];
  const operations = unique(
    scoped
      .filter((row) => row.operation_id)
      .map((row) => ({
        operationId: row.operation_id as string,
        name: row.operation_name,
      })),
    'operationId',
  );
  const sites = unique(
    scoped
      .filter((row) => row.site_id)
      .map((row) => ({ siteId: row.site_id as string, name: row.site_name })),
    'siteId',
  );
  const activeOperation = operations.length === 1 ? operations[0] : undefined;
  const activeSite = sites.length === 1 ? sites[0] : undefined;
  const state =
    organizations.length === 0
      ? 'none'
      : selected
        ? 'resolved'
        : 'selection_required';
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
    workspace: {
      state,
      organizationId: selected ?? null,
      organizationName:
        organizations.find((item) => item.organizationId === selected)?.name ??
        null,
      operationId: activeOperation?.operationId ?? null,
      operationName: activeOperation?.name ?? null,
      siteId: activeSite?.siteId ?? null,
      siteName: activeSite?.name ?? null,
      roles: [...new Set(scoped.map((row) => row.role_code))],
      capabilities: [...new Set(scoped.map((row) => row.permission_code))],
    },
    organizations,
  };
}

function uniqueOrganizations(
  rows: repository.WorkspaceRow[],
): Array<{ organizationId: string; name: string }> {
  return unique(
    rows.map((row) => ({
      organizationId: row.organization_id,
      name: row.organization_name,
    })),
    'organizationId',
  );
}

function unique<T extends Record<string, unknown>>(
  rows: T[],
  key: keyof T,
): T[] {
  const seen = new Set<unknown>();
  return rows.filter((row) => {
    if (seen.has(row[key])) {
      return false;
    }
    seen.add(row[key]);
    return true;
  });
}
