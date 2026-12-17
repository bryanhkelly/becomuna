# Notification actions, missing work and campaign unsubscribe (0110)

WS-COMMUNICATIONS added migration `0110-notification-actions` on main by owner direction ("Start messaging 0108"). It was written as `0108` and renumbered twice, after main allocated `0108-website-template-install-renderer-identity` and then `0109-calendar-lookups` first. Base revision: `8c48ef2`. Its wrapper guards the `0109-calendar-lookups` ledger row. It was applied to primary later the same day ([log](2026-12-17-primary-0109-0111.md)).

## Meaningful changes

**Feed actions.**

- `set_my_notification_state` marks a notification read or unread, or dismisses it. A dismissal stores `archived`; it is final and repeating it succeeds. A notification email that is still queued is suppressed at send time, as 0106 already does for archived notifications.
- `mark_all_my_notifications_read(through)` marks the actor's unread notifications read, up to the newest one the person saw, so one that arrives later stays unread. Another person's notification or cursor is concealed as not found.
- New operations on PLAT-01:
  - `POST /api/v1/me/notifications/{id}/unread` (`markMyNotificationUnread`)
  - `POST /api/v1/me/notifications/{id}/dismiss` (`dismissMyNotification`)
  - `POST /api/v1/me/notifications/read-all` (`markAllMyNotificationsRead`)
- The web notifications page and the shell link use Brentwood's own feed controls: mark unread, dismiss and read all.

**Missing work.**

- `notify_grade_release` now gives a released revision with the `missing` disposition the event `missing`.
- The SDK titles it "Missing work" and gives it `action-required` priority through the new `notificationPriority`. The email subject matches.
- Limitation: no command records the `missing` disposition yet, so these notifications cannot be produced until the gradebook has one.
- Feedback on graded work already arrives through the grade producer, so it needs no new producer. No command marks a submission returned.

**Campaign unsubscribe.**

- Every campaign email ends with an unsubscribe link and carries a `List-Unsubscribe` header. The dispatch command now requires `BECOMUNA_WEB_ORIGIN`.
- The token is the delivery's first attempt id (`campaign_unsubscribe_token`, worker role only). Retries reuse it, so every attempt sends identical content under the provider idempotency key.
- `POST /api/v1/public/campaign-unsubscribes/{token}` (`unsubscribeFromCampaignEmail`, public, PLAT-02):
  - records an organization-scoped email suppression, which `campaign_recipient_is_eligible` already refuses;
  - records one `campaign.recipient.unsubscribed` event;
  - returns only the sender organization's name;
  - conceals unknown tokens as not found.
- `notification_email_destination` now ignores `unsubscribed` suppressions, so leaving an organization's campaigns does not stop account and learning notification email. Bounces and complaints still do.
- `/unsubscribe/:token` is a public Brentwood page. Opening it changes nothing; the Unsubscribe button records the choice. Its activity policy is `system`, so the token-bearing path is never collected.
- Resend messages accept extra headers. Header names are validated and values are refused if they contain line breaks.

## Verification

All runs used a disposable local PostgreSQL 16 database; CI runs PostgreSQL 18.

- `compile_schema.py --write` and `db:verify` passed.
- `db:apply`: 445 tables, 141 triggers.
- `db:migration-equivalence` passed: fresh installation, historical upgrade and compiled catalog match.
- Direct SQL as `becomuna_app`:
  - read, unread and dismiss behave as described;
  - dismissal is final;
  - foreign notifications and cursors are refused;
  - mark-all touches only the actor's notifications;
  - an unknown token returns nothing;
  - `campaign_unsubscribe_token` is denied to the app role.
- `communications-journeys.test.ts` passed. It covers:
  - the worker token equals the first attempt id;
  - unsubscribe returns 200 twice, with one suppression and one event;
  - an unknown token returns 404.
- `reference-workflows.test.ts` (API-E2E-06): 17 of 17 passed. It covers:
  - mark unread restores the summary;
  - read-all through a notification;
  - dismiss returns 200, then 200 again on repeat, then read returns 404;
  - another person's dismiss and read-all cursor return 404.
- Unit tests passed:
  - SDK notifications (11);
  - email provider and notification email (12), including header injection refusal, the unsubscribe footer and web origin validation;
  - web activity route policy and authentication (7).
- API and web typecheck and ESLint passed on the changed files. `brentwood:check` and `brentwood:audit` passed. `foundation:check` passed. The contract and SDK were regenerated.
- The browser regression was not run.

## Remaining work

- A gradebook command that records missing work.
- One-click `List-Unsubscribe-Post`, quiet hours, scheduling the worker in the deployed runtime, and a sender-verified Resend send.
- Messaging acceptance (milestone 1) and the milestone 7 product decisions.
- `0110` was applied to primary on December 17 ([log](2026-12-17-primary-0109-0111.md)); the deployed API and dispatch worker still need a release that includes it.

## References

- [Work spec](../../work/COMMUNICATIONS.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md)
