# Account security: devices, "This wasn't me", organization security history, workspace activity

Date: 2026-12-18. Product-owner directed ("do 1,2,3,7" of the session security recommendations). Work record: `WS-SESSION-SECURITY` in STATE.json; capability `CAP-018`.

Status: **implemented and verified on disposable databases as migration `0135-account-security-devices`. Not yet allocated on main, not on primary.** The id is provisional: earlier workstreams have queued claims for the next ids, so it takes the next free id once those land. It was written as `0134` and renumbered when main allocated `0134` to curriculum supplier payouts.

## Meaningful changes

- **Migration `0135-account-security-devices`**:
  - **Session-to-device links.** `auth_session_devices` links each sign-in to the device it came from. `record_sign_in_device` now writes the link and an `account.sign_in.new_device` audit row for each alert. A trigger, `remove_sign_in_device_links`, removes a device's links whenever the device is removed (forgotten, reported, pruned or anonymized).
  - **Device names.** `account_sign_in_devices.label` is the person's own name for a device, 1–60 characters, and is never derived from the browser.
  - **Device commands.**
    - `list_my_sign_in_devices` returns each device with its last use, its active sign-in count and whether it is this device.
    - `rename_my_sign_in_device` sets or clears the name.
    - `forget_my_sign_in_device` needs a recent confirmation and refuses the calling device. It signs out the device's sessions, forgets the device and audits both.
  - **"This wasn't me".** `report_unrecognized_sign_in` needs a recent confirmation, and refuses the calling sign-in, a sign-in on the calling device and another person's sign-in. It signs out the reported sign-in and every other sign-in on its device, forgets the device (so the next sign-in from it alerts again), marks the alert read and writes an `account.sign_in.reported_unrecognized` audit row.
  - **Organization security history.**
    - `sign_out_organization_person` also writes one `organization.person.signed_out` summary row with the count.
    - `list_organization_security_events` needs `manage_organization` and returns, newest first with an event-id cursor: idle limit changes, administrator sign-outs, and the new-device, reported and forgotten-device events of people the caller manages there (the rule administrator sign-out uses). It returns only names, times and counts.
  - **Workspace page activity.** 45 workspace page identifiers join `product_activity_identifiers` as page views. Restricted surfaces (grades, attendance, support, billing, person records) and public pages stay unregistered. Collection is still only in the person's own self context, with 90-day retention and self-only readback.
- **API** (OpenAPI and SDK regenerated):
  - `GET /api/v1/auth/devices`, `PATCH` and `DELETE /api/v1/auth/devices/:deviceId`
  - `POST /api/v1/auth/sessions/:sessionId/report-unrecognized`
  - `GET /api/v1/organizations/:organizationId/security-events`
  - The activity allowlist includes the workspace pages.
- **Web**:
  - **Sign-in alert.** It links to Settings > Sign-in & security with the sign-in to review. **Was this you?** offers **This wasn't me** (confirm it is you, then sign out and forget that device) or **It was me**.
  - **Your devices** panel in Sign-in & security: rename, and forget with confirmation.
  - **Security history** panel in organization settings.
  - **Workspace pages.** These are collected by route identity. The long launch page identifier is shortened to `organizations.by-organization-id.sites.by-site-id.launches.by-launch-id` to fit the 96-character limit.
- **Coverage checks**: the API and web registry tests now read every forward artifact's identifier seed, not only 0128's.

## Verification

All checks ran on local disposable PostgreSQL 16 with `BECOMUNA_DISPOSABLE=1`.

- `compile_schema.py --check` passes.
- `verify_schema.py` passes: 461 tables, 92 partial uniques, 149 triggers.
- `db:migration-equivalence` passes: the fresh installation, the historical upgrade through `0135` and the compiled catalog match.
- The new integration test `apps/api/tests/integration/account-security-devices.test.ts` checks the following under the restricted application role:
  - device links and listing;
  - naming, and refusing another person's device;
  - the link table is closed to the application role;
  - the report's confirmation, current-sign-in, same-device and other-person refusals;
  - a report signs out both phone sessions, leaves the laptop and other people alone, marks the alert read, and the phone alerts again later;
  - forgetting a device, and refusing the current device;
  - administrator sign-out and its summary row;
  - the full organization history, its cursor pages, and refusing a non-administrator;
  - workspace page views are accepted, while restricted surfaces and workspace actions are refused;
  - links are removed on anonymization.
- `session-security.test.ts` still passes.
- The unit tests pass: API 335, web 236, SDK 71.
- Typecheck and lint pass.

## Remaining work

- Allocate the migration id on main after the queued claims, renumbering if needed, then land it through a `verify/` branch.
- The browser regression was not run, at the owner's direction.
- Applying it to primary needs separate owner authorization. The API release must come first, because `sign_out_organization_person` and `record_sign_in_device` change behavior; they only add rows.
- Workspace actions (beyond page views) are not registered yet; each needs a registry row and a tagged control.

## References

- [Session security follow-ups (0128)](2026-12-18-session-security-follow-ups.md)
- [Work specification](../../work/SESSION-SECURITY.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
