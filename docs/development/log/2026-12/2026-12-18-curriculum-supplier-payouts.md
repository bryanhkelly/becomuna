# December 18, 2026 — Curriculum marketplace: Becomuna pays suppliers

WS-CURRICULUM-MARKETPLACE, owner-directed. The product owner decided that Becomuna, as merchant of record, pays curriculum suppliers directly. Migration `0134-curriculum-supplier-payouts` was claimed on main first (2c4e4b04) and is not applied to primary.

## Meaningful changes

- **Checkout:**
  - Buyer finance opens hosted checkout for the seller's issued curriculum invoice (`startCurriculumCheckout`, `POST /api/v1/organizations/{organizationId}/curriculum-purchases/{orderId}/checkout`).
  - `curriculum_checkouts` records who started it.
  - `provider_purchase_terms` and `record_provider_payment` accept that order. The verified payment is allocated with the starter as the allocating actor, and the worker leaves fulfillment to the seller (`buyer_kind`).
- **Payout:** after the hold, a fulfilled, settled, undisputed curriculum sale is paid out once the seller and the supplier both have active payout accounts.
  - The seller gets the gross less the platform fee and the supplier's accepted share.
  - The supplier gets its share (gross × `supplierShareBps`, rounded) in its own connected account.
  - Both transfers are recorded in one step, and the supplier payable is created or marked paid.
  - A payable that finance changed to another amount holds the sale. So does a split that leaves the seller nothing.
- **Recovery:** later settled refunds and lost disputes take back each party's proportional share (amount × share ÷ gross, rounded down, capped). The seller's is taken by the existing reversal functions, the supplier's by `pending_supplier_reversals` and `record_supplier_reversal`.
- **Provider:** transfer and reversal requests take `recipient: 'supplier'`, with idempotency keys `supplier-transfer/<payment>` and `supplier-transfer-reversal/<refund>` (or `…/dispute/<dispute>`), and metadata `becomuna_recipient`.
- **Reads:**
  - The seller statement adds `supplierShare`.
  - Suppliers read `listOrganizationSupplierTransfers` (`GET /api/v1/organizations/{organizationId}/supplier-transfers`), which requires finance authority.

## Verification

All on disposable PostgreSQL 16:

- `db:verify` and `migrations:check` passed.
- Migration equivalence passed: fresh install, historical upgrade and compiled catalog match.
- `db:scenarios` passed. The curriculum scenario now runs the whole path in a rolled-back block, checked with a deliberate stop at its end:
  - the seller and a foreign workspace are refused the buyer's checkout;
  - checkout, then the worker's payment record, with the starter as allocating actor;
  - seller fulfillment;
  - no payout before the supplier's account is active or before the hold, and the sale never appears in personal payouts;
  - a 100 USD sale paid as fee 10, seller 20 and supplier 70; a changed split is refused, the replay recognized and a conflicting replay refused;
  - the payable is marked paid;
  - a 40 USD refund takes back 28 from the supplier and 8 from the seller, a 60 USD lost dispute takes back the supplier's remaining 42, and an over-reversal is refused;
  - each statement is visible to its own finance staff only.
- `payment-provider` and `payment-worker` passed (24), including supplier keys and metadata.
- The new `seller-payouts` unit tests passed (2): both transfers are recorded together, and a failed supplier transfer records nothing and raises an alert.
- The `commerce-hosted-checkout`, `commerce-lifecycle` and WS06 launch journey suites passed. API typecheck and eslint passed.

## Remaining work

- Primary application needs separate owner authorization.
- There are no web screens for curriculum invoicing, checkout, fulfillment, payables or either statement.
- Stripe refunds of curriculum purchases are not supported. The refund request is personal-only, so curriculum refunds still need the institutional path.
- Multi-line orders, split payments and other currencies are not paid out.
- No live Stripe Connect run.

## References

- [Commerce work record](../../work/COMMERCE.md)
- [Curriculum marketplace work record](../../work/CURRICULUM-MARKETPLACE.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
