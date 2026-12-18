# December 18, 2026 — Commerce: dispute-aware seller payouts

WS-COMMERCE, owner-directed (continuing the recommended commerce updates).

## Meaningful changes

- **Migration `0125-commerce-dispute-aware-payouts`** fixes two payout gaps left by 0121:
  - Before, a payment with any dispute was never paid out, even after the dispute was won. Now only an open dispute holds a transfer. A won, prevented or closed-warning dispute releases it.
  - Before, a dispute lost after the transfer was not taken back from the seller.
- **Lost disputes:**
  - Before the transfer, a lost dispute is netted out of the gross, like a settled refund, and recorded as covered when the transfer is made.
  - After the transfer, the payment worker takes back the seller share: the dispute amount × net ÷ gross, rounded down, at most what remains of the transfer.
  - The platform keeps the provider's dispute fee.
- **Schema:**
  - `seller_transfer_reversals` gains `dispute_id`; exactly one of refund and dispute is set.
  - `seller_transfer_terms` and `record_seller_transfer` are replaced.
  - New worker-only `pending_dispute_reversals` and `record_dispute_reversal`.
- **Provider and worker:** a transfer reversal names either a refund or a dispute. Dispute reversals are keyed `transfer-reversal/dispute/<id>` and carry `becomuna_dispute_id`. `payments:payout` processes both kinds.

## Verification

- `npm run db:verify`, `db:apply` and `db:migration-equivalence` passed locally.
- `commerce-hosted-checkout.test.ts` passed. It covers:
  - a payment lost in full to a dispute is not transferred;
  - an open dispute holds the transfer, and winning it releases the transfer on the next pass;
  - a later 80.00 lost dispute takes back only the 54.00 that remained of a 108.00 transfer, leaving 108.00 reversed;
  - a repeated pass does nothing.
- `payment-provider.test.ts` and `payment-worker.test.ts` passed (24/24), including dispute reversal keys and metadata and refusal of a reversal naming both a refund and a dispute.
- API typecheck and eslint passed.

## Remaining work

- Not applied to primary; primary application is left to the coordinator.
- A dispute reopened by the provider after it closed is not modelled; Stripe dispute outcomes are final.

## References

- [Commerce work record](../../work/COMMERCE.md)
- `packages/database/schema/forward/0125-commerce-dispute-aware-payouts.sql`
