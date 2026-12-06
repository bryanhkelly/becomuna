import type { Database, Sql } from '../../foundation/database.js';
import { ApiError, requireMutationResult } from '../../foundation/errors.js';
import {
  createSessionCredential,
  deterministicId,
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
  digestInvitationCode,
  digestRateLimitScope,
  hashAccessCode,
  normalizeAccessEmail,
  verifyAccessCode,
} from '../../foundation/native-access.js';
import {
  projectWorkspace,
  requireCommandAttribution,
  withPrincipal,
  type OrganizationChoice,
  type Principal,
  type Workspace,
} from '../../foundation/context.js';
import * as repository from './repository.js';

export type AuthenticationCredentials =
  { idToken: string } | { email: string; accessCode: string };

export interface IdentityService {
  professionalProfile(credential: string): Promise<{
    profile: {
      id: string;
      revision: number;
      displayName: string;
      title: string;
      biography: string;
      expertise: string[];
    } | null;
  }>;
  saveProfessionalProfile(
    credential: string,
    input: repository.ProfessionalProfileInput,
  ): Promise<{ id: string; revision: number }>;
  grantProfessionalProfilePublication(
    credential: string,
    input: repository.ProfilePublicationInput,
  ): Promise<{ id: string }>;
  revokeProfessionalProfilePublication(
    credential: string,
    consentId: string,
    idempotencyKey: string,
  ): Promise<{ id: string }>;
  authenticate(
    credentials: AuthenticationCredentials,
    clientAddress: string,
    organizationId?: string,
  ): Promise<Record<string, unknown>>;
  acceptInvitation(
    input: {
      email: string;
      invitationCode: string;
      accessCode: string;
    },
    clientAddress: string,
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

const NATIVE_ISSUER = 'urn:becomuna:native';
const NATIVE_ATTEMPT_LIMIT = 5;
const NATIVE_ATTEMPT_WINDOW_SECONDS = 15 * 60;
const NATIVE_SESSION_MILLISECONDS = 8 * 60 * 60 * 1000;

function invalidNativeCredentials(): ApiError {
  return new ApiError(
    401,
    'unauthenticated',
    'The email or private access code was not accepted.',
  );
}

export function createIdentityService(
  database: Database,
  verifier: IdentityVerifier | undefined,
): IdentityService {
  async function openSessionOnSql(
    sql: Sql,
    input: {
      issuer: string;
      subject: string;
      expiresAt: Date;
      authenticationMethod: 'oidc' | 'password';
      organizationId?: string;
    },
  ) {
    const credential = createSessionCredential();
    const open =
      input.authenticationMethod === 'password'
        ? repository.openNativeSession(sql, {
            issuer: input.issuer,
            subject: input.subject,
            digest: credential.digest,
            expiresAt: input.expiresAt,
            sessionId: newId(),
            contextId: newId(),
          })
        : repository.openSession(sql, {
            issuer: input.issuer,
            subject: input.subject,
            digest: credential.digest,
            expiresAt: input.expiresAt,
            sessionId: newId(),
            contextId: newId(),
          });
    const row = (await open).rows[0];
    if (!row) {
      throw new ApiError(403, 'forbidden', 'The identity is not authorized.');
    }
    await sql.query(`SELECT set_config('becomuna.actor_person_id', $1, true)`, [
      row.person_id,
    ]);
    const workspaces = await repository.listWorkspaces(sql);
    const projected = projectWorkspace(workspaces.rows, input.organizationId);
    return {
      credential: credential.credential,
      ...sessionBody(
        {
          accountId: row.account_id,
          personId: row.person_id,
          givenName: row.given_name,
          familyName: row.family_name,
          sessionId: row.session_id,
          expiresAt: instant(row.expires_at) ?? '',
          authenticationMethod: input.authenticationMethod,
          representedPersonId: row.person_id,
          representedGivenName: row.given_name,
          representedFamilyName: row.family_name,
          grantId: row.grant_id,
          grantKind: 'self',
          purpose: null,
        },
        projected,
      ),
    };
  }

  async function claimAttempts(
    kind: 'login' | 'registration',
    email: string,
    clientAddress: string,
  ) {
    const attempts = [newId(), newId()];
    const scopes = [
      digestRateLimitScope(`${kind}:email:${email}`),
      digestRateLimitScope(`${kind}:address:${clientAddress}`),
    ];
    const allowed = await database.run({ readOnly: false }, async (sql) => {
      for (let index = 0; index < attempts.length; index += 1) {
        const claimed = await repository.claimNativeLoginAttempt(sql, {
          id: attempts[index] ?? '',
          scope: scopes[index] ?? '',
          limit: NATIVE_ATTEMPT_LIMIT,
          windowSeconds: NATIVE_ATTEMPT_WINDOW_SECONDS,
        });
        if (!claimed.rows[0]?.allowed) return false;
      }
      return true;
    });
    if (!allowed) {
      throw new ApiError(
        429,
        'rate_limited',
        'Too many access attempts. Try again later.',
      );
    }
    return attempts;
  }

  async function releaseAttempts(attempts: readonly string[]) {
    await database.run({ readOnly: false }, async (sql) => {
      for (const attempt of attempts) {
        await repository.releaseNativeLoginAttempt(sql, attempt);
      }
    });
  }

  return {
    async authenticate(credentials, clientAddress, organizationId) {
      if ('idToken' in credentials) {
        if (!verifier) {
          throw new ApiError(
            503,
            'unavailable',
            'Identity verification is unavailable.',
          );
        }
        const identity = await verifier.verify(credentials.idToken);
        return database.run({ readOnly: false }, (sql) =>
          openSessionOnSql(sql, {
            issuer: identity.issuer,
            subject: identity.subject,
            expiresAt: identity.expiresAt,
            authenticationMethod: 'oidc',
            ...(organizationId ? { organizationId } : {}),
          }),
        );
      }
      const input = credentials;
      let email: string;
      try {
        email = normalizeAccessEmail(input.email);
      } catch {
        throw invalidNativeCredentials();
      }
      const attempts = await claimAttempts('login', email, clientAddress);
      const found = await database.run({ readOnly: false }, async (sql) => {
        const result = await repository.findNativeAccessCredential(sql, email);
        return result.rows[0];
      });
      const accepted = await verifyAccessCode(
        input.accessCode,
        found?.credential_hash,
      );
      if (
        !accepted ||
        !found ||
        found.account_status !== 'active' ||
        found.disabled_at ||
        (found.expires_at && found.expires_at.getTime() <= Date.now())
      ) {
        throw invalidNativeCredentials();
      }
      try {
        const session = await database.run({ readOnly: false }, (sql) =>
          openSessionOnSql(sql, {
            issuer: NATIVE_ISSUER,
            subject: email,
            expiresAt: new Date(Date.now() + NATIVE_SESSION_MILLISECONDS),
            authenticationMethod: 'password',
            ...(organizationId ? { organizationId } : {}),
          }),
        );
        await releaseAttempts(attempts);
        return session;
      } catch (error) {
        if (error instanceof ApiError && error.statusCode >= 500) throw error;
        throw invalidNativeCredentials();
      }
    },

    async acceptInvitation(input, clientAddress) {
      let email: string;
      try {
        email = normalizeAccessEmail(input.email);
      } catch {
        throw invalidNativeCredentials();
      }
      const attempts = await claimAttempts(
        'registration',
        email,
        clientAddress,
      );
      const credentialHash = await hashAccessCode(input.accessCode);
      try {
        const session = await database.run({ readOnly: false }, async (sql) => {
          const accepted = await repository.acceptNativeAccessInvitation(sql, {
            email,
            tokenDigest: digestInvitationCode(input.invitationCode),
            credentialId: newId(),
            identityId: newId(),
            credentialHash,
          });
          if (!accepted.rows[0]) throw invalidNativeCredentials();
          return openSessionOnSql(sql, {
            issuer: NATIVE_ISSUER,
            subject: email,
            expiresAt: new Date(Date.now() + NATIVE_SESSION_MILLISECONDS),
            authenticationMethod: 'password',
          });
        });
        await releaseAttempts(attempts);
        return session;
      } catch (error) {
        if (error instanceof ApiError && error.statusCode >= 500) throw error;
        throw invalidNativeCredentials();
      }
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

    professionalProfile(credential) {
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const row = (await repository.readProfessionalProfile(sql, principal))
            .rows[0];
          return {
            profile: row
              ? {
                  id: row.id,
                  revision: row.revision,
                  displayName: row.display_name,
                  title: row.professional_title,
                  biography: row.biography,
                  expertise: row.expertise,
                }
              : null,
          };
        },
      );
    },

    saveProfessionalProfile(credential, input) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const id = deterministicId([
            'professional-profile-version',
            principal.actorPersonId,
            input.idempotencyKey,
          ]);
          return requireMutationResult(
            (
              await repository.saveProfessionalProfile(
                sql,
                principal,
                id,
                input,
              )
            ).rows,
          );
        },
      );
    },

    grantProfessionalProfilePublication(credential, input) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          if (input.accepted !== true) {
            throw new ApiError(
              422,
              'invalid_precondition',
              'Explicit publication consent is required.',
            );
          }
          const id = deterministicId([
            'professional-profile-publication',
            principal.actorPersonId,
            input.idempotencyKey,
          ]);
          return requireMutationResult(
            (
              await repository.grantProfessionalProfilePublication(
                sql,
                principal,
                id,
                input,
              )
            ).rows,
          );
        },
      );
    },

    revokeProfessionalProfilePublication(
      credential,
      consentId,
      idempotencyKey,
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const id = deterministicId([
            'professional-profile-withdrawal',
            principal.actorPersonId,
            idempotencyKey,
          ]);
          return requireMutationResult(
            (
              await repository.revokeProfessionalProfilePublication(
                sql,
                principal,
                consentId,
                id,
              )
            ).rows,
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
    siteScoped: projected.workspace.siteScoped,
    roles: projected.workspace.roles,
    capabilities: projected.workspace.capabilities,
    operationIds: projected.workspace.operationIds,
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
