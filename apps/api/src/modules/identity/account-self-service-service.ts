import {
  withCommandAttributionBoundary,
  type Principal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { ApiError, workerRecorded } from '../../foundation/errors.js';
import { newId } from '../../foundation/identity.js';
import { instant } from '../../foundation/http.js';
import {
  digestRateLimitScope,
  hashAccessCode,
  normalizeAccessEmail,
  verifyAccessCode,
} from '../../foundation/native-access.js';
import {
  challengeMac,
  createCode,
  deliverCode,
  deliverSecurityNotice,
  maskEmail,
  requireDelivery,
  type SecurityNotice,
} from './email-challenge.js';
import type { ChallengeDelivery } from '../../foundation/email-delivery.js';
import * as repository from './account-self-service-repository.js';
import * as identity from './repository.js';
import {
  listAccountSessions,
  listSignInDevices,
} from './session-administration-repository.js';

/** Account self-service settings. Every operation acts on the signed-in
 * person's own account in their own self context; a delegated or represented
 * context is refused before the database is asked, and the database checks
 * again. */

export type DateFormat =
  'locale' | 'month-day-year' | 'day-month-year' | 'year-month-day';
export type HourCycle = 'locale' | '12' | '24';
export type Theme = 'system' | 'light' | 'dark';
export type Density = 'comfortable' | 'compact';

export interface Preferences {
  locale: string;
  timeZone: string | null;
  dateFormat: DateFormat;
  hourCycle: HourCycle;
  accessibility: {
    reduceMotion: boolean;
    largerText: boolean;
    highContrast: boolean;
    underlineLinks: boolean;
  };
  appearance: { theme: Theme; density: Density };
  syncAppearance: boolean;
}

export interface PreferencesUpdate {
  locale?: string;
  timeZone?: string | null;
  dateFormat?: DateFormat;
  hourCycle?: HourCycle;
  accessibility?: Partial<Preferences['accessibility']>;
  appearance?: Partial<Preferences['appearance']>;
  syncAppearance?: boolean;
}

export interface PersonalInformationUpdate {
  givenName: string;
  familyName: string;
  preferredName?: string | null;
  phone?: string | null;
}

const ATTEMPT_LIMIT = 5;
const ATTEMPT_WINDOW_SECONDS = 15 * 60;
/** Upper bound on rows the export reads from each paged projection. */
const EXPORT_PAGE = 100;
const EXPORT_PAGES = 50;

function personalInformationView(row: repository.PersonalInformationRow) {
  return {
    givenName: row.given_name,
    familyName: row.family_name,
    preferredName: row.preferred_name,
    phone: row.phone,
    email: row.email,
    hasPassword: row.has_password,
    pendingEmailChange: row.pending_email
      ? {
          email: row.pending_email,
          expiresAt: instant(row.pending_email_expires_at) ?? '',
        }
      : null,
  };
}

function preferencesView(row: repository.PreferencesRow) {
  return {
    locale: row.locale,
    timeZone: row.time_zone,
    dateFormat: row.date_format as DateFormat,
    hourCycle: row.hour_cycle as HourCycle,
    accessibility: {
      reduceMotion: row.reduce_motion,
      largerText: row.larger_text,
      highContrast: row.high_contrast,
      underlineLinks: row.underline_links,
    },
    appearance: {
      theme: row.theme as Theme,
      density: row.density as Density,
    },
    syncAppearance: row.sync_appearance,
    stored: row.stored,
    updatedAt: instant(row.updated_at),
  };
}

function twoStepView(row: repository.TwoStepRow) {
  return {
    enabled: row.enabled,
    method: 'email_otp' as const,
    enabledAt: instant(row.enabled_at),
    available: row.available,
    destination: row.email ? maskEmail(row.email) : null,
  };
}

function closureView(row: repository.ClosureRow | undefined) {
  return row
    ? {
        state: 'scheduled' as const,
        closure: {
          id: row.id,
          requestedAt: row.requested_at.toISOString(),
          scheduledFor: row.scheduled_for.toISOString(),
        },
      }
    : { state: 'none' as const, closure: null };
}

/** BCP 47, canonicalized ("en-us" becomes "en-US"). */
export function canonicalLocale(value: string): string {
  try {
    const [canonical] = Intl.getCanonicalLocales(value);
    if (canonical) return canonical;
  } catch {
    // Reported below.
  }
  throw new ApiError(400, 'invalid_request', 'Choose a supported language.', {
    fields: { locale: ['BCP 47 language tag'] },
  });
}

/** An IANA time zone the runtime knows. The database checks it again. */
export function validTimeZone(value: string): string {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return value;
  } catch {
    throw new ApiError(400, 'invalid_request', 'Choose a valid time zone.', {
      fields: { timeZone: ['IANA time zone'] },
    });
  }
}

