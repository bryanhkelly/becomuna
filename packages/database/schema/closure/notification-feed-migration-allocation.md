# Migration allocation — notification feed (0098)

**Status:** Reserved by owner approval on December 17, 2026. Not in `manifest.json`. `0097` stays reserved for LiveKit realtime persistence ([#212](https://github.com/bryanhkelly/becomuna/issues/212)).

| Field                | Value                                                                                               |
| -------------------- | --------------------------------------------------------------------------------------------------- |
| Migration id         | `0098`                                                                                              |
| Proposed version     | `0098-notification-feed`                                                                            |
| Owner                | [WS-COMMUNICATIONS](../../../../docs/development/work/COMMUNICATIONS.md)                            |
| Prerequisite ledger  | The `0097` LiveKit migration, once it is on main with its final name and checksums                  |
| Candidate            | [`candidates/notification-feed.sql`](../candidates/notification-feed.sql)                           |

## Scope

Two read-only `becomuna_auth` functions, executable by `becomuna_app` and not by `PUBLIC`:

- `my_notification_feed(limit, before, unread_only)`: the actor's notifications, newest first by `created_at` then `id`. The cursor is the last notification id of the previous page and must belong to the actor. `my_notifications` orders by id, and producers derive ids from message ids and digests, so its first page does not hold the newest notifications.
- `my_unread_notification_count()`: the actor's unread count, for the product shell's notification link.

No table, constraint or index changes, so the logical model digest is unchanged.

## Registration, once 0097 is on main

1. Move the candidate to `forward/0098-notification-feed.sql`. Add the wrapper `migrations/0098-notification-feed.sql`, requiring the frozen `0097` ledger row. Add the manifest entry, then run `compile_schema.py --write` and `db:verify`.
2. Add `state=unread` to `listMyNotifications`, call `my_notification_feed`, add `GET /api/v1/me/notifications/summary` (`getMyNotificationSummary`), list it on PLAT-01 in the component registry, and regenerate OpenAPI and the SDK.
3. In the web app, give the shell notification link its `unread` count, filter unread on the server, and remove the within-page sort.
4. No primary application without separate owner authorization.
