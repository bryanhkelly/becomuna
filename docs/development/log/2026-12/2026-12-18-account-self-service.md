# Account self-service: settings backed by the API

Date: 2026-12-18. Product-owner directed: every account setting the web settings pages show must be wired to an API, and the owner asked for the recommended settings to be added as well. This slice is the database and API side. The web settings pages are built separately and are not part of this change. Capability `CAP-018`.

Status: **implemented and verified on a disposable PostgreSQL 18 database, with migration `0146-account-self-service` allocated on the product owner's direction; committed on a local branch for the coordinator to integrate; not applied to primary.**

## Meaningful changes

- **Migration `0146-account-self-service`**. It only adds tables and functions, so it may be applied before the API release. Its wrapper guards the `0145-retire-calendar-activity-identifiers` checksums. It was allocated as 0145 and renumbered to 0146 when main registered `0145-retire-calendar-activity-identifiers` first; its forward artifact did not change. Every function is a `becomuna_auth` security-definer function that resolves the caller's session. Every function refuses a represented (delegated) context. The application role has no access to the new tables.
  - `account_email_changes` holds a pending sign-in email change: the new address, an HMAC of the emailed code (never the code), 10 minutes to expire and 5 wrong codes allowed.
    - `request_my_email_change` needs a sign-in or confirmation in the last 10 minutes. It allows 5 requests an hour and refuses an address another account uses.
    - `confirm_my_email_change` moves the password credential and native identity to the new address, marks it verified and unverifies the old one. It also cancels pending recovery and two-step codes.
  - `change_my_password` checks that the credential has not changed since the API verified the current password, so a concurrent change is reported as stale. It can revoke every other session.
    - A person who signed up by invitation code and has no password can set a first password after a recent confirmation.
  - `account_two_step_settings` turns email two-step verification on or off. Turning it on needs a recent confirmation and a password.
    - `issue_two_step_sign_in_challenge` records an emailed code (purpose `step_up` in `auth_challenges`) after the API has verified the password.
    - `consume_two_step_sign_in_challenge` redeems it once. It refuses the code if the password changed after the code was sent.
  - `account_preferences` holds one row per person:
    - language and time zone (checked against `pg_timezone_names`);
    - date format and hour cycle;
    - four accessibility switches (reduce motion, larger text, high contrast, underline links);
    - theme and density;
    - whether appearance follows the person across devices.
    - Without a row, the defaults are returned with `stored: false`.
  - `account_closure_requests` holds at most one pending closure per account (partial unique index). A request needs a recent confirmation and schedules closure 30 days ahead. Cancelling it is recorded.
  - `set_my_personal_information` corrects the given, family and preferred name and one contact phone, and returns the changed fields.
  - `record_my_data_export` records every export.
  - Audit actions: `account.personal_information.changed`, `account.email_change.requested`, `account.email.changed`, `account.password.changed`, `auth_session.revoked` (scope `password_change`), `account.two_step.enabled`, `account.two_step.disabled`, `account.data.exported`, `account.closure.requested` and `account.closure.cancelled`.
- **API** (identity module; OpenAPI and SDK regenerated). Every `/me` response is sent `Cache-Control: no-store`.
  - `GET` and `PUT /api/v1/me/personal-information` (`getMyPersonalInformation`, `updateMyPersonalInformation`): name fields, phone, sign-in email, whether a password exists and any pending email change.
  - `POST /api/v1/me/email-change` (`requestMyEmailChange`) answers 202 and emails a code to the new address. `POST /api/v1/me/email-change/confirmation` (`confirmMyEmailChange`) applies the change and emails a notice to the old address.
    - An address in use is 409 `email_in_use`. The current address is 409 `email_unchanged`.
    - Without a recent confirmation, the request is 403 `confirmation_required`, which the web answers with the existing confirmation dialog.
  - `POST /api/v1/me/password` (`changeMyPassword`): current password, new password (at least 12 characters, not the current one) and `signOutOtherSessions` (default true). It answers with the number of sessions signed out and emails a notice.
    - Wrong current-password attempts share the sign-in rate limit, and a correct one releases it.
  - `GET` and `PUT /api/v1/me/two-step-verification` (`getMyTwoStepVerification`, `setMyTwoStepVerification`). Each change emails a notice.
  - Password sign-in (`createAuthSession`) is backward compatible. Without two-step verification nothing changes. With it, a correct password answers 401 with code `two_step_required` and a `twoStep` object (challenge id, method `email_otp`, masked destination, expiry), and no session is created.
    - The new public `POST /api/v1/auth/two-step-sessions` (`createTwoStepSession`) takes the email, challenge id and code and answers 201 with the usual session.
    - Email-code sign-in already proves the inbox, so it does not ask for a second code.
    - If two-step verification is on and email delivery is not configured, password sign-in fails closed (503). It never succeeds on the password alone.
  - `GET` and `PUT /api/v1/me/preferences` (`getMyPreferences`, `updateMyPreferences`) merge partial updates. The language is canonicalized (`en-us` becomes `en-US`), and unknown languages or time zones are 400.
    - These two operations activate the demand-driven `PLAT-05` preferences surface in `docs/api/foundation/component-registry.json`.
  - `GET /api/v1/me/data-export` (`exportMyData`) is a JSON download (`becomuna.account-export.v1`, `Content-Disposition: attachment`). It contains:
    - the account, personal information, preferences, two-step status and closure state;
    - notification quiet hours, digest and channel choices;
    - Classes and events;
    - invoices and entitlements;
    - personal activity, sessions and sign-in devices.
    - Each list is read in pages up to 5,000 rows. `complete: false` says a list was cut off.
  - `GET`, `POST` and `DELETE /api/v1/me/account-closure` (`getMyAccountClosure`, `requestMyAccountClosure`, `cancelMyAccountClosure`). `POST` answers 201 for a new request and 200 with the existing one. `DELETE` answers 404 when nothing is scheduled. The request emails a notice.
  - New account emails: "Your Becomuna two-step verification code", "Confirm your new Becomuna sign-in email" and security notices. A notice tells the person their password changed, their sign-in email changed (sent to the old address), two-step verification was turned on or off, or their account is scheduled to close.
