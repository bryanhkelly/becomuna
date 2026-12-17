# Session management closeout: retention, erasure and revocation acceptance

Date: 2026-12-17. Committed directly to main at the product owner's instruction ("are you ready to complete your session management work"). The owner chose a 90-day retention period with erasure on request, and chose to keep collection limited to personal pages. This closes WS-SESSION-ACTIVITY-MANAGEMENT. Its work record is removed from STATE.json and `docs/development/work/`.

## Meaningful changes

- **Migration `0111-product-activity-retention`.** The forward artifact `packages/database/schema/forward/0111-product-activity-retention.sql`, with a wrapper guarded on the `0110-notification-actions` ledger row. It was written as 0108. Main allocated 0108, 0109 and 0110 to other work while this was in progress, so it was renumbered before registration.
  - **Index:** `product_activity_events(received_at)`. Declared in the logical model's `structured_indexes`.
  - **Pruning:** `becomuna_auth.prune_expired_product_activity(p_limit)` deletes rows older than 90 days. It deletes the oldest rows first, skips locked rows, and takes 1 to 1000 rows per call. The app role is not granted it.
  - **Recording:** `record_product_activity` is replaced with an otherwise identical definition. It now prunes up to 200 expired rows on each write, so retention needs no scheduler.
  - **Erasure:** `becomuna_auth.erase_my_product_activity(p_session, p_digest)` requires an allowed, matching session in the person's own context. It deletes all of that person's events, writes one `product_activity.erased` audit receipt with the count, and returns the count.
- **API.** `DELETE /api/v1/me/activity-events` (`eraseMyPersonalActivity`, which returns `{ erasedCount }`) in the product-activity module. The OpenAPI contract and SDK are regenerated.
- **Web.** My Activity has a **Clear my activity** button. It opens a Brentwood destructive `ActionDialog`, runs the change through the shared SDK mutation lifecycle, and reports the result in a Notice. The page now says recorded activity is deleted after 90 days.
- **Browser regression.** `scripts/web-browser-regression.mjs` now:
  - opens two synthetic learner sessions in separate browser contexts;
  - captures `account-sessions-1440.png`;
  - signs out all other sessions from Settings > Sign-in & security, asserting a 200 `DELETE /api/v1/auth/sessions/others` with `revokedCount >= 1` and the confirmation text;
  - proves that the other client lands on the sign-in page with the message "This session was signed out from another device".
- **Records.**
  - Capability `CAP-018` is added to `docs/capabilities/registry.csv`.
  - `PRIMARY-MIGRATION-SEQUENCE.md` records 0111, and the next id is now `0112`.
  - The web composition standard records the self-context, retention and erasure policy.
  - Public website metadata becomes deferred item `WS-PUBLIC-ACTIVITY-METADATA` in STATE.json.

## Verification

All checks ran on local disposable PostgreSQL 16 (`BECOMUNA_DISPOSABLE=1`).

- `db:migrate` on a fresh database applies the whole chain through `0111-product-activity-retention`.
- `compile_schema.py --check` passes (model `5d3788dc4869`), and `verify_schema.py` passes (445 tables).
- The restricted-role integration tests pass: `account-session-administration`, `session-activity-recording` and `product-activity-round-trip`.
  - The round trip now proves that a 91-day-old row is pruned by another account's write.
  - It proves that erasure returns 1 and then 0, leaves the other person's rows intact, and writes one audit receipt each time.
- Before the renumbering: API unit tests 320 and web unit tests 209 passed; `contracts:check`, `sdk:check` and `brentwood:check` passed; web typecheck and lint were clean on the changed files.
- Browser regression against the production build passed: 10 personas, 50 distinct destinations, 161 persona-route checks, including the session revocation above.

## Remaining work

- **Primary application:** done. The owner authorized 0109 to 0111. This session applied 0109 at 21:33:19 UTC; a concurrent owner-authorized session applied 0110 and 0111 (see [primary 0109 to 0111](2026-12-17-primary-0109-0111.md)). This session's own readback agreed: the 111-row ledger matches a runner-built 0111, and the 0111 functions, grants and index are definition-identical to the reference. `0099` and `0104` were already applied in the coordination reset. The deployed API needs a release from a revision with `eraseMyPersonalActivity` before the route answers.
- **Canonical CI:** the `verify` and `browser-regression` jobs have not been confirmed on this main revision.
- **Coverage:** collection is limited to the governed self-context `me.*` page and action allowlist, by owner decision. Institutional activity reporting is separate work.
- **Public website metadata:** Website Templates page and control metadata is deferred (`WS-PUBLIC-ACTIVITY-METADATA`). There is no anonymous visitor collection until a consent and scope contract is accepted.

## References

- [Personal activity collector](2026-12-17-personal-activity-collector.md)
- [Sign-out of all other sessions and ended-session handling](2026-12-17-sign-out-all-and-ended-session-handling.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
