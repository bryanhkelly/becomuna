# Refunding an organization's curriculum purchase

Date: 2026-12-31. Replacing test fixtures showed that finance could refund a person's online purchase but not an organization's. The product owner directed: "Yes, build organization refunds first". Based on main at `b2e285c4`.

## Meaningful changes

- **Migration `0290-curriculum-purchase-refunds`.** Adds three functions and changes no rows or existing functions.
- **Request a refund (`requestCurriculumRefund`).** Finance of the selling organization returns all or part of what the buyer paid online. The provider step is shared with refunds of personal purchases (`provider-refund.ts`), which behave as before.
- **Read payments and refunds (`listCurriculumPurchasePayments`).** For finance of the seller and of the buyer.
- **Rules.** Before the license is issued, only the whole payment can go back: a license needs an invoice paid in full, so a part refund would leave an order nobody can finish. A payment under an open bank dispute waits for the decision, and an amount lost to a dispute is not refunded again. Simultaneous requests can't return more than was paid.
- **Screens.** Curriculum orders, in Sales and payouts, has Refund and Reconcile refund. The buyer sees each refund in Curriculum purchases. Online sales uses the same refund components. An order refunded before its license now reads "Refunded" instead of "In review".

## Fixtures replaced

`launch-workflows` wrote a pending refund row. It now sends the request, and its ceiling goes from 5 direct writes to 4. The Stripe stand-in accepts, declines or loses a refund request.

## Verification

- `curriculum-refunds.test.ts` starts with no prepared rows. It covers an unpaid order, a refund before and after the license, part refunds, a declined and an unanswered provider request, an open dispute, two requests at once, the buyer, the supplier and a colleague without finance, and the license ending.
- `curriculum-refunds.test.tsx` covers the screen, including the buyer and a finance reader who can't act.
- In a production web build against a disposable API and the Stripe stand-in, a seller refunded one order in full before its license and part of another after it, reconciled both, and the buyer saw both.

## Limitations

- No request has gone to Stripe itself.
- Nobody is notified when a refund of an organization's purchase settles; the notice exists only for a person's purchase.
- Reconciling stays a separate step, as for personal purchases.

## Remaining work

- Apply `0290` to primary before the API release that uses it, with the product owner's approval.
- [Test setup through the API](2026-12-31-test-setup-through-the-api.md) continues with `learning-journeys`.

## References

- [Commerce and funding](../../../product/COMMERCE-AND-FUNDING.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Test setup through the API](2026-12-31-test-setup-through-the-api.md)