export function createAccountSelfServiceService(
  database: Database,
  delivery?: ChallengeDelivery,
) {
  function self<T>(
    credential: string,
    readOnly: boolean,
    work: (sql: Sql, principal: Principal) => Promise<T>,
  ) {
    return withCommandAttributionBoundary(database, credential, readOnly, work);
  }

  function notify(notice: SecurityNotice, to: string | null | undefined) {
    if (delivery && to)
      void deliverSecurityNotice(delivery, notice, to, newId());
  }

  /** As sign-in: five attempts a quarter hour per email and per address. */
  async function claimAttempts(email: string, address: string) {
    const attempts = [newId(), newId()];
    const scopes = [
      digestRateLimitScope(`login:email:${email}`),
      digestRateLimitScope(`login:address:${address}`),
    ];
    const allowed = await database.run({ readOnly: false }, async (sql) => {
      for (let index = 0; index < attempts.length; index += 1) {
        const claimed = await identity.claimNativeLoginAttempt(sql, {
          id: attempts[index] ?? '',
          scope: scopes[index] ?? '',
          limit: ATTEMPT_LIMIT,
          windowSeconds: ATTEMPT_WINDOW_SECONDS,
        });
        if (!workerRecorded(claimed.rows[0]?.allowed)) return false;
      }
      return true;
    });
    if (!allowed) {
      throw new ApiError(
        429,
        'rate_limited',
        'Too many attempts. Try again later.',
      );
    }
    return attempts;
  }

  async function releaseAttempts(attempts: readonly string[]) {
    await database.run({ readOnly: false }, async (sql) => {
      for (const attempt of attempts) {
        await identity.releaseNativeLoginAttempt(sql, attempt);
      }
    });
  }

  async function readPersonalInformation(sql: Sql, principal: Principal) {
    const row = (await repository.myPersonalInformation(sql, principal))
      .rows[0];
    if (!row) {
      throw new ApiError(404, 'not_found', 'The resource was not found.');
    }
    return row;
  }

  async function collect<T>(
    page: (limit: number, after: string | null) => Promise<{ rows: T[] }>,
    key: (row: T) => string,
  ): Promise<{ items: T[]; complete: boolean }> {
    const items: T[] = [];
    let after: string | null = null;
    for (let index = 0; index < EXPORT_PAGES; index += 1) {
      const { rows } = await page(EXPORT_PAGE, after);
      items.push(...rows);
      const last = rows.at(-1);
      if (rows.length < EXPORT_PAGE || !last) return { items, complete: true };
      after = key(last);
    }
    return { items, complete: false };
  }

  return {
    personalInformation(credential: string) {
      return self(credential, true, async (sql, principal) =>
        personalInformationView(await readPersonalInformation(sql, principal)),
      );
    },

    updatePersonalInformation(
      credential: string,
      input: PersonalInformationUpdate,
    ) {
      return self(credential, false, async (sql, principal) => {
        await repository.setMyPersonalInformation(sql, principal, {
          givenName: input.givenName.trim(),
          familyName: input.familyName.trim(),
          preferredName: input.preferredName?.trim() || null,
          phone: input.phone?.trim() || null,
        });
        return personalInformationView(
          await readPersonalInformation(sql, principal),
        );
      });
    },

    /** Sends a one-time code to the new address. Needs a recent session
     * confirmation and a password-based (native) account. */
    async requestEmailChange(credential: string, value: string) {
      const sender = requireDelivery(delivery);
      let email: string;
      try {
        email = normalizeAccessEmail(value);
      } catch {
        throw new ApiError(
          400,
          'invalid_request',
          'Enter a valid email address.',
          { fields: { email: ['email address'] } },
        );
      }
      const proof = { email, challengeId: newId(), code: createCode() };
      const outcome = await self(credential, false, async (sql, principal) => {
        const result = await repository.requestMyEmailChange(sql, principal, {
          id: proof.challengeId,
          email,
          tokenDigest: challengeMac(sender.key, 'email-change', proof),
        });
        return result.rows[0]?.outcome;
      });
      switch (outcome) {
        case 'issued':
          void deliverCode(sender, 'email-change', proof);
          return {
            emailChangeId: proof.challengeId,
            email,
            expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
          };
        case 'in_use':
          throw new ApiError(
            409,
            'conflict',
            'That email address is already used by another account.',
            { fields: { email: ['in use'] } },
          );
        case 'unchanged':
          throw new ApiError(
            409,
            'conflict',
            'That is already your sign-in email.',
            { fields: { email: ['unchanged'] } },
          );
        case 'no_password':
          throw new ApiError(
            409,
            'conflict',
            'This account signs in through another provider; its email is managed there.',
          );
        case 'rate_limited':
          throw new ApiError(
            429,
            'rate_limited',
            'Too many email changes. Try again later.',
          );
        default:
          throw new ApiError(
            500,
            'internal_error',
            'The email change could not be recorded.',
          );
      }
    },

    /** Redeems the code sent to the new address and switches the sign-in
     * email. A wrong code is counted; five end the request. */
    async confirmEmailChange(
      credential: string,
      emailChangeId: string,
      code: string,
    ) {
      const { key } = requireDelivery(delivery);
      const result = await self(credential, false, async (sql, principal) => {
        const pending = await readPersonalInformation(sql, principal);
        const confirmed = (
          await repository.confirmMyEmailChange(sql, principal, {
            id: emailChangeId,
            tokenDigest: challengeMac(key, 'email-change', {
              email: pending.pending_email ?? '',
              challengeId: emailChangeId,
              code,
            }),
          })
        ).rows[0];
        if (confirmed?.outcome !== 'changed') return { confirmed };
        return {
          confirmed,
          view: personalInformationView(
            await readPersonalInformation(sql, principal),
          ),
        };
      });
      // The failed attempt is committed before it is reported.
      if (result.confirmed?.outcome === 'in_use') {
        throw new ApiError(
          409,
          'conflict',
          'That email address is already used by another account.',
        );
      }
      if (result.confirmed?.outcome !== 'changed' || !result.view) {
        throw new ApiError(
          400,
          'invalid_request',
          'That code was not accepted. Check it, or request a new code.',
        );
      }
      notify('email-changed', result.confirmed.previous_email);
      return result.view;
    },

    /** Changes the password. The current password is required when the
     * account has one; an account without one sets its first password after
     * a recent session confirmation. */
    async changePassword(
      credential: string,
      input: {
        currentPassword?: string;
        newPassword: string;
        signOutOtherSessions?: boolean;
      },
      address: string,
    ) {
      let newHash: string;
      try {
        newHash = await hashAccessCode(input.newPassword);
      } catch {
        throw new ApiError(
          400,
          'invalid_request',
          'Use 12–256 characters without leading or trailing spaces.',
          { fields: { newPassword: ['12–256 characters'] } },
        );
      }
      const current = await self(
        credential,
        true,
        async (sql, principal) =>
          (await repository.myPasswordCredential(sql, principal)).rows[0],
      );
      if (current?.disabled) {
        throw new ApiError(
          403,
          'forbidden',
          'Password sign-in is turned off for this account.',
        );
      }
      let verifiedHash: string | null = null;
      if (current) {
        if (input.currentPassword === undefined) {
          throw new ApiError(
            400,
            'invalid_request',
            'Enter your current password.',
            { fields: { currentPassword: ['required'] } },
          );
        }
        const attempts = await claimAttempts(current.email, address);
        if (
          !(await verifyAccessCode(
            input.currentPassword,
            current.credential_hash,
          ))
        ) {
          // Not 401: a wrong current password must not end the session.
          throw new ApiError(
            400,
            'invalid_request',
            'The current password was not accepted.',
            { fields: { currentPassword: ['not accepted'] } },
          );
        }
        // Proven: a later refusal is not a guessing attempt.
        await releaseAttempts(attempts);
        if (
          await verifyAccessCode(input.newPassword, current.credential_hash)
        ) {
          throw new ApiError(
            400,
            'invalid_request',
            'Choose a password different from your current one.',
            { fields: { newPassword: ['unchanged'] } },
          );
        }
        verifiedHash = current.credential_hash;
      }
      const changed = await self(credential, false, async (sql, principal) => {
        const row = (
          await repository.changeMyPassword(sql, principal, {
            verifiedHash,
            newHash,
            signOutOtherSessions: input.signOutOtherSessions ?? true,
            credentialId: newId(),
            identityId: newId(),
          })
        ).rows[0];
        const email =
          row?.outcome === 'changed'
            ? (await repository.myPasswordCredential(sql, principal)).rows[0]
                ?.email
            : undefined;
        return { row, email };
      });
      switch (changed.row?.outcome) {
        case 'changed':
          notify('password-changed', changed.email);
          return {
            changed: true as const,
            signedOutSessions: changed.row.revoked_count,
          };
        case 'stale':
          throw new ApiError(
            409,
            'conflict_revision',
            'Your password changed meanwhile. Try again.',
          );
        case 'disabled':
          throw new ApiError(
            403,
            'forbidden',
            'Password sign-in is turned off for this account.',
          );
        case 'no_email':
          throw new ApiError(
            409,
            'conflict',
            'Add a verified email address before setting a password.',
          );
        case 'in_use':
          throw new ApiError(
            409,
            'conflict',
            'Your email address is already used by another account.',
          );
        default:
          throw new ApiError(
            500,
            'internal_error',
            'The password change could not be recorded.',
          );
      }
    },

    twoStepVerification(credential: string) {
      return self(credential, true, async (sql, principal) => {
        const row = (await repository.myTwoStepVerification(sql, principal))
          .rows[0];
        if (!row) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        return twoStepView(row);
      });
    },

    async setTwoStepVerification(credential: string, enabled: boolean) {
      if (enabled) requireDelivery(delivery);
      const result = await self(credential, false, async (sql, principal) => {
        const outcome = (
          await repository.setMyTwoStepVerification(sql, principal, enabled)
        ).rows[0]?.outcome;
        const row = (await repository.myTwoStepVerification(sql, principal))
          .rows[0];
        return { outcome, row };
      });
      if (result.outcome === 'no_password') {
        throw new ApiError(
          409,
          'conflict',
          'Two-step verification protects password sign-in. Set a password first.',
        );
      }
      if (!result.row || !result.outcome) {
        throw new ApiError(
          500,
          'internal_error',
          'The setting could not be recorded.',
        );
      }
      if (result.outcome === 'enabled') {
        notify('two-step-enabled', result.row.email);
      } else if (result.outcome === 'disabled') {
        notify('two-step-disabled', result.row.email);
      }
      return twoStepView(result.row);
    },

    preferences(credential: string) {
      return self(credential, true, async (sql, principal) => {
        const row = (await repository.myPreferences(sql, principal)).rows[0];
        if (!row) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        return preferencesView(row);
      });
    },

    /** How the person prefers to work in Launch Studio: forms or assistant. */
    sites(credential: string) {
      return self(credential, true, async (sql, principal) => ({
        items: (await repository.mySites(sql, principal)).rows[0]?.sites ?? [],
      }));
    },

    launchStudioMode(credential: string) {
      return self(credential, true, async (sql, principal) => ({
        mode:
          (await repository.myLaunchStudioMode(sql, principal)).rows[0]?.mode ??
          'forms',
      }));
    },

    setLaunchStudioMode(credential: string, mode: 'forms' | 'assistant') {
      return self(credential, false, async (sql, principal) => ({
        mode:
          (await repository.setMyLaunchStudioMode(sql, principal, mode)).rows[0]
            ?.mode ?? mode,
      }));
    },

    /** Changes only the preferences named; the others keep their stored or
     * default value. */
    updatePreferences(credential: string, input: PreferencesUpdate) {
      const locale =
        input.locale === undefined ? undefined : canonicalLocale(input.locale);
      const timeZone =
        input.timeZone === undefined || input.timeZone === null
          ? input.timeZone
          : validTimeZone(input.timeZone);
      return self(credential, false, async (sql, principal) => {
        const current = (await repository.myPreferences(sql, principal))
          .rows[0];
        if (!current) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        await repository.setMyPreferences(sql, principal, {
          locale: locale ?? current.locale,
          time_zone: timeZone === undefined ? current.time_zone : timeZone,
          date_format: input.dateFormat ?? current.date_format,
          hour_cycle: input.hourCycle ?? current.hour_cycle,
          reduce_motion:
            input.accessibility?.reduceMotion ?? current.reduce_motion,
          larger_text: input.accessibility?.largerText ?? current.larger_text,
          high_contrast:
            input.accessibility?.highContrast ?? current.high_contrast,
          underline_links:
            input.accessibility?.underlineLinks ?? current.underline_links,
          theme: input.appearance?.theme ?? current.theme,
          density: input.appearance?.density ?? current.density,
          sync_appearance: input.syncAppearance ?? current.sync_appearance,
        });
        const row = (await repository.myPreferences(sql, principal)).rows[0];
        if (!row) {
          throw new ApiError(
            500,
            'internal_error',
            'The preferences could not be read back.',
          );
        }
        return preferencesView(row);
      });
    },

    closure(credential: string) {
      return self(credential, true, async (sql, principal) =>
        closureView(
          (await repository.myAccountClosure(sql, principal)).rows[0],
        ),
      );
    },

    async requestClosure(credential: string) {
      const result = await self(credential, false, async (sql, principal) => {
        const row = (
          await repository.requestMyAccountClosure(sql, principal, newId())
        ).rows[0];
        const email = row?.created
          ? (await repository.myPersonalInformation(sql, principal)).rows[0]
              ?.email
          : undefined;
        return { row, email };
      });
      if (!result.row) {
        throw new ApiError(
          500,
          'internal_error',
          'The closure request could not be recorded.',
        );
      }
      if (result.row.created) notify('closure-requested', result.email);
      return { created: result.row.created, ...closureView(result.row) };
    },

    async cancelClosure(credential: string) {
      const cancelled = await self(
        credential,
        false,
        async (sql, principal) =>
          (await repository.cancelMyAccountClosure(sql, principal)).rows[0]
            ?.cancelled === true,
      );
      if (!cancelled) {
        throw new ApiError(
          404,
          'not_found',
          'There is no scheduled account closure to cancel.',
        );
      }
      return closureView(undefined);
    },

    /** The person's own data as one JSON document, assembled from the reads
     * they already have. Recorded in the audit trail. */
    dataExport(credential: string) {
      return self(credential, false, async (sql, principal) => {
        const personal = await readPersonalInformation(sql, principal);
        const preferences = (await repository.myPreferences(sql, principal))
          .rows[0];
        const twoStep = (await repository.myTwoStepVerification(sql, principal))
          .rows[0];
        const closure = (await repository.myAccountClosure(sql, principal))
          .rows[0];
        const quietHours = (await repository.myQuietHours(sql)).rows[0];
        const digest = (await repository.myDigest(sql)).rows[0];
        const choices = await collect(
          (limit, after) => repository.myChannelChoices(sql, limit, after),
          (row) => row.id,
        );
        const classes = await collect(
          (limit, after) => repository.myClasses(sql, limit, after),
          (row) => row.class_enrollment_id,
        );
        const events = await collect(
          (limit, after) => repository.myEvents(sql, limit, after),
          (row) => row.registration_id,
        );
        const invoices = await collect(
          (limit, after) => repository.myInvoices(sql, limit, after),
          (row) => row.invoice_id,
        );
        const entitlements = await collect(
          (limit, after) => repository.myEntitlements(sql, limit, after),
          (row) => row.entitlement_id,
        );
        const sessions = await collect(
          (limit, after) => listAccountSessions(sql, principal, limit, after),
          (row) => row.id,
        );
        const devices = (await listSignInDevices(sql, principal)).rows;
        const activity = (await repository.myActivity(sql, principal)).rows;
        const exportedAt = (await repository.recordMyDataExport(sql, principal))
          .rows[0]?.exported_at;
        return {
          format: 'becomuna.account-export.v1' as const,
          exportedAt: instant(exportedAt) ?? new Date().toISOString(),
          complete:
            choices.complete &&
            classes.complete &&
            events.complete &&
            invoices.complete &&
            entitlements.complete &&
            sessions.complete,
          account: {
            accountId: principal.accountId,
            personId: principal.actorPersonId,
          },
          personalInformation: personalInformationView(personal),
          preferences: preferences ? preferencesView(preferences) : null,
          twoStepVerification: twoStep ? twoStepView(twoStep) : null,
          accountClosure: closureView(closure),
          notifications: {
            quietHours: quietHours
              ? {
                  startsAt: quietHours.starts_at,
                  endsAt: quietHours.ends_at,
                  timeZone: quietHours.time_zone,
                  updatedAt: quietHours.updated_at.toISOString(),
                }
              : null,
            digest: digest
              ? {
                  cadence: digest.cadence,
                  sendAt: digest.send_at,
                  weekday: digest.weekday,
                  timeZone: digest.time_zone,
                  updatedAt: digest.updated_at.toISOString(),
                }
              : null,
            channelChoices: choices.items.map((row) => ({
              id: row.id,
              channel: row.channel,
              purpose: row.purpose,
              state: row.state,
            })),
          },
          participation: {
            classes: classes.items.map((row) => ({
              id: row.class_enrollment_id,
              classId: row.class_id,
              title: row.title,
              state: row.enrollment_state,
              creditMode: row.credit_mode,
              deliveryMode: row.delivery_mode,
              startsAt: instant(row.starts_at),
              endsAt: instant(row.ends_at),
            })),
            events: events.items.map((row) => ({
              id: row.registration_id,
              eventId: row.event_id,
              title: row.title,
              registrationState: row.registration_state,
              organizationName: row.organization_name,
              startsAt: row.starts_at.toISOString(),
              endsAt: row.ends_at.toISOString(),
              timezone: row.timezone,
            })),
          },
          purchases: {
            invoices: invoices.items.map((row) => ({
              id: row.invoice_id,
              currency: row.currency,
              state: row.state,
              issuedAt: instant(row.issued_at),
              total: row.total,
              outstanding: row.outstanding,
            })),
            entitlements: entitlements.items.map((row) => ({
              id: row.entitlement_id,
              title: row.title,
              state: row.state,
              validFrom: instant(row.valid_from),
              validTo: instant(row.valid_to),
            })),
          },
          activity: activity.map((row) => ({
            id: row.id,
            sessionId: row.auth_session_id,
            kind: row.event_kind,
            pageId: row.page_id,
            actionId: row.action_id,
            receivedAt: row.received_at.toISOString(),
          })),
          security: {
            sessions: sessions.items.map((row) => ({
              id: row.id,
              authenticationMethod: row.authentication_method,
              authenticatedAt: row.authenticated_at.toISOString(),
              lastRecordedActivityAt: row.last_activity_at.toISOString(),
              expiresAt: row.expires_at.toISOString(),
              current: row.current_session,
            })),
            devices: devices.map((row) => ({
              id: row.id,
              label: row.label,
              firstSeenAt: row.first_seen_at.toISOString(),
              lastSeenAt: row.last_seen_at.toISOString(),
              current: row.current_device,
            })),
          },
        };
      });
    },
  };
}

export type AccountSelfServiceService = ReturnType<
  typeof createAccountSelfServiceService
>;
