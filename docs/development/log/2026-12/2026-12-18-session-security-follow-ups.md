# Session security follow-ups: sign-in alerts, step-up confirmation, admin sign-out, idle policy

Date: 2026-12-18. Product-owner directed ("implement all of your recommendations") after the session management closeout ([log](2026-12-17-session-management-closeout.md)). Work record: `WS-SESSION-SECURITY` in STATE.json.

Status: **on main as migration `0128-session-security`, applied to primary at 2026-12-18 05:19 UTC by another session; its ledger checksums match the manifest.** The owner placed it at `0126` and directed waiting for `0124` and `0125`. While it waited, main allocated `0126-notification-quiet-hours` and `0127-calendar-sources-and-feeds`, so it landed at the next contiguous id, guarding the `0127` ledger row.

## Meaningful changes

- **Migration `0128-session-security`**: the forward artifact plus a wrapper. It is verified on disposable PostgreSQL 16 through the full migration chain.
  - **Activity identifier registry.** `product_activity_identifiers` replaces the table check on `product_activity_events`. The trigger `require_registered_product_activity` refuses identifiers that are not registered.
  - **Daily retention.** A NOLOGIN role, `becomuna_activity_maintenance`, may only call `prune_expired_product_activity` and the new `prune_stale_sign_in_devices`, which removes devices unseen for 365 days.
  - **New-device alerts.**
    - `account_sign_in_devices` stores each device marker only as a hash.
    - At sign-in, `record_sign_in_device` learns an account's first device silently, does not alert for a known device, and otherwise writes one `account.sign_in.new_device` notification.
  - **Administrator sign-out.**
    - `sign_out_organization_person` uses the same authorization as organization access suspension and refuses the administrator's own account.
    - It revokes every session of the person, audits each one, and notifies the person (`account.sessions.revoked_by_administrator`).
  - **Security notification class.** Both events are added to the 0122 `notification_class` as `security`, so they are always emailed, even after being read or dismissed. Their titles are added to the 0120 title function. Because 0122 owns opt-in, purpose and delivery, those functions are not replaced.
  - **Step-up confirmation.**
    - `auth_session_confirmations` holds the confirmation itself; `confirm_current_session` (password or emailed code) and `current_session_confirmation` record and read it.
    - `revoke_other_account_sessions` and `erase_my_product_activity` now raise `recent confirmation required`, unless the sign-in or a confirmation happened in the last 10 minutes.
  - **Organization idle limit.**
    - `organization_session_policies` (5–1440 minutes) is read and written with `organization_session_policy` and `set_organization_session_policy`; writes are audited.
    - `session_status` and `current_session_idle_state` apply the strictest limit across a person's organizations to sessions on unmanaged devices. Site-managed devices keep their own limit.
  - **Readback.**
    - `list_my_session_activity` returns the activity for one of the person's own sessions.
    - `export_my_product_activity` returns up to 20,000 rows and writes a `product_activity.exported` audit row.
  - **Anonymization.** The trigger `erase_anonymized_person_activity` deletes the person's activity and sign-in devices.
- **API**:
  - The `x-becomuna-device` sign-in header is redacted from logs.
  - Confirmation routes:
    - `GET` and `POST /api/v1/auth/sessions/current/confirmation`
    - `POST /api/v1/auth/sessions/current/confirmation-codes`
  - A 403 `confirmation_required` error code, which is also added to the SDK.
  - `GET /api/v1/auth/sessions/:sessionId/activity`
  - `GET /api/v1/me/activity-events/export`
  - `POST /api/v1/organizations/:organizationId/accounts/:personId/sign-out`
  - `GET` and `PUT /api/v1/organizations/:organizationId/session-policy`
  - A maintenance worker, `apps/api/src/activity-maintenance.ts` (`npm run activity:maintain -w @becomuna/api`). Its login role is created by the operator, in the same way as the file maintenance worker.
  - The OpenAPI contract and SDK are regenerated.
- **SDK**: the notification types `account_new_sign_in` and `account_signed_out_by_administrator`, both in the `security` class. Settings shows their "Security and account" row as always emailed.
- **Web**:
  - A random device marker is sent on sign-in.
  - A Brentwood `ReauthenticationDialog` (password, or an emailed code for accounts without a password) appears before "sign out all others" and before clearing activity.
  - Settings > Sign-in & security shows "Recent activity by sign-in".
  - My Activity has **Download my activity**.
  - People and access has **Sign out everywhere**.
  - Organization settings has a **Sign-in security** idle-limit panel.
  - The new security notices appear in the notification feed.
  - Personal page controls are tagged from one registry (`apps/web/src/lib/activity-registry.ts`).
- **Coverage checks**: the API allowlist, the web registry, the database seed and every `data-activity-action` tag must agree. The checks are in `apps/api/tests/product-activity-contracts.test.ts` and `apps/web/tests/activity-registry.test.ts`.
- **CI**: runs on `main` are no longer cancelled by a newer push, so every main revision gets a result.

## Verification

All checks ran on local disposable PostgreSQL 16 with `BECOMUNA_DISPOSABLE=1`.

- `db:migrate` on a fresh database applies the whole chain through `0128-session-security`.
- Primary `becomuna_v1` (read-only check, 2026-12-18): the ledger records 128 versions through `0128-session-security`, with model `c68ef7a9f11e` and schema `3a61bafe847c` checksums matching the manifest. The four new tables, both triggers, the seven new functions, the `becomuna_activity_maintenance` role and 18 activity identifiers are present, and `notification_class` returns `security` for new-device alerts.
- `compile_schema.py --check` passes. `verify_schema.py` and `db:migration-equivalence` fail on main itself before this work: the compiled schema creates the `calendar_feeds_one_active` index before 0127 creates `calendar_feeds`. The new integration test was therefore also run against a database built from the full migration chain, and passed.
- The unit tests pass: API 334, web 221, SDK 71.
- Lint, format and typecheck pass.
- The new integration test, `apps/api/tests/integration/session-security.test.ts`, checks the following under the restricted application role:
  - new-device alerts: the first device is silent and a known device does not alert;
  - the security class and title, and that the email is wanted even when alerts are turned off;
  - the device registry is closed to the application role;
  - the confirmation requirement on both sensitive commands, and confirming;
  - the registry trigger;
  - per-session readback, the export and its audit row;
  - the organization idle-limit lookup;
  - erasure on anonymization.
- The existing integration tests `account-session-administration`, `session-activity-recording` and `product-activity-round-trip` still pass.

## Remaining work

- Compiled-schema apply and the equivalence check are blocked by the 0127 `calendar_feeds` ordering defect on main (WS-CALENDAR). Once it is fixed, rerun them and the restricted-role integration tests from the compiled schema.
- The browser regression was not run, at the owner's direction.
- The integration test does not cover administrator sign-out or setting the organization policy. Both need a resolved organization workspace fixture.
- Neither the migration nor the maintenance schedule is applied anywhere outside disposable databases:
  - The daily job needs an operator-created `becomuna_activity_maintenance_runtime` login and a scheduler, and the deployed API release is pending.

## References

- Work specification: [SESSION-SECURITY.md](../../work/SESSION-SECURITY.md)
- Previous slice: [session management closeout](2026-12-17-session-management-closeout.md)
- [Notification channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- Capability `CAP-018` in the [capability registry](../../../capabilities/registry.csv)
