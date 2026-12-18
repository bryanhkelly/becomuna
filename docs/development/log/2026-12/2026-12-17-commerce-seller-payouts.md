# December 17, 2026 — Commerce: seller payouts through Stripe Connect

WS-COMMERCE, owner-directed ("make the recommended updates"). Becomuna stays the merchant of record. Buyers pay the platform account, and each seller organization is paid through its own connected account (separate charges and transfers).

## Meaningful changes

- **Migration `0121-commerce-seller-payouts`:**
  - Tables:
    - `seller_payout_accounts`: one per organization and provider scope; state `onboarding`, `restricted` or `active`, with a fee in basis points.
    - `seller_transfers`: one per payment, holding gross, fee, net and the reversed total.
    - `seller_transfer_reversals`: one per refund.
  - Finance functions, executable by `becomuna_app`:
    - `can_manage_payouts`;
    - `record_seller_payout_account` (requires a finance actor; replays the same account, refuses a different one);
    - `organization_payout_account`;
    - `organization_seller_transfers`.
  - Finance authority comes from `actor_has_seller_finance`, which matches `require_finance_actor` (organization permission or an operation role).
  - Worker-only functions:
    - `seller_payout_accounts_to_refresh` and `record_seller_payout_account_status`;
    - `pending_seller_transfers` and `record_seller_transfer`;
    - `pending_transfer_reversals` and `record_transfer_reversal`.
  - `seller_transfer_terms` is internal and granted to no role. Records must equal the terms recomputed under the payment or transfer lock.
- **Provider:**
  - `SellerPayoutProvider` in Stripe: an Express account with the transfers capability, keyed per organization, and an account link limited to `connect.stripe.com`.
  - Account readback: active only with payouts enabled and an active transfers capability.
  - A transfer funded by the sale's charge (`source_transaction`) with `transfer_group` set to the payment intent. Transfers and reversals are keyed by payment and refund.
  - Configuration: `STRIPE_CONNECT_RETURN_URL` and `PAYMENT_PLATFORM_FEE_BPS`; it refuses `STRIPE_CONNECTED_ACCOUNT`.
- **Worker:** `payments:payout` (`apps/api/src/payment-payouts.ts`, `seller-payouts.ts`) refreshes accounts, transfers due sales after `PAYMENT_PAYOUT_HOLD_HOURS` (default 168) and reverses later refunds. It exits with code 2 when an item failed.
- **API:**
  - `getOrganizationPayoutAccount`;
  - `startOrganizationPayoutOnboarding`, which opens an account only for a finance actor (otherwise 404);
  - `listOrganizationSellerTransfers`.
  - OpenAPI and the SDK were regenerated.
- **Web:**
  - A Payouts panel on Online sales shows account status, the fee and the payout statement, and offers set-up or continued set-up to finance.
  - A `/finance/payout-return` redirect route, with a system activity policy.

## Verification

- `npm run db:verify`, `db:apply` and `db:migration-equivalence` passed locally.
- `commerce-hosted-checkout.test.ts` passed. It covers:
  - a learner seeing no account, with onboarding refused and no Stripe account created;
  - finance onboarding twice, which creates one account at a 1000 bps fee;
  - no transfer while onboarding is incomplete or within the hold;
  - one transfer of 108.00 on a 120.00 sale, funded by its charge; disputed payments not transferred; a repeated pass sending nothing;
  - a 60.00 refund reversing 54.00;
  - the finance statement, and a learner seeing none;
  - `becomuna_app` denied the worker function, and the worker denied the table.
- `payment-provider.test.ts` and `payment-worker.test.ts` passed (24/24), including the Connect adapter checks.
- The web route policy test passed. API and web typecheck and eslint passed; contracts and SDK are current.

## Remaining work

- Not applied to primary; this needs owner authorization.
- Live Stripe Connect setup: enable Connect and Express on the platform, set `STRIPE_CONNECT_RETURN_URL` and the fee, and schedule `payments:payout`.
- Gaps:
  - A dispute lost after a transfer is not taken back automatically. Finance handles it in the Stripe dashboard.
  - A transfer made by the provider whose record is then refused (a refund arriving in between) needs manual reversal. The transfer is keyed, so a retry never sends it twice.
  - Stripe account-creation keys last 24 hours; a failure to record for longer could open a second account.
  - Account creation uses US-style Express defaults; cross-border recipients need `tos_acceptance[service_agreement]=recipient`.
- Onboarding has no browser acceptance yet.

## References

- [Commerce work record](../../work/COMMERCE.md)
- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md)
- `packages/database/schema/forward/0121-commerce-seller-payouts.sql`
