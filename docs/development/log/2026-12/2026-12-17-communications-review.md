# Communications review and proposed work specification

## Meaningful changes

Read-only review of messaging, notifications and campaigns across Becomuna main `6bf4ae81`, Brentwood main `4b96fdc9` and CAN OS (shallow clone of the default branch, December 17, 2026). It proposes [WS-COMMUNICATIONS](../../work/COMMUNICATIONS.md) as a queued work specification with no owner. No source code, migration, contract or Brentwood artifact was changed.

Becomuna:

- Migration `0056-internal-communications` extends `communication_threads` with thread kinds (private, group, Class and lesson discussion, Study Group, session chat, announcement), state and context, adds `communication_read_states`, backfills Study Group posts into canonical messages, and adds private Class correspondence, discussions, the internal inbox, session chat and moderation.
- Registered operations in the generated contract include `listMyInternalThreads`, `listInternalThreadMessages`, `postInternalThreadMessage`, `markInternalMessageRead`, `hideInternalThreadMessage`, `listClassMessageContacts`, `listClassDiscussions`, `createClassDiscussion`, `setClassDiscussionLock`, the three Study Group post operations, `listMyNotifications`, `markMyNotificationRead`, `listChannelChoices`, `setChannelChoice`, eight campaign operations and `receiveResendDeliveryReceipt`.
- Web consumers: `/messages` (`apps/web/src/components/internal-messages-panel.tsx`), Study Group and session conversations, `/notifications` (`apps/web/src/components/notifications-panel.tsx`), `/me/settings/notifications` and the campaigns page.
- Notifications are inserted only by `0012-communications` (conference bookings, which also queue `notification_deliveries`), `0055-attendance-operations` (`workflow`) and `0056-internal-communications` (`message`). The notifications panel labels and links only `academic` notifications, whose producer exists only as `packages/database/schema/candidates/achievement-notifications.sql`. No API code reads `notification_deliveries`. The shell has no notification unread count. The `announcement` and `reminder` kinds are vocabulary only.
- The campaign Resend adapter, `npm run communications:dispatch` single-pass worker and signed receipt route exist. `docs/api/foundation/RUNTIME-CONFIGURATION.md` records email dispatch as not activated; nothing schedules the worker. There is no public unsubscribe and no SMS or push code.
- `docs/engineering/INTERNAL-COMMUNICATIONS-BOUNDARIES.md` still describes the inbox as an unactivated candidate. `docs/capabilities/registry.csv` has CAP-011 for campaigns and no internal messaging row.

Brentwood:

- Public patterns include `MessageComposer`, `ConversationThread`, `DeliveryStatus`, `DiscussionPanel`, `CommunicationsPage`, `NotificationFeed`, `NotificationsPage`, `ProductNotificationLink`, `NotificationPreferenceFields`, `SystemAnnouncementChannel`, recipient pickers, `CampaignsPage` and `CampaignDetailPage`.
- Reference messages, notifications and campaigns use local state reducers. `apps/reference/reference-contracts.ts` binds nine other families and none of these. Reference notification event and preference categories differ from the `NotificationItem` category union, and the account notifications page uses `RecordMatrix` rather than `NotificationPreferenceFields`.
- `docs/development/work/COMMUNICATIONS.md` in Brentwood leaves gates 6 and 7 open. The pending rich composition changeset is not in the verified package baseline.

CAN OS functional reference:

- Relationship-derived contact lists, direct and private class threads, course discussions with moderation, class announcements, school-family alerts by email and SMS, and Study Group reporting.
- A notification center with read, unread, dismiss and bulk read, about one hundred free-text notification types from about fifty modules, ten event-driven policies, delivery history, quiet hours, a weekly guardian digest, Resend email and Twilio SMS.
- No read receipts, attachments, reactions, search, retention, push, realtime refresh, localization, template registry or per-type preferences. A teacher can open a private thread with a minor without an observer.

## Verification

Source inspection only: generated OpenAPI operation listing, migration and candidate SQL search, web and API source reads, Brentwood exports and reference state, and CAN OS schema, modules and workers. Main CI run for `6bf4ae81` had `verify` passing and `browser-regression` failing at `scripts/web-browser-regression.mjs:704`, waiting for the session activity-plan sync response; that failure is outside communications. No database, HTTP, SDK, browser or provider test was executed for this review.

## Remaining work

The coordinator confirms scope, ownership and non-overlap before dispatch, and allocates migrations through WS-00. The product decisions listed in the specification are needed before broadcasts, attachments, retention and adult-to-minor messaging rules are implemented.

## References

- [WS-COMMUNICATIONS specification](../../work/COMMUNICATIONS.md)
- [Messaging and collaboration](../../../product/MESSAGING-AND-COLLABORATION.md)
- [Internal communications boundaries](../../../engineering/INTERNAL-COMMUNICATIONS-BOUNDARIES.md)
- [Development coordination](../../README.md)
