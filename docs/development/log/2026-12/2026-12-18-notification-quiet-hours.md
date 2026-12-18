# Notification quiet hours (0126)

WS-COMMUNICATIONS added quiet hours from the owner-approved [notification channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md), whose channel matrix already said which classes respect them. The work is migration `0126-notification-quiet-hours` on main. It was written as `0124` and renumbered twice after main allocated `0124-organization-person-record` and `0125-commerce-dispute-aware-payouts`. Base revision: `bb563ff`. Its wrapper guards the `0125-commerce-dispute-aware-payouts` ledger row. It was later applied to primary (see Primary state).

## Meaningful changes

**Database** (`0126-notification-quiet-hours`).

- A forward-owned `notification_quiet_hours` table holds one row per person: start, end and an IANA time zone. Start and end must differ; a window may cross midnight. The table is revoked from `PUBLIC` and `becomuna_app` and is reached only through functions.
- `becomuna_auth.in_quiet_hours(person, at)` answers in the person's own time zone. Only the worker path uses it.
- `my_notification_quiet_hours()`, `set_my_notification_quiet_hours(starts, ends, time_zone)` and `clear_my_notification_quiet_hours()` act for the verified actor only. Saving refuses a missing actor (42501), equal times and unknown time zones (22023), and replaces an earlier setting. Times are stored to the minute.
- `claim_notification_delivery` keeps the 0122 rules and also leaves a notification email unclaimed while its person is in quiet hours, unless the class is `security` or `emergency`. The email stays queued and is claimed once the window ends. Nothing is suppressed or dropped.

**API.** `GET`, `PUT` and `DELETE /api/v1/me/notification-quiet-hours` (`getMyNotificationQuietHours`, `setMyNotificationQuietHours`, `clearMyNotificationQuietHours`). They are in the communications module, run in the common protected transaction, and read the setting back before answering. Invalid input is 400. The OpenAPI contract and SDK types are regenerated, and the operations are added to the PLAT-01 activation.

**Web.** The notification settings page has a Quiet hours panel under the preferences, built from Brentwood `Switch`, `Field`, `Input` and `TimeZoneField`. A new setting starts at 21:00 to 07:00 in the viewer's time zone. The form logic is in `apps/web/src/lib/notification-quiet-hours.ts`.

**Browser regression.** The learner journey now turns quiet hours on, saves them, reloads and checks the readback on the notification settings page.

## Verification

All of the following ran on local disposable PostgreSQL 16:

- `db:verify` passed (model `d1abcf81c1e3`).
- `db:migration-equivalence` passed.
- `db:scenarios` passed, including the new `notification_quiet_hours.sql`. It covers:
  - invalid time zones and equal times refused;
  - a window around the current time;
  - replacement on a second save;
  - one person unable to read another's setting;
  - a receipt queued but not claimed during quiet hours, then claimed once they are cleared;
  - worker-only privileges.
- `reference-workflows` 17 of 17 passed. The notification workflow sets quiet hours, reads them back over HTTP and in SQL, checks a refused time zone and equal times (400), checks another persona sees none, and clears them.
- API unit tests 333, SDK tests 71 and web unit tests 219 passed, including 3 new quiet-hours form tests.
- `lint`, `typecheck`, `contracts:check`, `sdk:check`, `foundation:check` and `brentwood:check` passed.
- The production web build, `release:artifact:check` and the browser regression (`npm run test:browser`) passed on a freshly migrated and seeded database: 10 personas, 51 destinations, 167 persona-route checks. The saved quiet hours were read back from `notification_quiet_hours` afterwards.

## Primary state

A read-only check of `becomuna_v1` on December 18, after this commit was on main (`108e1a6`), found:

- `0126-notification-quiet-hours` recorded at 05:07:24 UTC by another session. This session did not apply it. Its ledger model and schema digests (`d1abcf81c1e3…`, `6f0248f2f73b…`) equal the manifest.
- Every ledger row from `0112` to `0128` equal to the manifest's `schemaSha256`.
- The `notification_quiet_hours` table present and empty, and not readable by `becomuna_app`.
- The read, save and clear functions executable by `becomuna_app`. `in_quiet_hours`, `claim_notification_delivery` and `begin_notification_delivery` not executable by it.
- `claim_notification_delivery` calling `in_quiet_hours`.
- No notifications, notification deliveries or email choices yet, so the email path has not run on primary with real data.
- No invalid indexes, unvalidated constraints, idle transactions or waiting locks.

## Remaining work

- Campaign email is not held by quiet hours.
- Push, digests, escalation and `List-Unsubscribe` on optional notification email are not built.

## References

- [Notification channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md)
- [WS-COMMUNICATIONS](../../work/COMMUNICATIONS.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
