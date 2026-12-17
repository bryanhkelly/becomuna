# Notification vocabulary and feed experience

## Meaningful changes

WS-COMMUNICATIONS milestones 2 and 3, first slice, on `claude/friendly-galileo-xkw9wn` (PR [#245](https://github.com/bryanhkelly/becomuna/pull/245)). This slice has no migration and no API or contract change.

- `packages/sdk/src/notifications.ts` is the notification vocabulary. It holds the database kinds, the Brentwood categories, and one entry for each producer: `conference_booking` (0012), `attendance.excuse.reviewed` and `attendance.notice.acknowledged` (0055), `private_class_message` (0056), and `report_card` and `learning_credential` (candidate `achievement-notifications.sql`). `classifyNotification` turns a stored payload into a typed subject and returns nothing for an unregistered or incomplete payload. `notificationTitle` and `notificationCategory` present the subject. `packages/sdk/tests/notifications.test.ts` reads every forward migration that inserts notifications and fails if a producer writes a kind, source or event that is not registered.
- `apps/web/src/lib/notification-presentation.ts` maps each subject to a Brentwood `NotificationItem` with a title, body, category and action label, plus an application destination:
  - conferences: `/conferences`
  - attendance: family or learner attendance
  - private message: `/messages?classId=…&thread=…`
  - report cards and credentials: family or learner records

  Destinations are links only; each route still enforces access. `archived` is presented as `dismissed`.

- `apps/web/src/lib/notifications.ts` holds the shared feed query and the mark-read command. Marking a notification read refreshes every mounted view of the first page.
- `NotificationsPanel` now renders Brentwood `NotificationFeed` with its all/unread filter, and keeps cursor paging. Only unread → read is offered, because it is the only persisted transition. The old panel labelled and linked only `academic` notifications and showed a raw kind for everything else.
- The authenticated shell passes Brentwood `ProductNotificationLink` as its actions, with recent entries and the preferences link.
- `/messages?thread=` preselects that thread once the authorized inbox returns it.
- Migration `0098-notification-feed` is reserved, with owner approval, behind LiveKit's `0097`. The candidate is `packages/database/schema/candidates/notification-feed.sql`. The reservation is recorded in `closure/notification-feed-migration-allocation.md` and `PRIMARY-MIGRATION-SEQUENCE.md`.

## Verification

- `npm run typecheck` passes for the API, SDK and web. ESLint and Prettier pass on the changed files.
- `packages/sdk` notification test: 4 tests pass.
- The production web build passes with a placeholder `VITE_API_BASE_URL`. That build also checks the approved Brentwood artifact and finds zero visual overrides.
- OpenAPI, SDK and `db:verify` are unchanged and current.

The 0098 SQL was not executed against PostgreSQL. No browser, HTTP or disposable-database run was made for this slice.

## Remaining work

- **Until 0098 is registered:** the API pages by notification id, which is not time order. The feed and the shell link therefore sort newest first within one page only, and the shell link shows no unread count.
- **Registering 0098:** follow the closure record once 0097 is on main.
- **Later milestones:** producers for the CAN OS parity set, external delivery, preferences, Brentwood bindings, and the product decisions in the specification.

## References

- [WS-COMMUNICATIONS specification](../../work/COMMUNICATIONS.md)
- [0098 allocation](../../../../packages/database/schema/closure/notification-feed-migration-allocation.md)
- [Communications review](2026-12-17-communications-review.md)
