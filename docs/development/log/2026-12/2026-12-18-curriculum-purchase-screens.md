# December 18, 2026 — Curriculum marketplace: purchase and payout screens

WS-CURRICULUM-MARKETPLACE, owner-directed. These are web consumers of the curriculum purchase readback (0131) and supplier payouts (0134) contracts. There is no migration and no API change.

## Meaningful changes

- **Purchasing page:** `CurriculumPurchasesPanel` lists the organization's curriculum orders as buyer or seller (`listCurriculumPurchases`, paged). Each order shows its title, the other party, the price, the date, the license end and any refund.
  - `curriculumPurchaseStage` (in `lib/curriculum-purchases.ts`) chooses the single next step from the readback. The server still decides every step.
  - Seller: issue the invoice for a submitted paid request (`invoicePersonalPurchase` with the seller's organization), then fulfill once payment is ready (`fulfillCurriculumPurchase` with a stable idempotency key).
  - Buyer: pay an issued invoice that has nothing allocated yet, through hosted checkout (`startCurriculumCheckout`). A partly allocated invoice is shown as in review rather than offered again.
- **Online sales page:**
  - seller payouts show the curriculum supplier's share;
  - the new `SupplierPayoutsPanel` is the supplier statement (`listOrganizationSupplierTransfers`).
- **Checkout return:** when the invoice payer is an organization, the page links back to its Purchasing page, says the seller fulfills next, and "Return to payment" resumes through `startCurriculumCheckout`.

## Verification

- Web typecheck, eslint and prettier passed.
- The web unit tests passed (242), including 6 new stage tests.
- The production build passed.
- `brentwood:check` passed, with no visual overrides.

## Remaining work

- No browser acceptance of the curriculum flow was run.
- There is no screen for supplier payables.
- The earlier limits on curriculum refunds, primary application and live Stripe Connect still apply (see the 0134 entry).

## References

- [Commerce work record](../../work/COMMERCE.md)
- [Curriculum marketplace work record](../../work/CURRICULUM-MARKETPLACE.md)
- [Curriculum supplier payouts](2026-12-18-curriculum-supplier-payouts.md)
