# Notification web push and escalation (0141)

WS-COMMUNICATIONS added standard web push, as the product owner directed on December 18 ("Standard web push": VAPID keys, no third-party push service), and escalation from push to email for things that need attention. It follows the [notification channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md).

The work is migration `0141-notification-web-push`; its wrapper guards the `0140-class-announcements-and-alerts` ledger row. It was built on main `e8f1419` with the `0138`–`0141` allocations. It was later applied to primary on December 18 ([primary application log](2026-12-18-primary-0138-0143.md)). Email waits only behind a queued push, and a push needs a browser saved through the new API, so it may be applied before the API release.

## Meaningful changes

**Database** (`0141-notification-web-push`).

- `notification_push_subscriptions`: a person's browsers (endpoint, `p256dh` and `auth` keys, user agent, last success, revocation). One active row per endpoint; at most ten per person. Not readable by the application role.
- `save_my_push_subscription`, `remove_my_push_subscription` and `my_push_subscriptions` for the signed-in person. Saving an endpoint another person used moves it to the current person; a replay returns the same id.
- `set_channel_choice` accepts channel `push`.
- `notification_push_wanted`: security and emergency always; needs-attention unless the `alerts` push choice is off; activity unless the push choice for its purpose is off; transactional never.
- The `notifications_enqueue_push` trigger queues one `push` delivery when the person has a browser and wants the push.
- Worker functions for `becomuna_communications_worker`: `claim_notification_push` (two-minute lease; quiet hours hold all but security and emergency), `notification_push_message` (closes the delivery when it was read in the app, is older than a day, would exceed three activity pushes in ten minutes, or has no browser left) and `record_notification_push_outcome` (sent, retried with backoff up to four attempts, or failed; a gone browser is revoked).
- `claim_notification_delivery` (as `0138-notification-digests`) now keeps needs-attention email back for fifteen minutes while its push is queued or sent, so reading the push first skips the email.

**API.**

- `web-push.ts`: VAPID ES256 authorization (RFC 8292) and `aes128gcm` message encryption (RFC 8291) with Node's crypto; no new dependency.
- `GET`/`PUT /api/v1/me/push-subscriptions` and `POST /api/v1/me/push-subscriptions/removal` (`listMyPushSubscriptions`, `saveMyPushSubscription`, `removeMyPushSubscription`). The list returns the VAPID public key, or null when push is off; saving returns 503 when it is off.
- The communications dispatch command runs a push pass after notification email and digests when `BECOMUNA_VAPID_PUBLIC_KEY`, `BECOMUNA_VAPID_PRIVATE_KEY` and `BECOMUNA_VAPID_SUBJECT` are set ([runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md)). Each send is outside a database transaction; a push carries the title, a generic line by class and a link into the app.
- The organization channel-choice routes accept channel `push`.

**SDK.** The channel policy now treats security push as `always`, matching the database.

**Web.**

- `public/push-worker.js`: the service worker shows a pushed notification and opens or focuses the app at its link. Links outside the app are refused.
- Account settings, Notifications: a "Push notifications" panel turns push on or off for this browser and says why it cannot (unsupported, not configured, blocked by the browser). The preference rows gain a Push column: always on for security and emergencies, absent for receipts and records, and otherwise a choice.

**Alert audience fix (`0140`).** Writing the push test showed an organization alert reached staff and their guardians but not enrolled learners. `organization_alert_audience` now includes learners with an active enrollment in the organization's classes (under the site, when one is given) and their guardians. `0140` was not yet on main, so its forward file and checksum changed with it.

## Verification

- `npm run migrations:check` (141 migrations), `npm run db:verify`, `npm run db:apply` and `npm run db:scenarios` on a disposable database, including the new `notification_web_push.sql` scenario: subscription save, replay, move and cap; push choice; trigger rules by class; claim order, quiet hours and lease; read, expiry and rate-limit closes; outcome validation, idempotency, retry, gone browser and failure; and email escalation.
- API unit tests `web-push.test.ts` (VAPID token, encryption round trip, request headers, outcome mapping) and `notification-email-dispatch.test.ts`. The encryption was also checked against the independent `http_ece` library, which decrypted our ciphertext.
- Integration `reference-workflows.test.ts` REF-04d: the browser list returns the public key; save and replay return one id; another person neither sees nor removes it; an urgent alert queues a push for the learner; removal revokes it and a second removal reports false. `communications-journeys.test.ts` still passes.
- Web: `web-push.test.ts` and `notification-preference-rows.test.ts`; all web tests, typecheck and lint pass. `npm run brentwood:check` passes. Contracts and SDK were regenerated and `npm run foundation:check` passes.
- The full CI suites run on the verification branch before landing on main; a real browser push service was not exercised.

## Remaining work

- Generate a VAPID key pair for each deployed environment and set the three settings; until then push stays off and the panel says so.
- Scheduling the dispatch command in the deployed runtime remains with the runtime owner.
- Applied to primary on December 18 on the product owner's authorization ([primary application log](2026-12-18-primary-0138-0143.md)). Release the API to use it.
- Native mobile push (APNs, FCM) is not built; web push covers installed web apps on current mobile browsers.

## References

- [Communications work record](../../work/COMMUNICATIONS.md)
- [Notification channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
