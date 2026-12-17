# Notification migration 0099 registered

WS-COMMUNICATIONS registered migration `0099-notification-feed` on main by owner direction ("Register 0099 now"). It goes after `0114-public-organization-events`; main registered `0108-product-activity` and `0114` while this work was in progress, and 0099 was re-pointed each time. It does not wait for LiveKit `0098`. Base revision: `0911ddd`. Not applied to primary.

## Meaningful changes

- `packages/database/schema/forward/0099-notification-feed.sql` holds the five former candidates as numbered sections, in this order:
  1. the newest-first feed and unread count;
  2. report card and credential producers;
  3. absence, enrollment and grade release producers;
  4. guardian gradebook reads;
  5. notification email delivery.

  The candidate files were removed.

- `migrations/0099-notification-feed.sql` requires the `0114-public-organization-events` ledger row and refuses to run twice. `manifest.json` lists it after `0114`.
- `logical-model.json`: `notification_deliveries.state` allows `bounced`, `accepted`, `unconfirmed` and `complained`, in the same order as `campaign_deliveries`. The artifact's constraint uses that order too. The model digest is now `9661cfbb64eb…`.
- `verify_schema.py` lists the new `notification_dispatch_event_lookup` index beside the 0030 campaign index. It also lists six new triggers:
  - `notify_official_grade_change`
  - `notify_typed_award_change`
  - `notify_daily_absence`
  - `notify_enrollment_change`
  - `notify_grade_release`
  - `enqueue_notification_email`
- The SDK notification test reads the registered artifact. Its generic producer check accepts the achievement producer, which takes its source as a parameter; a separate test checks those sources.
- Updated docs:
  - `PRIMARY-MIGRATION-SEQUENCE.md`: 0099 is registered.
  - The allocation record.
  - The work spec and `STATE.json`.
  - The runtime configuration note.
  - The web comments that pointed to the candidate.

## Verification

All of these ran on a disposable local PostgreSQL 16 cluster. CI runs PostgreSQL 18.

- `compile_schema.py --write` and `db:verify`: schema matches the model (`9661cfbb64eb`).
- `db:apply` passed before rebasing (444 tables, 141 triggers). On the rebased main, it stops at `table mismatch extra=['product_activity_events']`. That table comes from `0108-product-activity`, which main registered without a logical-model entry. This is not from 0099, and the 0108 owner needs to resolve it.
- `db:scenarios`: passed, including grade release and delivery lifecycle.
- `db:scenarios` and `db:migration-equivalence` were run again with 0099 after 0108, and equivalence again after 0114; all passed. `0114` (function-only, public organization events) touches none of the 0099 objects.
- `db:migration-equivalence` (`BECOMUNA_ALLOW_DATABASE_MIGRATION=1`): fresh installation, historical upgrade and compiled catalog match.
- SDK notification tests: 10 pass. ESLint is clean.
- CI was not watched (owner direction).

## Remaining work

- API: add `state=unread`, back the feed with `my_notification_feed`, and add `GET /api/v1/me/notifications/summary` on PLAT-01. Then regenerate OpenAPI and the SDK.
- Web: show the shell unread count, filter unread on the server, and remove the within-page sort.
- LiveKit `0098` registers after the latest manifest entry when it is ready.
- Primary application needs separate owner authorization.

## References

- [Allocation record](../../../../packages/database/schema/closure/notification-feed-migration-allocation.md)
- [Work spec](../../work/COMMUNICATIONS.md)
- [Email delivery log](2026-12-17-notification-email-delivery.md)
