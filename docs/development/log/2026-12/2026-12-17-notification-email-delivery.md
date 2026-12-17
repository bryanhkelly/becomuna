# Notification email delivery through the communications worker

## Meaningful changes

WS-COMMUNICATIONS milestone 5 (email part), committed on main. The database part is candidate SQL in the `0099-notification-feed` reservation, which waits for LiveKit `0098`.

- `packages/database/schema/candidates/notification-email-delivery.sql`:
  - **States:** `notification_deliveries.state` gains `accepted`, `unconfirmed`, `bounced` and `complained`, matching campaign deliveries. Registration must make the same change in the logical model.
  - **Enqueue:** when a registered notification is inserted unread and the person opted into email for its purpose (`learning` or `communications`), one delivery is queued with a derived id. Without a usable address the delivery is recorded as `suppressed`. Conference bookings already queue their own rows in 0012, with conference consent, and now get dispatched too.
  - **Usable address:** a verified, well-formed email of an active person that no organization has suppressed. It must not have bounced or drawn a complaint on an earlier notification email. There is no organization for a personal notification, so a notification bounce is recorded on the receipt event rather than in `contact_suppressions`.
  - **Dispatch functions:** `claim_notification_delivery`, `begin_notification_delivery`, `record_notification_delivery_outcome` and `record_notification_delivery_receipt` copy the campaign contract:
    - a two-minute lease
    - the attempt is committed as uncertain before content is released
    - at most four attempts within 20 hours
    - provider-reference collision checks
    - receipt replay checks
    - monotonic receipt states
  - **Send-time recheck:** begin suppresses the email if the notification is archived (for example a corrected absence), if the person has opted out since, or if the address is no longer usable.
  - **Access:** execute is granted only to `becomuna_communications_worker`.
- `apps/api/src/modules/communications/notification-dispatch-repository.ts`:
  - The repository for those functions, `notificationEmailSettings`, and `notificationEmailText`.
  - The email holds the title and two fixed links: `/notifications` and `/me/settings/notifications`. Nothing from the payload is included.
- `apps/api/src/communications-dispatch.ts` runs the notification pass after the campaign pass, in the same process with the same role, provider and batch size. There is no second worker. The pass runs only when `COMMUNICATIONS_NOTIFICATION_SENDER` and `BECOMUNA_WEB_ORIGIN` are both set, and is skipped if the campaign pass stopped.
- `receipt-route.ts` also matches Resend receipts against notification deliveries when notification email is configured.
- `docs/api/foundation/RUNTIME-CONFIGURATION.md` documents the two settings.

## Verification

- API tests: the new `notification-email-dispatch` test plus the existing dispatch worker, worker configuration and Resend webhook tests, 13 pass. They cover settings validation, the exact email text and receipt matching order.
- SDK tests: 10 pass. A new test checks that every registered type's `notificationTitle` and every email purpose appear in the SQL.
- API typecheck, ESLint and Prettier pass.
- The SQL has not been executed, and no email was sent.

## Remaining work

- Execute on a disposable PostgreSQL 18 database with the rest of 0099. Cases to cover:
  - enqueue only when opted in
  - suppressed without an address
  - archive, opt-out and bounce at begin
  - retry exhaustion
  - outcome and receipt replay
  - denial for `becomuna_app`
- Then the controlled provider in CI, and one sender-verified send with a signed receipt in an approved Resend test account.
- Scheduling the worker in the deployed runtime is still open. So are quiet hours, digests and a one-click unsubscribe link in notification email.

## References

- [WS-COMMUNICATIONS](../../work/COMMUNICATIONS.md)
- [0099 allocation](../../../../packages/database/schema/closure/notification-feed-migration-allocation.md)
- [Notification preferences](2026-12-17-notification-preferences.md)
