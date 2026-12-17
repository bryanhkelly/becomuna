# Migration allocation — notification feed (0106)

**Status:** Registered on main on December 17, 2026, by owner direction, as `0106-notification-feed` after `0105-public-organization-events`, without activating LiveKit. Not applied to primary. The id was reserved earlier the same day and renumbered from `0098` when main registered `0097-session-plan-facilitators`. LiveKit remains pending its next contiguous allocation ([#212](https://github.com/bryanhkelly/becomuna/issues/212)).

| Field                | Value                                                                                               |
| -------------------- | --------------------------------------------------------------------------------------------------- |
| Migration id         | `0106`                                                                                              |
| Version              | `0106-notification-feed`                                                                            |
| Owner                | [WS-COMMUNICATIONS](../../../../docs/development/work/COMMUNICATIONS.md)                            |
| Predecessor ledger   | `0105-public-organization-events`                                                                   |
| Artifact             | [`forward/0106-notification-feed.sql`](../forward/0106-notification-feed.sql), wrapper [`migrations/0106-notification-feed.sql`](../migrations/0106-notification-feed.sql) |

## Scope

Two read-only `becomuna_auth` functions, executable by `becomuna_app` and not by `PUBLIC`:

- `my_notification_feed(limit, before, unread_only)`: the actor's notifications, newest first by `created_at` then `id`. The cursor is the last notification id of the previous page and must belong to the actor. `my_notifications` orders by id, and producers derive ids from message ids and digests, so its first page does not hold the newest notifications.
- `my_unread_notification_count()`: the actor's unread count, for the product shell's notification link.

Producers (December 17 scope extension within the same reservation). The artifact keeps the original candidate files as numbered sections:

- `achievement-notifications.sql`: report card publication and correction, and credential issue, reissue and revocation, for the learner and guardians with `academic_records` or `credentials` authority.
- `notification-producers.sql`: an unexcused daily absence for guardians with `attendance` authority, archived when a later current record for that enrollment and day is not an absence; and an enrollment outcome (`active`, `withdrawn`, `transferred`, `completed` or `cancelled`) for the learner and guardians with `enrollment` authority. Guardian recipients use `notification_guardians`, which applies the same rule as the family reads.
- `notification-producers.sql` also: a grade release for the learner and for guardians who can read that class's grades. It fires when an evaluation revision is first released (`release_grade` sets `released_at`). The event is `corrected` when it supersedes an earlier released revision, which archives that recipient's still-open notices for the evaluation; `feedback` for a feedback-only revision; otherwise `released`. Grade recipients are guardians with `gradebook` authority and a guardian role (`notification_guardians`), plus guardians holding an existing guardian-basis `read_gradebook` grant (`notification_gradebook_guardians`).
- `guardian-gradebook-access.sql` (owner decision, December 17): `gradebook` guardian authority is enough to read a learner's released grades. It adds `can_guardian_read_gradebook`, the same rule as the report card and credential family reads, as one more branch of `authorized_class_gradebook`'s access check. The signature, columns, ordering and paging are unchanged, and so is the shared `effective_grant` rule. It follows the producers section in the artifact because it calls `notification_guardians`.
- `notification-email-delivery.sql`: email for notifications people opt into, through the existing communications worker.
  - It widens `notification_deliveries.state` to the campaign lifecycle: `accepted`, `unconfirmed`, `bounced` and `complained` are added. **This also changes the logical model** at registration, as 0030 did for `campaign_deliveries`.
  - An `AFTER INSERT` trigger on `notifications` queues one email when the person opted into the category's purpose. It is recorded as `suppressed` when they have no usable verified address. Conference bookings keep their own 0012 enqueue.
  - `claim_`, `begin_`, `record_..._outcome` and `record_..._receipt` mirror the 0030, 0031 and 0035 campaign functions for `notification_delivery`. Begin rechecks the archive state, the preference and the address at send time.
  - Titles come from `notification_email_title`, which the SDK test keeps equal to `notificationTitle`.

Every payload kind, source and event is registered in `packages/sdk/src/notifications.ts`. The SDK test fails on any producer that is not registered.

The only model change is the wider `notification_deliveries.state` constraint, so the logical model digest changed at registration. The artifact also adds the partial index `notification_dispatch_event_lookup` on `domain_events`, listed in `verify_schema.py` beside the 0030 campaign index, and six triggers, listed in its expected triggers.

Guardian scopes: migration `0057-report-cards-credentials` already lets `establish_guardian_authority` grant `academic_records` and `credentials`, and the API guardian scope schema accepts both, so guardians with those scopes receive academic notifications. Organization administrators grant it in the web app from the "Grant guardian authority" panel on the organization people page.

## Registration

Done on December 17, 2026:

1. `forward/0106-notification-feed.sql` holds the five candidates in order: feed, achievement producers, record producers, guardian gradebook access, notification email. The candidates were removed. The `notification_deliveries` state constraint in `logical-model.json` lists the campaign states in campaign order. The wrapper requires the `0105-public-organization-events` ledger row. The manifest entry follows `0105`.
2. `compile_schema.py --write`, `db:verify`, `db:apply`, `db:scenarios` and `db:migration-equivalence` passed on a disposable local PostgreSQL 16 cluster; CI runs PostgreSQL 18.

Consumers (December 17, after the owner-authorized primary application of 0098-0106):

1. Done. `listMyNotifications` calls `my_notification_feed` and accepts `state=unread`. `GET /api/v1/me/notifications/summary` (`getMyNotificationSummary`) returns `my_unread_notification_count()`. Both are listed on PLAT-01; OpenAPI and the SDK were regenerated. API-E2E-06 in `reference-workflows.test.ts` reads the summary and the unread feed before and after marking a notification read, against the actor's persisted unread count, and confirms other actors' unread feeds exclude it.
2. Done. The shell notification link shows the summary's `unread` count, the notifications page filters unread on the server, and the within-page sort is gone.

`my_notifications` remains for existing callers; the API no longer uses it.
