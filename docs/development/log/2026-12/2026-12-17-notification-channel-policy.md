# Notification channel policy (0122)

The product owner approved the [notification channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md) and directed its implementation ("i approve. begin implementation"). WS-COMMUNICATIONS added migration `0122-notification-channel-policy` on main. It was written as `0119` and renumbered after main allocated `0119` to `0121`. Base revision: `248a472`. Its wrapper guards the `0121-commerce-seller-payouts` ledger row. It is not applied to primary.

## Meaningful changes

**Standard.** Every notification type has one message class (`security`, `emergency`, `transactional`, `action_required`, `activity`), and the class decides channels and defaults. Marketing stays a separate campaign consent.

**SDK** (`packages/sdk/src/notifications.ts`).

- `notificationClasses`, `notificationChannelPolicy` and `marketingChannelPolicy` hold the channel matrix.
- Each notification type now has a `messageClass` instead of a `priority`. `notificationClass(subject)` applies the missing-work override, and `notificationPriority` now derives from the class. Calendar reminders now show as action required.
- `notificationPreferenceGroups()` derives the preference rows; `alertEmailPurpose` is `alerts`.

**Database** (`0122-notification-channel-policy`).

- `notification_class(kind, payload)` mirrors the SDK. An unregistered payload has no class and is never emailed.
- `notification_email_wanted(person, kind, payload)`:
  - `security`, `emergency` and `transactional`: always;
  - `action_required`: unless the `alerts` choice is `opted_out`;
  - `activity`: only when the category choice is `opted_in`.
- The email enqueue uses it.
- The claim holds activity email for ten minutes.
- `begin_notification_delivery` suppresses:
  - dismissed notifications, except security and emergency;
  - read action-required and activity notifications, with reason `read_in_app`.

  It also returns `message_class`, and the preference row label in `category`, which is null when the email cannot be turned off.

- The conference booking email (as 0120 left it) no longer needs an email choice. Organization consent, a verified address and suppression still apply.
- It builds on `0120-calendar-invitations-and-schedule-email`. The one-hour calendar reminder stays in-app only. The `schedule` email choices that 0120 made opt-out move to the `alerts` choice, because calendar changes and reminders are `action_required`. The calendar scenario now checks the `alerts` choice.
- The SDK's `defaultOnEmailPurposes` from 0120 is removed; `notificationChannelPolicy` replaces it.

**Worker.** The notification email footer names the preference that turned the email on. Otherwise it says the email is about the person's account, a transaction or an official record and cannot be turned off.

**Web.** The account notification preferences use the existing Brentwood `NotificationPreferenceFields`, now with one row per class: Needs your attention, Learning updates, Messages, and Receipts, confirmations and records, plus the existing News and offers row. Channels that are always on are shown locked. The rows come from `apps/web/src/lib/notification-preference-rows.ts`.

## Behaviour changes for existing people

- Transactional notifications are now emailed without an email choice: purchases, refunds, enrollment changes, excuse decisions, notice acknowledgements, report cards, credentials and conference bookings.
- Action-required notifications are emailed unless the person turns "Needs your attention" email off: absences, missing work, calendar changes and reminders.
- Calendar email follows "Needs your attention" (`alerts`) instead of the Schedule (`schedule`) choice; saved Schedule choices carry over.
- A saved `learning` or `communications` choice still governs grade and message email.

## Verification

All of the following ran on local disposable PostgreSQL 16:

- `db:verify` passed (model `f79e78e2ab7f`).
- `db:apply` passed.
- `db:migration-equivalence` passed.
- `db:scenarios` passed, including the new `notification_channel_policy.sql`. It covers:
  - receipts emailed without a choice;
  - activity email needing a choice;
  - the alerts default and its opt-out;
  - the ten-minute claim wait;
  - a dismissed alert suppressed;
  - an activity email read in the app skipped with `read_in_app`;
  - an unread one sent with its preference label;
  - worker-only privileges.
- SDK notification tests: 15 passed. They include agreement between the SQL class function and the SDK, the policy invariants and the preference rows.
- Web unit tests: 210 passed, plus 2 new preference-row tests.
- API unit tests: 332 passed.
- Integration tests: `communications-journeys` 1 of 1 and `reference-workflows` 17 of 17 passed.
- API and web typecheck, ESLint on changed files, `contracts:check`, `sdk:check` and `brentwood:check` passed.

## Remaining work

- Push is not built. The policy fixes its rules ahead of web push.
- Quiet hours, digests, escalation and `List-Unsubscribe` on optional notification email are not built.
- No security or emergency producers exist yet.
- Separate sending subdomains need the owner's DNS and Resend access.
- Applying `0122` to primary needs separate owner authorization.

## References

- [Notification channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md)
- [WS-COMMUNICATIONS](../../work/COMMUNICATIONS.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
