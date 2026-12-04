# WS-07 consumer contract

- Notification feed: `listMyNotifications` returns `{ items, nextCursor }`. Items contain `id`, `kind`, `state`, `payload`, and `createdAt`; a feed row is intent, not provider acceptance.
- Read state: `markMyNotificationRead` is actor-only and idempotent.
- Conference producer: ordinary booking and cancellation transactions invoke `materialize_conference_notification` (migration `0012-communications`). Consumers must not call a follow-up notification route.
- Delivery intent: `prepareCampaignDeliveryIntent` returns only `queued` or `suppressed` and always `providerAccepted: false`.
- CRM: prospect contact is reused and scoped. Public capture, identity invitations, and enrollment conversion remain owner-bound seams with WS-01 and WS-02.
- Surveys: published versions are immutable; response modes are identified, anonymous, or confidential. Identity escrow is never included in general projections.
- Source facts for WS-09: notification/delivery identity, state, source aggregate, occurrence time, policy decision, and provider reference when an authenticated receipt exists. Anonymous survey identity links are never source facts.
