import {
  requireDelivery,
  challengeMac,
  createCode,
  deliverCode,
  deliverGuardianRequest,
  type EmailPurpose,
  type EmailProof,
  maskEmail,
} from './email-challenge.js';
import type { ChallengeDelivery } from '../../foundation/email-delivery.js';
import type { Database, Sql } from '../../foundation/database.js';
import {
  ApiError,
  requireMutationResult,
  requireSingleMutationRow,
  requireVisibleResult,
  workerRecorded,
} from '../../foundation/errors.js';
import {
  createSessionCredential,
  deterministicId,
  newId,
  type IdentityVerifier,
} from '../../foundation/identity.js';
import { instant, pageOf, pageInput } from '../../foundation/http.js';
import {
  digestInvitationCode,
  ACCESS_ATTEMPT_WINDOW_SECONDS,
  accessAttemptLimits,
  hashAccessCode,
  normalizeAccessEmail,
  normalizeSignInName,
  usesEarlierAccessSetting,
  verifyAccessCode,
} from '../../foundation/native-access.js';
import {
  projectWorkspace,
  withSessionPrincipal,
  type OrganizationChoice,
  type Principal,
  type Workspace,
  withCommandAttributionBoundary,
} from '../../foundation/context.js';
import * as repository from './repository.js';
import { createHash, randomBytes } from 'node:crypto';

/** SHA-256 of the browser's random device marker, or null when the request
 * carried none or a malformed one. The marker itself is never stored. */
export function deviceMarkerDigest(marker: unknown): string | null {
  if (typeof marker !== 'string' || !/^[A-Za-z0-9_-]{22,128}$/.test(marker)) {
    return null;
  }
  return createHash('sha256').update(marker).digest('hex');
}

/** How long a sign-in or explicit confirmation counts as recent. */
export const SESSION_CONFIRMATION_MILLISECONDS = 10 * 60 * 1000;

export type AuthenticationCredentials =
  { idToken: string } | { email: string; accessCode: string };

export type SiteSignupRequest = {
  email: string;
  givenName: string;
  familyName: string;
  siteName: string;
  organizationName?: string;
  timezone: string;
  siteKind: 'physical' | 'virtual';
};

export type AccountSignupRequest = {
  email: string;
  givenName: string;
  familyName: string;
  /** Why they came: to take part themself, or for their children. */
  purpose: 'personal' | 'family';
  birthDate: string;
  /** Someone 13 to 17 names the parent who approves what they join. */
  guardianEmail?: string;
};

export type ChildAccountRequest = {
  givenName: string;
  birthDate: string;
  guardianEmail: string;
};

export interface IdentityService {
  requestEmailCode(
    email: string,
    purpose: EmailPurpose,
    address: string,
  ): Promise<{ challengeId: string }>;
  signInByEmail(
    proof: EmailProof,
    address: string,
    deviceMarker?: string,
  ): Promise<Record<string, unknown>>;
  resetPassword(
    input: EmailProof & { accessCode: string },
    address: string,
  ): Promise<{ reset: boolean }>;
  requestSiteSignup(
    input: SiteSignupRequest,
    address: string,
  ): Promise<{ challengeId: string }>;
  completeSiteSignup(
    input: EmailProof & { accessCode: string },
    address: string,
    deviceMarker?: string,
  ): Promise<Record<string, unknown>>;
  requestAccountSignup(
    input: AccountSignupRequest,
    address: string,
  ): Promise<{ challengeId: string }>;
  requestChildAccount(
    input: ChildAccountRequest,
    address: string,
  ): Promise<{ asked: true }>;
  parentRequest(credential: string): Promise<{
    request: { guardianEmail: string; declined: boolean } | null;
  }>;
  changeParentEmail(
    credential: string,
    input: { guardianEmail: string },
    address: string,
  ): Promise<{ guardianEmail: string }>;
  completeAccountSignup(
    input: EmailProof & { accessCode: string },
    address: string,
    deviceMarker?: string,
  ): Promise<Record<string, unknown>>;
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
    deviceMarker?: string,
  ): Promise<Record<string, unknown>>;
  completeTwoStepSignIn(
    proof: EmailProof,
    address: string,
    organizationId?: string,
    deviceMarker?: string,
  ): Promise<Record<string, unknown>>;
  acceptInvitation(
    input: {
      email: string;
      invitationCode: string;
      accessCode: string;
    },
    clientAddress: string,
    deviceMarker?: string,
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
  confirmation(credential: string): Promise<{
    confirmed: boolean;
    confirmedUntil: string;
    canConfirmWithPassword: boolean;
  }>;
  confirmWithAccessCode(
    credential: string,
    accessCode: string,
    address: string,
  ): Promise<{ confirmedUntil: string }>;
  requestConfirmationCode(
    credential: string,
    address: string,
  ): Promise<{ challengeId: string }>;
  confirmWithEmailCode(
    credential: string,
    proof: { challengeId: string; code: string },
    address: string,
  ): Promise<{ confirmedUntil: string }>;
}

