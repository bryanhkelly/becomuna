import type { Sql } from '../../foundation/database.js';
import type { Principal } from '../../foundation/context.js';

/** Each function calls one governed SQL function with the calling session.
 * The database refuses anything but the caller's own self context. */

export interface PersonalInformationRow {
  given_name: string;
  family_name: string;
  preferred_name: string | null;
  phone: string | null;
  email: string | null;
  has_password: boolean;
  pending_email: string | null;
  pending_email_expires_at: Date | null;
}

export function myPersonalInformation(sql: Sql, principal: Principal) {
  return sql.query<PersonalInformationRow>(
    'SELECT given_name, family_name, preferred_name, phone, email, has_password, pending_email, pending_email_expires_at FROM becomuna_auth.my_personal_information($1,$2)',
    [principal.sessionId, principal.digest],
  );
}

export function setMyPersonalInformation(
  sql: Sql,
  principal: Principal,
  input: {
    givenName: string;
    familyName: string;
    preferredName: string | null;
    phone: string | null;
  },
) {
  return sql.query<{ changed: string[] }>(
    'SELECT becomuna_auth.set_my_personal_information($1,$2,$3,$4,$5,$6) AS changed',
    [
      principal.sessionId,
      principal.digest,
      input.givenName,
      input.familyName,
      input.preferredName,
      input.phone,
    ],
  );
}

export function requestMyEmailChange(
  sql: Sql,
  principal: Principal,
  input: { id: string; email: string; tokenDigest: string },
) {
  return sql.query<{ outcome: string }>(
    'SELECT becomuna_auth.request_my_email_change($1,$2,$3,$4,$5) AS outcome',
    [
      principal.sessionId,
      principal.digest,
      input.id,
      input.email,
      input.tokenDigest,
    ],
  );
}

export function confirmMyEmailChange(
  sql: Sql,
  principal: Principal,
  input: { id: string; tokenDigest: string },
) {
  return sql.query<{
    outcome: 'changed' | 'rejected' | 'in_use';
    previous_email: string | null;
    new_email: string | null;
  }>(
    'SELECT outcome, previous_email, new_email FROM becomuna_auth.confirm_my_email_change($1,$2,$3,$4)',
    [principal.sessionId, principal.digest, input.id, input.tokenDigest],
  );
}

export function myPasswordCredential(sql: Sql, principal: Principal) {
  return sql.query<{
    email: string;
    credential_hash: string;
    disabled: boolean;
  }>(
    'SELECT email, credential_hash, disabled FROM becomuna_auth.my_password_credential($1,$2)',
    [principal.sessionId, principal.digest],
  );
}

export function changeMyPassword(
  sql: Sql,
  principal: Principal,
  input: {
    verifiedHash: string | null;
    newHash: string;
    signOutOtherSessions: boolean;
    credentialId: string;
    identityId: string;
  },
) {
  return sql.query<{ outcome: string; revoked_count: number }>(
    'SELECT outcome, revoked_count FROM becomuna_auth.change_my_password($1,$2,$3,$4,$5,$6,$7)',
    [
      principal.sessionId,
      principal.digest,
      input.verifiedHash,
      input.newHash,
      input.signOutOtherSessions,
      input.credentialId,
      input.identityId,
    ],
  );
}

export interface TwoStepRow {
  enabled: boolean;
  method: 'email_otp';
  enabled_at: Date | null;
  available: boolean;
  email: string | null;
}

export function myTwoStepVerification(sql: Sql, principal: Principal) {
  return sql.query<TwoStepRow>(
    'SELECT enabled, method, enabled_at, available, email FROM becomuna_auth.my_two_step_verification($1,$2)',
    [principal.sessionId, principal.digest],
  );
}

export function setMyTwoStepVerification(
  sql: Sql,
  principal: Principal,
  enabled: boolean,
) {
  return sql.query<{ outcome: string }>(
    'SELECT becomuna_auth.set_my_two_step_verification($1,$2,$3) AS outcome',
    [principal.sessionId, principal.digest, enabled],
  );
}

export interface PreferencesRow {
  locale: string;
  time_zone: string | null;
  date_format: string;
  hour_cycle: string;
  reduce_motion: boolean;
  larger_text: boolean;
  high_contrast: boolean;
  underline_links: boolean;
  theme: string;
  density: string;
  sync_appearance: boolean;
  stored: boolean;
  updated_at: Date | null;
}

export function myPreferences(sql: Sql, principal: Principal) {
  return sql.query<PreferencesRow>(
    'SELECT locale, time_zone, date_format, hour_cycle, reduce_motion, larger_text, high_contrast, underline_links, theme, density, sync_appearance, stored, updated_at FROM becomuna_auth.my_account_preferences($1,$2)',
    [principal.sessionId, principal.digest],
  );
}

export function myLaunchStudioMode(sql: Sql, principal: Principal) {
  return sql.query<{ mode: 'forms' | 'assistant' }>(
    'SELECT becomuna_auth.my_launch_studio_mode($1,$2) AS mode',
    [principal.sessionId, principal.digest],
  );
}

export type MySite = {
  siteId: string;
  siteName: string;
  status: 'draft' | 'active';
  organizationId: string;
  organizationName: string;
  operationId: string | null;
  openLaunchId: string | null;
  launchCompleted: boolean;
};

/** The sites the person can manage, in every organization where they hold a role. */
export function mySites(sql: Sql, principal: Principal) {
  return sql.query<{ sites: MySite[] }>(
    'SELECT becomuna_auth.my_sites($1,$2) AS sites',
    [principal.sessionId, principal.digest],
  );
}

