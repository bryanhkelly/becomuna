# Notification preferences by category and channel

## Meaningful changes

WS-COMMUNICATIONS milestone 5 (preferences part), committed directly on main at the owner's direction.

- `packages/sdk/src/notifications.ts` maps each notification category with registered producers to the `communication_preferences` purpose that holds its email choice:
  - Learning → `learning`
  - Communications → `communications`
  - Schedule → `conference`. This is the purpose the existing conference booking email already reads.
  - `marketingEmailPurpose` is `marketing`, the purpose campaign eligibility already reads.
  - `producedNotificationCategories()` lists the categories in use.
- `apps/web/src/components/notification-preferences.tsx` adds a Notification preferences panel at `/me/settings/notifications`, using Brentwood `NotificationPreferenceFields`:
  - One row per produced category. "In the app" is mandatory; "Email" is a choice.
  - A separate "News and offers" email row. The panel says organizations also need marketing consent.
  - A change saves through the existing `PUT /api/v1/me/channel-choices`. It reuses the saved row's id when the purpose already has one, because `set_channel_choice` rejects a second row for the same channel and purpose. A category with no row is treated as email off.
- `account-channel-choices.tsx` keeps the list of saved choices as "Saved choices". Its free-text channel and purpose form is removed, because it could create purposes nothing reads.
- `scripts/web-browser-regression.mjs` now turns on Learning email, waits for the `PUT`, then reloads and checks the saved `learning` / `opted_in` row and the checked box. The source test in `apps/web/tests/authentication-foundation.test.ts` follows the new component.

No migration, API or contract change.

## Verification

- SDK notification tests: 9 pass. A new one checks that every produced category has a unique email purpose.
- Web source tests: `authentication-foundation` and `institutional-administration`, 9 pass.
- Web typecheck, ESLint and Prettier pass. The browser regression file passes a syntax check; it was not run in this session.

## Remaining work

- Email for `learning` and `communications` takes effect only once notification email delivery exists (milestone 5). Until then those choices are stored but not read. Conference and marketing choices take effect now.
- Quiet hours, digests and per-organization overrides are not modeled.

## References

- [WS-COMMUNICATIONS](../../work/COMMUNICATIONS.md)
- [Grade notifications](2026-12-17-grade-notifications.md)