const NATIVE_ISSUER = 'urn:becomuna:native';
const NATIVE_SESSION_MILLISECONDS = 8 * 60 * 60 * 1000;

/** Not 401: a rejected confirmation must not end the signed-in session. */
function confirmationRejected(): ApiError {
  return new ApiError(
    400,
    'invalid_request',
    'That code was not accepted. Check it and try again.',
  );
}

function confirmedUntil(confirmedAt: Date | undefined) {
  if (!confirmedAt) {
    throw new ApiError(
      500,
      'internal_error',
      'The confirmation could not be recorded.',
    );
  }
  return {
    confirmedUntil: new Date(
      confirmedAt.getTime() + SESSION_CONFIRMATION_MILLISECONDS,
    ).toISOString(),
  };
}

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
  delivery?: ChallengeDelivery,
): IdentityService {
  async function openSessionOnSql(
    sql: Sql,
    input: {
      issuer: string;
      subject: string;
      expiresAt: Date;
      authenticationMethod: 'oidc' | 'password' | 'email_otp';
      verifiedHash?: string;
      organizationId?: string;
      deviceMarker?: string | undefined;
    },
  ) {
    const credential = createSessionCredential();
    const open =
      input.authenticationMethod !== 'oidc'
        ? repository.openNativeSession(sql, {
            verifiedHash: input.verifiedHash ?? null,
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
    const row = requireSingleMutationRow(
      (await open).rows,
      new ApiError(403, 'forbidden', 'The identity is not authorized.'),
    );
    await sql.query(`SELECT set_config('becomuna.actor_person_id', $1, true)`, [
      row.person_id,
    ]);
    await repository.recordSignInDevice(
      sql,
      row.session_id,
      deviceMarkerDigest(input.deviceMarker),
    );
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
          participation: await repository.actorParticipation(sql),
        },
        {
          ...projected,
          timeZone: await repository.workspaceTimeZone(
            sql,
            projected.workspace,
          ),
        },
      ),
    };
  }

  async function claimAttempts(
    kind:
      | 'login'
      | 'registration'
      | 'send-code'
      | 'check-code'
      | 'site-signup'
      | 'account-signup'
      | 'parent-email',
    email: string,
    clientAddress: string,
  ) {
    const claims = accessAttemptLimits(kind, email, clientAddress).map(
      (claim) => ({ id: newId(), ...claim }),
    );
    const allowed = await database.run({ readOnly: false }, async (sql) => {
      for (const claim of claims) {
        const claimed = await repository.claimNativeLoginAttempt(sql, {
          ...claim,
          windowSeconds: ACCESS_ATTEMPT_WINDOW_SECONDS,
        });
        if (!workerRecorded(claimed.rows[0]?.allowed)) return false;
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
    return claims.map(({ id }) => id);
  }

  /** Moves a password kept under the earlier setting to the current one, now
   * that the person has just proved it, and returns the hash the session must
   * match. A failure here never stops a sign-in: the next one tries again. */
  async function upgradedHash(
    email: string,
    accessCode: string,
    verifiedHash: string,
  ): Promise<string> {
    if (!usesEarlierAccessSetting(verifiedHash)) return verifiedHash;
    try {
      const newHash = await hashAccessCode(accessCode);
      const result = await database.run({ readOnly: false }, (sql) =>
        repository.upgradeNativeAccessHash(sql, {
          email,
          verifiedHash,
          newHash,
        }),
      );
      if (result.rows[0]?.upgraded) return newHash;
      // Another sign-in upgraded it first, or the password has changed.
      const current = await database.run({ readOnly: false }, async (sql) => {
        const found = await repository.findNativeAccessCredential(sql, email);
        return found.rows[0]?.credential_hash;
      });
      return current && (await verifyAccessCode(accessCode, current))
        ? current
        : verifiedHash;
    } catch {
      return verifiedHash;
    }
  }

  async function releaseAttempts(attempts: readonly string[]) {
    await database.run({ readOnly: false }, async (sql) => {
      for (const attempt of attempts) {
        await repository.releaseNativeLoginAttempt(sql, attempt);
      }
    });
  }

  function normalizedEmail(value: string) {
    try {
      return normalizeAccessEmail(value);
    } catch {
      throw new ApiError(
        400,
        'invalid_request',
        'Enter a valid email address.',
      );
    }
  }

  async function newAccessCodeHash(accessCode: string) {
    try {
      return await hashAccessCode(accessCode);
    } catch {
      throw new ApiError(
        400,
        'invalid_request',
        'Use 12–256 characters without leading or trailing spaces.',
      );
    }
  }

  async function verifyEmailCode<T>(
    input: EmailProof,
    address: string,
    newCode: string | undefined,
    onVerified: (sql: Sql, email: string) => Promise<T>,
  ) {
    const { key } = requireDelivery(delivery);
    const email = normalizedEmail(input.email);
    const attempts = await claimAttempts('check-code', email, address);
    const mac = challengeMac(key, newCode === undefined ? 'sign-in' : 'reset', {
      ...input,
      email,
    });
    let hash: string | null = null;
    if (newCode !== undefined) hash = await newAccessCodeHash(newCode);
    const outcome = await database.run({ readOnly: false }, async (sql) => {
      if (
        !(await repository.consumeEmailChallenge(
          sql,
          email,
          input.challengeId,
          mac,
          hash,
        ))
      )
        return null;
      return onVerified(sql, email);
    });
    // Commit failed-attempt accounting before reporting a rejected proof.
    if (outcome === null)
      throw new ApiError(
        401,
        'unauthenticated',
        'This code is invalid or expired. Request a new code.',
      );
    await releaseAttempts(attempts);
    return outcome;
  }

  async function confirmationTarget(credential: string) {
    const target = await withSessionPrincipal(
      database,
      credential,
      true,
      async (sql, principal) =>
        (await repository.currentSessionConfirmationTarget(sql, principal))
          .rows[0],
    );
    if (!target) {
      throw new ApiError(
        409,
        'conflict',
        'This account signs in without an access code. Sign in again to confirm it is you.',
      );
    }
    return target;
  }

  return {
    async requestEmailCode(value, purpose, address) {
      const sender = requireDelivery(delivery);
      const email = normalizedEmail(value);
      await claimAttempts('send-code', email, address);
      const proof = { email, challengeId: newId(), code: createCode() };
      const mac = challengeMac(sender.key, purpose, proof);
      const issued = await database.run({ readOnly: false }, (sql) =>
        repository.issueEmailChallenge(sql, email, proof.challengeId, mac),
      );
      if (issued) void deliverCode(sender, purpose, proof);
      return { challengeId: proof.challengeId };
    },
    async signInByEmail(proof, address, deviceMarker) {
      return verifyEmailCode(proof, address, undefined, (sql, email) =>
        openSessionOnSql(sql, {
          issuer: NATIVE_ISSUER,
          subject: email,
          expiresAt: new Date(Date.now() + NATIVE_SESSION_MILLISECONDS),
          authenticationMethod: 'email_otp',
          deviceMarker,
        }),
      );
    },
    async resetPassword(input, address) {
      return verifyEmailCode(input, address, input.accessCode, () =>
        Promise.resolve({ reset: true }),
      );
    },
    async requestSiteSignup(input, address) {
      const sender = requireDelivery(delivery);
      const email = normalizedEmail(input.email);
      await claimAttempts('site-signup', email, address);
      const proof = { email, challengeId: newId(), code: createCode() };
      const mac = challengeMac(sender.key, 'site-signup', proof);
      const issued = await database.run({ readOnly: false }, (sql) =>
        repository.requestSiteSignup(sql, {
          id: proof.challengeId,
          email,
          givenName: input.givenName,
          familyName: input.familyName,
          siteName: input.siteName,
          organizationName: input.organizationName ?? null,
          timezone: input.timezone,
          siteKind: input.siteKind,
          tokenDigest: mac,
        }),
      );
      // The answer is the same whether or not the email can sign up, so it
      // never reveals that an account exists.
      if (issued) void deliverCode(sender, 'site-signup', proof);
      return { challengeId: proof.challengeId };
    },
    async completeSiteSignup(input, address, deviceMarker) {
      const { key } = requireDelivery(delivery);
      const email = normalizedEmail(input.email);
      const attempts = await claimAttempts('check-code', email, address);
      const credentialHash = await newAccessCodeHash(input.accessCode);
      const mac = challengeMac(key, 'site-signup', { ...input, email });
      const outcome = await database.run({ readOnly: false }, async (sql) => {
        const created = (
          await repository.completeSiteSignup(sql, {
            id: input.challengeId,
            email,
            tokenDigest: mac,
            personId: newId(),
            accountId: newId(),
            grantId: newId(),
            contactId: newId(),
            credentialId: newId(),
            identityId: newId(),
            credentialHash,
            organizationId: newId(),
            operationId: newId(),
            siteId: newId(),
          })
        ).rows[0];
        if (!created) return null;
        const session = await openSessionOnSql(sql, {
          issuer: created.issuer,
          subject: created.subject,
          expiresAt: new Date(Date.now() + NATIVE_SESSION_MILLISECONDS),
          authenticationMethod: 'password',
          verifiedHash: credentialHash,
          organizationId: created.organization_id,
          deviceMarker,
        });
        return {
          ...session,
          site: {
            organizationId: created.organization_id,
            operationId: created.operation_id,
            siteId: created.site_id,
          },
        };
      });
      // A rejected code is counted before it is reported.
      if (outcome === null)
        throw new ApiError(
          401,
          'unauthenticated',
          'This code is invalid or expired. Request a new code.',
        );
      await releaseAttempts(attempts);
      return outcome;
    },
    async requestAccountSignup(input, address) {
      const sender = requireDelivery(delivery);
      const email = normalizedEmail(input.email);
      const guardianEmail = input.guardianEmail
        ? normalizedEmail(input.guardianEmail)
        : null;
      await claimAttempts('account-signup', email, address);
      const proof = { email, challengeId: newId(), code: createCode() };
      const issued = await database.run({ readOnly: false }, (sql) =>
        repository.requestAccountSignup(sql, {
          id: proof.challengeId,
          email,
          givenName: input.givenName,
          familyName: input.familyName,
          purpose: input.purpose,
          tokenDigest: challengeMac(sender.key, 'account-signup', proof),
          birthDate: input.birthDate,
          guardianEmail,
        }),
      );
      // As for a site: the answer never reveals that an account exists.
      if (issued) void deliverCode(sender, 'account-signup', proof);
      return { challengeId: proof.challengeId };
    },
    async requestChildAccount(input, address) {
      const sender = requireDelivery(delivery);
      const guardianEmail = normalizedEmail(input.guardianEmail);
      await claimAttempts('account-signup', guardianEmail, address);
      const id = newId();
      const asked = await database.run({ readOnly: false }, (sql) =>
        repository.requestChildAccount(sql, { ...input, guardianEmail, id }),
      );
      if (asked)
        void deliverGuardianRequest(sender, {
          id,
          to: guardianEmail,
          givenName: input.givenName,
          hasAccount: false,
        });
      return { asked: true };
    },
    parentRequest(credential) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const row = await repository.myParentRequest(sql);
          return {
            request: row
              ? { guardianEmail: row.guardian_email, declined: row.declined }
              : null,
          };
        },
      );
    },
    async changeParentEmail(credential, input, address) {
      const sender = requireDelivery(delivery);
      const guardianEmail = normalizedEmail(input.guardianEmail);
      const request = await withCommandAttributionBoundary(
        database,
        credential,
        true,
        (sql) => repository.myParentRequest(sql),
      );
      if (!request)
        throw new ApiError(
          422,
          'invalid_precondition',
          'There is no parent request to change.',
        );
      // Few changes per teenager, and few emails per address.
      await claimAttempts('parent-email', request.request_id, address);
      await claimAttempts('parent-email', guardianEmail, address);
      const givenName = await withCommandAttributionBoundary(
        database,
        credential,
        false,
        (sql, principal) =>
          repository.changeParentEmail(sql, principal, guardianEmail),
      );
      if (givenName)
        void deliverGuardianRequest(sender, {
          id: newId(),
          to: guardianEmail,
          givenName,
          hasAccount: true,
        });
      return { guardianEmail };
    },
    async completeAccountSignup(input, address, deviceMarker) {
      const sender = requireDelivery(delivery);
      const { key } = sender;
      const email = normalizedEmail(input.email);
      const attempts = await claimAttempts('check-code', email, address);
      const credentialHash = await newAccessCodeHash(input.accessCode);
      const tokenDigest = challengeMac(key, 'account-signup', {
        ...input,
        email,
      });
      const accountId = newId();
      let guardian: { guardian_email: string; given_name: string } | undefined;
      const session = await database.run({ readOnly: false }, async (sql) => {
        const created = (
          await repository.completeAccountSignup(sql, {
            id: input.challengeId,
            email,
            tokenDigest,
            personId: newId(),
            accountId,
            grantId: newId(),
            contactId: newId(),
            credentialId: newId(),
            identityId: newId(),
            credentialHash,
          })
        ).rows[0];
        if (!created) return null;
        guardian = await repository.signupGuardian(
          sql,
          input.challengeId,
          accountId,
        );
        return openSessionOnSql(sql, {
          issuer: created.issuer,
          subject: created.subject,
          expiresAt: new Date(Date.now() + NATIVE_SESSION_MILLISECONDS),
          authenticationMethod: 'password',
          verifiedHash: credentialHash,
          deviceMarker,
        });
      });
      // A rejected code is counted before it is reported.
      if (session === null)
        throw new ApiError(
          401,
          'unauthenticated',
          'This code is invalid or expired. Request a new code.',
        );
      await releaseAttempts(attempts);
      if (guardian)
        void deliverGuardianRequest(sender, {
          id: input.challengeId,
          to: guardian.guardian_email,
          givenName: guardian.given_name,
          hasAccount: true,
        });
      return session;
    },
    async authenticate(
      credentials,
      clientAddress,
      organizationId,
      deviceMarker,
    ) {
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
            deviceMarker,
            ...(organizationId ? { organizationId } : {}),
          }),
        );
      }
      const input = credentials;
      let email: string;
      try {
        email = normalizeSignInName(input.email);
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
      const verifiedHash = await upgradedHash(
        email,
        input.accessCode,
        found.credential_hash,
      );
      // An account with two-step verification gets an emailed code instead
      // of a session; createTwoStepSession finishes the sign-in. Without a
      // mail key the challenge is recorded with an unusable digest and the
      // sign-in is refused, never let through on the password alone.
      const step = {
        email,
        challengeId: newId(),
        code: createCode(),
      };
      const stepMac = delivery
        ? challengeMac(delivery.key, 'two-step', step)
        : randomBytes(32).toString('hex');
      const twoStep = await database.run({ readOnly: false }, (sql) =>
        repository.issueTwoStepSignInChallenge(sql, {
          email,
          verifiedHash,
          id: step.challengeId,
          mac: stepMac,
        }),
      );
      if (twoStep === 'invalid') throw invalidNativeCredentials();
      if (twoStep === 'issued') {
        const sender = requireDelivery(delivery);
        void deliverCode(sender, 'two-step', step);
        await releaseAttempts(attempts);
        return {
          twoStep: {
            challengeId: step.challengeId,
            method: 'email_otp',
            destination: maskEmail(email),
            expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
          },
        };
      }
      try {
        const session = await database.run({ readOnly: false }, (sql) =>
          openSessionOnSql(sql, {
            issuer: NATIVE_ISSUER,
            subject: email,
            expiresAt: new Date(Date.now() + NATIVE_SESSION_MILLISECONDS),
            authenticationMethod: 'password',
            verifiedHash,
            deviceMarker,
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

    async completeTwoStepSignIn(proof, address, organizationId, deviceMarker) {
      const { key } = requireDelivery(delivery);
      const email = normalizedEmail(proof.email);
      const attempts = await claimAttempts('check-code', email, address);
      const mac = challengeMac(key, 'two-step', { ...proof, email });
      const outcome = await database.run({ readOnly: false }, async (sql) => {
        const verifiedHash = await repository.consumeTwoStepSignInChallenge(
          sql,
          { email, id: proof.challengeId, mac },
        );
        if (verifiedHash === null) return null;
        return openSessionOnSql(sql, {
          issuer: NATIVE_ISSUER,
          subject: email,
          expiresAt: new Date(Date.now() + NATIVE_SESSION_MILLISECONDS),
          authenticationMethod: 'password',
          verifiedHash,
          deviceMarker,
          ...(organizationId ? { organizationId } : {}),
        });
      });
      // A rejected code is counted before it is reported.
      if (outcome === null)
        throw new ApiError(
          401,
          'unauthenticated',
          'This code is invalid or expired. Sign in again for a new code.',
        );
      await releaseAttempts(attempts);
      return outcome;
    },

    async acceptInvitation(input, clientAddress, deviceMarker) {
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
          requireMutationResult(accepted.rows, invalidNativeCredentials());
          return openSessionOnSql(sql, {
            issuer: NATIVE_ISSUER,
            subject: email,
            expiresAt: new Date(Date.now() + NATIVE_SESSION_MILLISECONDS),
            authenticationMethod: 'password',
            verifiedHash: credentialHash,
            deviceMarker,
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
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) =>
          sessionView(
            principal,
            await repository.actorParticipation(sql),
            await repository.workspaceTimeZone(sql, principal.workspace),
          ),
        organizationId,
      );
    },

    async contexts(credential: string) {
      return withSessionPrincipal(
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
      return withSessionPrincipal(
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
          const row = requireVisibleResult(selected.rows);
          const workspaces = await repository.listWorkspaces(sql);
          const projected = projectWorkspace(workspaces.rows, organizationId);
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
                participation: await repository.actorParticipation(sql),
              },
              {
                ...projected,
                timeZone: await repository.workspaceTimeZone(
                  sql,
                  projected.workspace,
                ),
              },
            ),
          };
        },
        organizationId,
      );
    },

    async confirmation(credential) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const row = (
            await repository.currentSessionConfirmation(sql, principal)
          ).rows[0];
          if (!row) {
            throw new ApiError(
              401,
              'unauthenticated',
              'Authentication is required.',
            );
          }
          return {
            confirmed: row.confirmed,
            confirmedUntil: row.confirmed_until.toISOString(),
            canConfirmWithPassword: row.can_confirm_with_password,
          };
        },
      );
    },

    async confirmWithAccessCode(credential, accessCode, address) {
      const target = await confirmationTarget(credential);
      const attempts = await claimAttempts('login', target.email, address);
      if (!(await verifyAccessCode(accessCode, target.credential_hash))) {
        throw confirmationRejected();
      }
      const confirmedAt = await withSessionPrincipal(
        database,
        credential,
        false,
        (sql, principal) =>
          repository.confirmCurrentSession(sql, principal, 'password'),
      );
      await releaseAttempts(attempts);
      return confirmedUntil(confirmedAt);
    },

    async requestConfirmationCode(credential, address) {
      const sender = requireDelivery(delivery);
      const target = await confirmationTarget(credential);
      await claimAttempts('send-code', target.email, address);
      const proof = {
        email: target.email,
        challengeId: newId(),
        code: createCode(),
      };
      const mac = challengeMac(sender.key, 'sign-in', proof);
      const issued = await database.run({ readOnly: false }, (sql) =>
        repository.issueEmailChallenge(
          sql,
          proof.email,
          proof.challengeId,
          mac,
        ),
      );
      if (issued) void deliverCode(sender, 'sign-in', proof);
      return { challengeId: proof.challengeId };
    },

    async confirmWithEmailCode(credential, input, address) {
      const { key } = requireDelivery(delivery);
      const target = await confirmationTarget(credential);
      const attempts = await claimAttempts('check-code', target.email, address);
      const mac = challengeMac(key, 'sign-in', {
        email: target.email,
        challengeId: input.challengeId,
        code: input.code,
      });
      const confirmedAt = await withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          if (
            !(await repository.consumeEmailChallenge(
              sql,
              target.email,
              input.challengeId,
              mac,
              null,
            ))
          )
            return null;
          return repository.confirmCurrentSession(sql, principal, 'email_otp');
        },
      );
      // The failed attempt is committed before the rejection is reported.
      if (confirmedAt === null) throw confirmationRejected();
      await releaseAttempts(attempts);
      return confirmedUntil(confirmedAt);
    },

    async revoke(credential: string) {
      await withSessionPrincipal(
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
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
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
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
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
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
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
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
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
      const { limit, fetchLimit, after } = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.listGuardianAuthorities(
            sql,
            fetchLimit,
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
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const revoked = await repository.revokeGuardianAuthority(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            authorityId,
          });
          const row = requireVisibleResult(revoked.rows);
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
  participation: repository.Participation;
}

function sessionView(
  principal: Principal,
  participation: repository.Participation,
  timeZone: string | null,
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
      participation,
    },
    {
      workspace: principal.workspace,
      organizations: principal.organizations,
      timeZone,
    },
  );
}

function sessionBody(
  facts: SessionFacts,
  projected: {
    workspace: Workspace;
    organizations: OrganizationChoice[];
    timeZone: string | null;
  },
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
    siteRunsOperation: projected.workspace.siteRunsOperation,
    timeZone: projected.timeZone,
    roles: projected.workspace.roles,
    // A guardian is offered the family pages, and someone who enrolled
    // themself the learner pages, in every workspace and without one: both
    // belong to the person, not to a school role. This changes what the
    // session describes; commands check the principal, which is unchanged.
    capabilities: [
      ...new Set([
        ...projected.workspace.capabilities,
        ...(facts.participation.family ? ['guardian_relationship'] : []),
        ...(facts.participation.learner && facts.grantKind === 'self'
          ? ['read_learner']
          : []),
      ]),
    ],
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