- **Operation access**: `createTwoStepSession` is a public bootstrap operation in `scripts/operation-access.mjs`, because the person has no session until the code is redeemed.
- The unit test `native-access.test.ts` fake database now answers the two-step query as `not_required`. The API treats a missing answer as a refusal (fail closed).

## Verification

Run on local disposable PostgreSQL 18 (`postgres:18`, `BECOMUNA_DISPOSABLE=1`):

- `db:verify` (compile check) passes. So do `migrations:check` (145 migrations) and `db:apply`: `verify_schema.py` reports 477 tables, 3,912 columns, 94 partial unique indexes, 150 triggers and 38 RLS policies.
- `db:migration-equivalence`: fresh installation, historical upgrade and compiled catalog match. `db:scenarios` passes on `becomuna_test_core` (exit 0).
- New `apps/api/tests/integration/account-self-service.test.ts` drives the API over HTTP through the SDK as `becomuna_api_runtime` (135 assertions). It covers:
  - Signed out, every operation is 401. Under a delegated representation context, all 12 `/me` operations are 403 `context_required`.
  - Personal information validation, persistence and clearing the phone.
  - Preference defaults, validation, partial merge and readback.
  - Email change:
    - 403 without recent confirmation, 409 for an address in use or unchanged, and 400 for an invalid address;
    - 202 on request; a wrong code is counted;
    - the change applies, the notice goes to the old address and the code is single-use;
    - database readback, and the old email can no longer sign in.
  - Password change:
    - a wrong, short, unchanged or missing current password is 400;
    - other sessions are signed out and the notice is sent;
    - other sessions are kept when asked.
  - Two-step verification:
    - 403 without recent confirmation;
    - turning it on makes password sign-in answer 401 `two_step_required` with no session created;
    - a wrong password still answers `unauthenticated`;
    - a wrong code is 401, the right code opens a session (201) and reuse is 401;
    - email-code sign-in and another account are unaffected;
    - turning it off works.
  - Data export: headers, contents, the audit event, and no other person's data.
  - Closure:
    - 403 without recent confirmation;
    - 201, then 200 on a repeat, and the notice is sent;
    - cancel is 200, then 404, and the audit events are recorded.
  - The application role cannot read the new tables.
- It passes together with `account-security-devices`, `account-session-administration`, `session-activity-recording`, `session-security`, `site-signup`, `shcu-setup` and `reference-workflows`: 28 tests, 28 pass.
- `npm test -w @becomuna/api` passes: 356 tests. One earlier run had a single failure that did not reproduce in three later runs.
- These pass: `typecheck -w @becomuna/api`, `npm run lint` (whole repository), `build:api`, `contracts:check`, `sdk:check`, `foundation:check`, `foundation:accept`, `check-migrations` and `operation-access` script tests. Prettier passes on the changed files.

## Remaining work

- `0146` is allocated; applying it to primary needs separate owner authorization. CI has not run on this branch.
- `architecture:check` could not run here: it needs the frontend architecture baseline commit, which is missing from this shallow worktree history. The check covers web files only, and this change touches none.
- The web settings pages still need to call these operations:
  - On `two_step_required` (401 from `createAuthSession`), the sign-in page has to show a code step and call `createTwoStepSession`.
  - Preferences are stored but not yet applied to the interface.
- Account closure is a scheduled request only. No job deletes or anonymizes the account when the 30 days pass, and the person can still sign in during the grace period. The deletion and retention rules need a product decision.
- Two-step verification is email codes only, with no authenticator app, passkeys or recovery codes. Sessions it opens record method `password`.
- Changing the sign-in email applies only to accounts that sign in with a password and email. Accounts bound to an external identity provider get `no_password`.
- The contact phone is not verified, and saving it replaces the person's other phone contacts.
- The export caps each list at 5,000 rows, and media and files are not included.

## References

- [Identity and organizations](../../../product/IDENTITY-AND-ORGANIZATIONS.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Integration test](../../../../apps/api/tests/integration/account-self-service.test.ts)
- [Migration](../../../../packages/database/schema/forward/0146-account-self-service.sql)
- [API routes](../../../../apps/api/src/modules/identity/account-self-service-routes.ts)
