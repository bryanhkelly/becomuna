# Migration allocation — notification feed (0099)

**Status:** Reserved by owner approval on December 17, 2026. Not in `manifest.json`. Renumbered from `0098` to `0099` on the same day, when main registered `0097-session-plan-facilitators` and moved the LiveKit reservation to `0098`; the owner's instruction was to follow LiveKit. `0098` stays reserved for LiveKit realtime persistence ([#212](https://github.com/bryanhkelly/becomuna/issues/212)).

| Field                | Value                                                                                               |
| -------------------- | --------------------------------------------------------------------------------------------------- |
| Migration id         | `0099`                                                                                              |
| Proposed version     | `0099-notification-feed`                                                                            |
| Owner                | [WS-COMMUNICATIONS](../../../../docs/development/work/COMMUNICATIONS.md)                            |
| Prerequisite ledger  | The `0098` LiveKit migration, once it is on main with its final name and checksums                  |
| Candidates           | [`notification-feed.sql`](../candidates/notification-feed.sql), [`achievement-notifications.sql`](../candidates/achievement-notifications.sql), [`notification-producers.sql`](../candidates/notification-producers.sql) |

## Scope

Two read-only `becomuna_auth` functions, executable by `becomuna_app` and not by `PUBLIC`:

- `my_notification_feed(limit, before, unread_only)`: the actor's notifications, newest first by `created_at` then `id`. The cursor is the last notification id of the previous page and must belong to the actor. `my_notifications` orders by id, and producers derive ids from message ids and digests, so its first page does not hold the newest notifications.
- `my_unread_notification_count()`: the actor's unread count, for the product shell's notification link.

Producers (December 17 scope extension within the same reservation):

- `achievement-notifications.sql`: report card publication and correction, and credential issue, reissue and revocation, for the learner and guardians with `academic_records` or `credentials` authority.
- `notification-producers.sql`: an unexcused daily absence for guardians with `attendance` authority, archived when a later current record for that enrollment and day is not an absence; and an enrollment outcome (`active`, `withdrawn`, `transferred`, `completed` or `cancelled`) for the learner and guardians with `enrollment` authority. Guardian recipients use `notification_guardians`, which applies the same rule as the family reads.
- `notification-producers.sql` also: a grade release for the learner and for guardians who can read that class's grades. It fires when an evaluation revision is first released (`release_grade` sets `released_at`). The event is `corrected` when it supersedes an earlier released revision, which archives that recipient's still-open notices for the evaluation; `feedback` for a feedback-only revision; otherwise `released`. Grade recipients are guardians with `gradebook` authority and a guardian role (`notification_guardians`), plus guardians holding an existing guardian-basis `read_gradebook` grant (`notification_gradebook_guardians`).
- `guardian-gradebook-access.sql` (owner decision, December 17): `gradebook` guardian authority is enough to read a learner's released grades. It adds `can_guardian_read_gradebook`, the same rule as the report card and credential family reads, as one more branch of `authorized_class_gradebook`'s access check. The signature, columns, ordering and paging are unchanged, and so is the shared `effective_grant` rule. It must follow `notification-producers.sql` in the 0099 artifact because it calls `notification_guardians`.
- `notification-email-delivery.sql`: email for notifications people opt into, through the existing communications worker.
  - It widens `notification_deliveries.state` to the campaign lifecycle: `accepted`, `unconfirmed`, `bounced` and `complained` are added. **This also changes the logical model** at registration, as 0030 did for `campaign_deliveries`.
  - An `AFTER INSERT` trigger on `notifications` queues one email when the person opted into the category's purpose. It is recorded as `suppressed` when they have no usable verified address. Conference bookings keep their own 0012 enqueue.
  - `claim_`, `begin_`, `record_..._outcome` and `record_..._receipt` mirror the 0030, 0031 and 0035 campaign functions for `notification_delivery`. Begin rechecks the archive state, the preference and the address at send time.
  - Titles come from `notification_email_title`, which the SDK test keeps equal to `notificationTitle`.

Every payload kind, source and event is registered in `packages/sdk/src/notifications.ts`. The SDK test fails on any producer that is not registered.

No table, constraint or index changes, so the logical model digest is unchanged.

Guardian scopes: migration `0057-report-cards-credentials` already lets `establish_guardian_authority` grant `academic_records` and `credentials`, and the API guardian scope schema accepts both, so guardians with those scopes receive academic notifications. Organization administrators grant it in the web app from the "Grant guardian authority" panel on the organization people page.

## Registration, once 0098 is on main

1. Make `forward/0099-notification-feed.sql` from the candidates, in this order: `notification-feed.sql`, `achievement-notifications.sql`, `notification-producers.sql`, `guardian-gradebook-access.sql`, `notification-email-delivery.sql`. Update the `notification_deliveries` state constraint in `logical-model.json`. Add the wrapper `migrations/0099-notification-feed.sql`, requiring the frozen `0098` ledger row. Add the manifest entry, then run `compile_schema.py --write` and `db:verify`.
2. Add `state=unread` to `listMyNotifications`, call `my_notification_feed`, add `GET /api/v1/me/notifications/summary` (`getMyNotificationSummary`), list it on PLAT-01 in the component registry, and regenerate OpenAPI and the SDK.
3. In the web app, give the shell notification link its `unread` count, filter unread on the server, and remove the within-page sort.
4. No primary application without separate owner authorization.
