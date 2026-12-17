# December 17, 2026 — Commerce: checkout retry after failed or expired sessions

WS-COMMERCE, owner-directed ("Switch to commerce now").

## Meaningful changes

- **Problem:** "Return to payment" called checkout again with the same Stripe idempotency key (`checkout/{order}/{invoice}`). Stripe keeps keys for at least 24 hours and a session's default expiry is 24 hours. So for up to a day a buyer returning after a failure, cancellation or expiry got the same session back, possibly an expired one.
- **Windowed sessions:** `apps/api/src/modules/commerce/stripe.ts` now creates sessions per two-hour window. The idempotency key gains the suffix `/w<window>`, and each session has `expires_at` set to the window end plus one hour (between one and three hours ahead). Retries within a window replay the same session; a later return opens a fresh one. The provider takes an injectable clock.
- **Earlier sessions:** after creating a session, the provider lists open sessions from the last 24 hours. It expires the order's other open sessions on a best-effort basis; failures never fail checkout.
- **Double payment:** a second payment that still arrives is recorded without allocation for finance review, as before.
- **Decision:** `payment_intent.payment_failed` and `payment_intent.canceled` remain ledger no-ops. Checkout retries failed card attempts within the session, and an expired session leaves the order open for a new checkout. No migration.

## Verification

- `npx tsx --test tests/payment-provider.test.ts` passed 12/12. Tests cover:
  - the windowed key and expiry under a fixed clock;
  - a new session in the next window that expires only the order's earlier session;
  - a failed sweep that does not fail checkout.
- API typecheck and eslint on the changed files passed.
- `commerce-hosted-checkout.test.ts` mocks unknown Stripe paths as 404, and the sweep tolerates that.

## Remaining work

- The sweep reads at most 100 open sessions per account. On very busy accounts, an older session may stay open until its own expiry.
- No live Stripe test-mode run.

## References

- [Commerce work record](../../work/COMMERCE.md)
- `apps/api/src/modules/commerce/stripe.ts`