export function setMyLaunchStudioMode(
  sql: Sql,
  principal: Principal,
  mode: 'forms' | 'assistant',
) {
  return sql.query<{ mode: 'forms' | 'assistant' }>(
    'SELECT becomuna_auth.set_my_launch_studio_mode($1,$2,$3) AS mode',
    [principal.sessionId, principal.digest, mode],
  );
}

export function setMyPreferences(
  sql: Sql,
  principal: Principal,
  row: Omit<PreferencesRow, 'stored' | 'updated_at'>,
) {
  return sql.query<{ updated_at: Date }>(
    'SELECT becomuna_auth.set_my_account_preferences($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) AS updated_at',
    [
      principal.sessionId,
      principal.digest,
      row.locale,
      row.time_zone,
      row.date_format,
      row.hour_cycle,
      row.reduce_motion,
      row.larger_text,
      row.high_contrast,
      row.underline_links,
      row.theme,
      row.density,
      row.sync_appearance,
    ],
  );
}

export interface ClosureRow {
  id: string;
  requested_at: Date;
  scheduled_for: Date;
}

export function myAccountClosure(sql: Sql, principal: Principal) {
  return sql.query<ClosureRow>(
    'SELECT id, requested_at, scheduled_for FROM becomuna_auth.my_account_closure($1,$2)',
    [principal.sessionId, principal.digest],
  );
}

export function requestMyAccountClosure(
  sql: Sql,
  principal: Principal,
  id: string,
) {
  return sql.query<ClosureRow & { created: boolean }>(
    'SELECT id, requested_at, scheduled_for, created FROM becomuna_auth.request_my_account_closure($1,$2,$3)',
    [principal.sessionId, principal.digest, id],
  );
}

export function cancelMyAccountClosure(sql: Sql, principal: Principal) {
  return sql.query<{ cancelled: boolean }>(
    'SELECT becomuna_auth.cancel_my_account_closure($1,$2) AS cancelled',
    [principal.sessionId, principal.digest],
  );
}

export function recordMyDataExport(sql: Sql, principal: Principal) {
  return sql.query<{ exported_at: Date }>(
    'SELECT becomuna_auth.record_my_data_export($1,$2) AS exported_at',
    [principal.sessionId, principal.digest],
  );
}

// The personal data export reads only what the person already reads through
// their own existing projections; each is keyed to the authenticated actor.

export function myQuietHours(sql: Sql) {
  return sql.query<{
    starts_at: string;
    ends_at: string;
    time_zone: string;
    updated_at: Date;
  }>(
    'SELECT starts_at, ends_at, time_zone, updated_at FROM becomuna_auth.my_notification_quiet_hours()',
  );
}

export function myDigest(sql: Sql) {
  return sql.query<{
    cadence: string;
    send_at: string;
    weekday: number | null;
    time_zone: string;
    updated_at: Date;
  }>(
    'SELECT cadence, send_at, weekday, time_zone, updated_at FROM becomuna_auth.my_notification_digest()',
  );
}

export function myChannelChoices(
  sql: Sql,
  limit: number,
  after: string | null,
) {
  return sql.query<{
    id: string;
    channel: string;
    purpose: string;
    state: string;
  }>(
    'SELECT id, channel, purpose, state FROM becomuna_auth.list_channel_choices($1,$2)',
    [limit, after],
  );
}

export function myClasses(sql: Sql, limit: number, after: string | null) {
  return sql.query<{
    class_enrollment_id: string;
    class_id: string;
    title: string;
    enrollment_state: string;
    credit_mode: string;
    delivery_mode: string;
    starts_at: Date | null;
    ends_at: Date | null;
  }>(
    'SELECT class_enrollment_id, class_id, title, enrollment_state, credit_mode, delivery_mode, starts_at, ends_at FROM becomuna_auth.my_classes($1,$2)',
    [limit, after],
  );
}

export function myEvents(sql: Sql, limit: number, after: string | null) {
  return sql.query<{
    registration_id: string;
    event_id: string;
    title: string;
    registration_state: string;
    organization_name: string;
    starts_at: Date;
    ends_at: Date;
    timezone: string;
  }>(
    'SELECT registration_id, event_id, title, registration_state, organization_name, starts_at, ends_at, timezone FROM becomuna_auth.my_event_participation($1,$2)',
    [limit, after],
  );
}

export function myInvoices(sql: Sql, limit: number, after: string | null) {
  return sql.query<{
    invoice_id: string;
    currency: string;
    state: string;
    issued_at: Date | null;
    total: string;
    outstanding: string;
  }>(
    'SELECT invoice_id, currency, state, issued_at, total::text, outstanding::text FROM becomuna_auth.my_invoices($1,$2)',
    [limit, after],
  );
}

export function myEntitlements(sql: Sql, limit: number, after: string | null) {
  return sql.query<{
    entitlement_id: string;
    title: string;
    state: string;
    valid_from: Date | null;
    valid_to: Date | null;
  }>(
    'SELECT entitlement_id, title, state, valid_from, valid_to FROM becomuna_auth.my_entitlements($1,$2)',
    [limit, after],
  );
}

export function myActivity(sql: Sql, principal: Principal) {
  return sql.query<{
    id: string;
    auth_session_id: string | null;
    event_kind: string;
    page_id: string;
    action_id: string | null;
    received_at: Date;
  }>(
    'SELECT id, auth_session_id, event_kind, page_id, action_id, received_at FROM becomuna_auth.export_my_product_activity($1,$2)',
    [principal.sessionId, principal.digest],
  );
}
