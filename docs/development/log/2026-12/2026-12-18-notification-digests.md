# Notification digests (0138)

WS-COMMUNICATIONS added daily and weekly summary email for activity notifications, as the owner-approved [notification channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md) describes. The product owner asked for digests on December 18. The work is migration `0138-notification-digests`. It was written as `0129` and renumbered several times as main allocated ids. Base revision: main `e8f1419` plus the 0138–0141 allocations. Its wrapper guards the `0137-calendar-event-series-edits` ledger row. It was later applied to primary on December 18 ([primary application log](2026-12-18-primary-0138-0143.md)).

## Meaningful changes

**Database** (`0138-notification-digests`).

- Three forward-owned tables, revoked from `PUBLIC` and `becomuna_app` and reached only through functions:
  - `notification_digest_schedules`: one per person, daily or weekly (weekday 1–7), a send time and an IANA time zone.
  - `notification_digests`: one per person and period end.
  - `notification_digest_items`: each delivery belongs to at most one digest.
- Notification deliveries gain a `digested` state.
- `my_notification_digest()`, `set_my_notification_digest(...)` and `clear_my_notification_digest()` act for the verified actor only. They refuse a weekly schedule without a weekday, a daily schedule with one, and unknown time zones.
- `claim_notification_delivery` keeps the 0126 rules and also leaves activity email unclaimed while its person has a summary chosen. Clearing the schedule releases that email to the normal path.
- Worker functions:
  - `assemble_notification_digests` gathers held activity email up to each person's latest scheduled time into one digest. It starts only with the first scheduled time after the schedule was saved, and it never builds an empty digest.
  - `claim_notification_digest` respects quiet hours.
  - `begin_notification_digest` fixes the content on the first attempt: unread, titled and still-wanted items, at most 20 titles plus a remaining count. Retries reuse that content. A summary with nothing to send, or no destination, is suppressed.
  - Outcome and receipt functions follow the notification email contract: lease, `unconfirmed` before content, retry up to 4 attempts or 20 hours, and idempotent receipts.
- `notification_email_destination` also refuses an address after a summary bounce or complaint.

**Worker.** `communications-dispatch` assembles digests after the notification pass and sends them through the same provider dispatch loop. Its output gains `digestsAssembled` and `digests`. Summary receipts go through the existing receipt route.

**API.** `GET`, `PUT` and `DELETE /api/v1/me/notification-digest` (`getMyNotificationDigest`, `setMyNotificationDigest`, `clearMyNotificationDigest`) are in the communications module and run in the common protected transaction. They read the setting back before answering, and invalid input is 400. The OpenAPI contract and SDK types are regenerated, and the operations are added to the PLAT-01 activation.

**Web.** The notification settings page has an Email summary panel above quiet hours. It is built from Brentwood `Select`, `Field`, `Input` and `TimeZoneField`, and its form logic is in `apps/web/src/lib/notification-digest.ts`.

**Browser regression.** The learner journey chooses a weekly summary on Friday at 17:30, saves it, reloads and checks the readback.

## Verification

All of the following ran on local disposable PostgreSQL 16 at this revision:

- `migrations:check`, `db:verify` (model `746a99e08cb8`), `db:apply`, `db:migration-equivalence` and `db:scenarios` passed. The scenarios include the new `notification_digests.sql`, which covers:
  - schedule boundaries and invalid schedules;
  - actor isolation;
  - receipts still sent alone;
  - no digest before the first scheduled time;
  - one digest assembled, with a later item waiting and read items left out;
  - the lease;
  - a retry keeping its content;
  - the accepted outcome;
  - a bounce refusing the address;
  - clearing releasing held email;
  - worker-only privileges.
- `reference-workflows` and `communications-journeys` passed (19 of 19). The journey runs a held grade notification through assembly, dispatch and outcome with the controlled provider.
- Unit tests passed: API 336, SDK 71 and web 239.
- `lint`, `typecheck`, `contracts:check`, `sdk:check`, `foundation:check` and `brentwood:check` passed.
- The production web build, `release:artifact:check` and the browser regression passed: 10 personas, 51 destinations, 167 persona-route checks.

## Remaining work

- Applied to primary on December 18 on the product owner's authorization ([primary application log](2026-12-18-primary-0138-0143.md)). Release the API to use it.
- Schedule the dispatch worker in the deployed runtime, which digests depend on.
- Campaign quiet hours and one-click unsubscribe followed in `0139` ([log](2026-12-18-notification-delivery-controls.md)); push and escalation are `0141`.

The verification above ran when this work was numbered `0134`, on `c66cc14` (both canonical CI jobs passed there). It was renumbered twice as main took `0134` (curriculum supplier payouts) and `0135`–`0137` (calendar), rebuilt on main `e8f1419` as `0138`, guarding `0137-calendar-event-series-edits`, with its classifier changes rebased onto the calendar versions, and checked again with `migrations:check`, `db:verify`, `db:scenarios` and the affected integration tests before landing.

## References

- [Notification channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md)
- [WS-COMMUNICATIONS](../../work/COMMUNICATIONS.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
