# Review fixes: payouts, outside refunds, recording, attendance dates, logs, long lists, email sign-in

Date: 2026-12-22. The product owner asked for the rest of the December 22 expert review's fixes after [the first batch](2026-12-22-review-fixes-sign-in-classroom.md), worked on main.

## Meaningful changes

- **0175 is registered.** `forward/0175-learning-requirement-automation.sql` (the former candidate) has a wrapper that guards the `0174-native-meeting-recording` ledger row. It also has a manifest entry (model `8fa80a31…4f4b`, schema `16b4d41d…afec`), the two triggers in `verify_schema.py` and its scenario in `run_scenarios.py`, so CI runs it for the first time. It is not applied to primary.
- **0178 is allocated and has a candidate (`candidates/review-recording-attendance-0178.sql`):**
  - A successful recording check resets the attempt count. Before, a recording longer than about 50 minutes stopped being claimed, so it was never stopped, never became available and never expired.
  - Daily attendance dates a presence in its site's time zone. An evening arrival after midnight UTC was dated the next day and refused as an evidence mismatch.
  - `instruction_materialize_session_activities` is revoked from `becomuna_app`.

  0176 and 0177 were already claimed for website designs (now on main), so this one guards `0177-site-website-studio-read`. Its tests are `candidates/review-recording-attendance-0178-scenario.sql` and `candidates/review-recording-attendance-0178-recording-check.sql`; they are added to the scenarios when 0178 is registered.

- **A sale is never paid out twice.** Stripe keeps a transfer's idempotency key for 24 hours. If recording a payout kept failing for longer, for example when the supplier transfer failed after the seller's, the next pass sent the seller's transfer again. Before creating a transfer, the provider now looks for one already sent for the sale (same transfer group, payment id and recipient) and reuses it.
- **A refund made outside Becomuna holds the payout.** A refund issued in the Stripe dashboard has no Becomuna refund id, so the payout still paid the seller the full sale. The provider now compares what Stripe kept on the charge with the gross Becomuna recorded. A transfer is refused while Stripe kept less; the payout pass then reports a failure and raises its alert for finance.
- **A failed recording start does not leave LiveKit recording.** If recording the egress id fails after LiveKit has started, the egress is stopped before the start rolls back.
- **Recording needs the receipt worker.** Recording storage without `BECOMUNA_LIVEKIT_RECEIPTS_ENABLED=1` let organizers start recordings that nothing would stop, complete or expire. The API now keeps recording off and logs why.
- **Secret links are not logged.** Request logs replace the token in calendar-feed and unsubscribe paths, and the values of `token`, `code`, `state`, `key`, `signature` and `secret` query parameters.
- **Long lists are complete.**
  - The Class record read its roster and schedule with `limit: 99` and no further pages; it now pages through up to 1,000 rows and says when there are more.
  - The Class directory read only the first 99 program offerings and then every offering and Class registration at once. It now pages through the offerings and reads details six at a time.
- **Email sign-in configuration is not silently off.** A sender or code secret that is set but incomplete, or a secret under 32 characters, used to turn email codes off without a word. The API now logs what is missing at startup.
- **The documentation check reads "may be applied to primary" as a plan.** `check-docs.mjs` counted any register entry containing "applied to primary" as applied, so the 0176 and 0177 entries ("may be applied to primary before the API") made it treat 0177 as applied and reject "0175 is not applied to primary" in `STATE.json`. Only the phrase not preceded by "not" or "be" counts; `check-docs.test.mjs` covers both.

## Verification

- 0178 rehearsal: applied in one transaction on Neon branch `br-morning-hall-beyxwwqo`, a copy of primary at LSN `0/1B9BBBE8`, together with a compile check of the changed attendance decision predicate. `becomuna_app` cannot execute `instruction_materialize_session_activities`, and the roster and worker grants are kept. Primary was not changed.
- The 0178 scenarios have not run: there is no local PostgreSQL, and they join CI when 0178 is registered.
- 0175's scenario runs in CI for the first time with this change.
- API unit tests: 392/393. The one failure is the FFmpeg derivative test, which needs FFmpeg (not installed locally). New tests cover:
  - transfer reuse after the key expires;
  - outside-refund refusal;
  - stopping the egress when the start fails;
  - log redaction;
  - the email configuration problem.
- Web tests 375/375; typecheck; ESLint on API and web; Prettier on changed files; `migrations:check` (175 migrations).

## Remaining work

- Register 0178 after 0176 and 0177: a forward file including the candidate, a wrapper guarding `0177-site-website-studio-read`, the scenario in `run_scenarios.py`, and the recording check included in `scenarios/native_meeting_recording.sql`.
- Applying 0175 and 0178 to primary needs the owner's separate authorization. Both only replace functions, add triggers or revoke a grant, so they may go before an API release.
- **Seat holds at checkout need a product decision.**
  - Capacity is checked only when checkout starts, so two buyers can pay for the last seat.
  - The existing seat holds are per Class and tied to registration windows and waitlist offers, while a purchase is per program offering.
  - A fix needs an order-level hold counted in `deployment_open_seat` (a new migration), and decisions on how long a hold lasts and what happens when payment arrives after it expires.
- Refunds made outside Becomuna are not recorded; they only hold the payout. Finance records them, or a later change records provider-initiated refunds.
- A commit that fails after a recording started can still leave an egress running until the room closes; only a failed confirm is handled.
- Delete Neon branch `br-morning-hall-beyxwwqo` when the owner agrees.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Build, release and deployment](../../../setup/BUILD-RELEASE-DEPLOYMENT.md)
- [Review fixes: shared sign-in limit, facilitator plan, class pages](2026-12-22-review-fixes-sign-in-classroom.md)
