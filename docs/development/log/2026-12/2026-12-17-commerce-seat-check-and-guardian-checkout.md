# December 17, 2026 — Commerce: seat check and guardian checkout

WS-COMMERCE, owner-directed ("make the recommended updates").

## Meaningful changes

- **Migration `0118-commerce-deployment-seat-check`:**
  - `deployment_open_seat(deployment)` is internal, granted to no role. It is true when the deployment has no planned or active Class, a Class without capacity, or a Class whose pending and active enrollments plus current seat holds are below capacity.
  - `deployment_has_open_seat(deployment)` adds `can_see_deployment` and is executable by `becomuna_app`.
  - `purchase_order_has_open_seat(order)` answers only the order's buyer (NULL otherwise). It is true when every open line's offering version has an active deployment with room.
- **API:**
  - `listDeploymentPurchasePrices` returns `seatsAvailable`.
  - `startPersonalPurchaseCheckout` refuses with 409 "This opportunity is full" before an invoice or a payment page is created. OpenAPI and the SDK were regenerated.
- **Web:**
  - The purchase panel disables purchase and explains when every Class is full.
  - A guardian with dependents chooses "Purchase for" (themselves or a dependent). A dependent purchase uses `submitGuardianPurchase`; the guardian pays through the same checkout and the learner receives access.

## Verification

- `npm run db:apply` and `npm run db:migration-equivalence` passed locally.
- `commerce-hosted-checkout.test.ts` passed. It covers:
  - `seatsAvailable` true, then false with both Harbor Classes at capacity;
  - checkout answering 409 with no new invoice;
  - `becomuna_app` denied the internal seat function.
- `commerce-lifecycle.test.ts` and `launch-workflows.test.ts` passed.
- API and web typecheck passed; contracts and SDK are current.

## Remaining work

- Not applied to primary; this needs owner authorization.
- The check is not a hold. A race for the last seat ends in a paid purchase without a seat, which finance refunds.
- The guardian path has no browser acceptance of its own yet.

## References

- [Commerce work record](../../work/COMMERCE.md)
- `packages/database/schema/forward/0118-commerce-deployment-seat-check.sql`
