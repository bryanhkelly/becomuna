# Commerce hosted checkout and verified payment receipt

## Meaningful changes

Owner decision: Becomuna is the merchant of record. One platform Stripe account receives buyer payments; seller organizations keep their existing invoices, allocations and fulfillment records.

- Candidate migration `0100-commerce-provider-payments` adds the restricted `becomuna_payment_worker` role and four worker-only commands: `provider_purchase_terms`, `record_provider_payment`, `fulfill_settled_personal_purchase` and `list_unfulfilled_settled_purchases`. The existing paid fulfillment body moves unchanged into internal `fulfill_paid_personal_purchase_as`; the buyer command keeps its signature and grant.
- `record_provider_payment` deduplicates by provider event, records one settled payment per provider payment, writes applied `payment.settled` evidence and allocates to the issued invoice in one transaction. A cancelled, overpaid or refunding order keeps the money unallocated for finance review.
- `POST /api/v1/purchases/{orderId}/checkout` (`startPersonalPurchaseCheckout`) issues the buyer's invoice when needed and opens hosted checkout for its exact total. The return URLs carry the order.
- `POST /api/v1/providers/stripe/webhook` (`receiveStripePaymentEvent`) verifies the raw body and the merchant scope. It reads the payment back from Stripe against database order terms, records it through the worker role and then attempts fulfillment separately.
- `npm run payments:recover -w @becomuna/api` completes settled purchases whose fulfillment failed (scenario 16).
- `GET /api/v1/deployments/{deploymentId}/prices` (`listDeploymentPurchasePrices`, SQL `deployment_purchase_prices`) lists current prices for a deployment the actor can see, under the same availability rules as purchase submission. Checkout return URLs now also carry the invoice.
- Web: the Discover detail page has a Purchase panel. Free prices are fulfilled directly; paid prices continue to hosted checkout. `/purchases/complete` and `/purchases/cancelled` wait for the verified payment in the invoice ledger, show the receipt and can reopen checkout for the same order. `/me/purchases` and `/me/purchases/:invoiceId` list the person's receipts and appear as My Purchases in personal navigation. All three routes are classified restricted. Built only from public Brentwood components, with no new styles.
- Publisher price setup: `/catalog/organizations/:organizationId/offering-versions/:offeringVersionId/prices` lists, publishes and retires prices through the existing price commands. It is linked from the catalog's offering table.
- My Purchases also lists the person's entitlements (`listMyEntitlements`).
- Provider refunds (candidate 0100 additions):
  - `request_personal_purchase_refund` lets seller finance create a pending refund against the provider-collected payment, up to the refundable remainder. `POST /api/v1/purchases/{orderId}/refunds` (`requestPersonalPurchaseRefund`) then calls Stripe with an idempotency key derived from the refund.
  - A definitive provider rejection releases the pending refund (`abandon_personal_purchase_refund`). An ambiguous outcome returns 503 and is retried with the same key.
  - Stripe `refund.*` events carrying `becomuna_refund_id` are read back against `provider_refund_terms` and recorded by the worker's `record_provider_refund` as `refund.<state>` evidence.
  - Seller finance reconciles a settled refund with the existing `reconcilePersonalPurchaseRefund`, which revokes access on a full refund.
  - `GET /api/v1/organizations/{organizationId}/purchase-payments` (`listOrganizationPurchasePayments`) backs the new `/organizations/:organizationId/online-sales` page.
- Public offering contract: `GET /api/v1/public/websites/{hostname}/offerings` (`listPublicWebsiteOfferings`, launch module, SQL `public_website_offerings` in candidate 0100). It is unauthenticated and `no-store`.
  - **Scope:** it resolves only an active published website domain; unknown or unpublished hosts return 404. It discloses only deployments of the website owner's active operations that the website represents (a bound operation, or operations currently serving its bound site).
  - **Disclosure rule:** a deployment is listed only when it has an open, open-audience registration window (the existing Discover rule) and its offering is published and available.
  - **Response:** each entry carries title, description, credit eligibility, dates, registration close, current prices and an action (`purchase` or `register`) with the Becomuna path `/discover/{deploymentId}`.
  - **Registry and binding:** registered as a public `operation_access` record on BIZ-08. website-templates commit `0fe41ad` (branch `claude/determined-brown-s85yqv`) adds the matching pure binding.
- Offerings on public sites:
  - The public website page (`/public/websites/:hostname`) now lists the site's public offerings below the published document, with dates, prices and Buy or Register.
  - **Destination guard:** the button follows only the offering's own `/discover/{deploymentId}` route; an unauthenticated visitor signs in and lands on the purchase panel.
  - **Sandbox:** the partner document stays fully sandboxed (`sandbox=""`, in-document links only). Presenting offerings inside a design pack's own layout needs a governed renderer capability and owner design approval.
  - **Unused binding:** the production renderer lives in Becomuna, so the website-templates binding (`reference/becomuna-offerings.mjs`) is not used in production.

## Verification

On local PostgreSQL 16.15 (CI uses 18):

- `db:apply` and migration runner apply through 0098 (now renumbered 0100); `db:migration-equivalence` matched fresh, upgraded and compiled catalogs.
- New `commerce-hosted-checkout.test.ts` passed with a controlled Stripe test double. It covers exact-total checkout, reopen idempotency, foreign-user denial and forged-signature rejection. It also covers single settlement, allocation and entitlement, three parallel duplicates plus a second event for the same payment, a disagreeing provider readback (nothing recorded), fulfillment outage with recovery, and restricted-role denials.
- `commerce-lifecycle.test.ts` still passes.
- Web helper tests passed 3/3; activity route policy, lint, architecture, `brentwood:check` and `brentwood:audit` (no violations) passed after the screens were added.
- API unit suite passed 314/314; lint, typecheck, architecture and foundation checks passed.
- Refund slice: the compiled schema applies on PostgreSQL 16.15. Payment-worker unit tests (5/5, including refund readback) passed, as did web and API typecheck, lint, contracts, SDK, foundation and Brentwood checks. The integration test does not yet exercise refunds, and the migration runner was not re-run after the refund functions were added.
- Public offering slice: `launch-workflows.test.ts` passed on local PostgreSQL 16.15. It checks disclosure of the bound operation's open deployment, non-disclosure of another organization's open deployment, the action path, the response shape and 404 for an unknown host. Foundation, contracts and API typecheck/lint also passed.
- Public site offerings: web typecheck, lint, `brentwood:check`, `brentwood:audit` (no violations) and `public-website.test.ts` (3/3, including the destination guard) passed. Not browser-tested.
- Canonical CI, `db:scenarios`, browser and independent acceptance were not run in this session. No live Stripe call and no primary migration.

## Remaining work

- WS-00 confirmation of `0100`; renumbered from 0098 because main reserved 0098 (LiveKit) and 0099 (notification feed) after integrating 0097. Predecessor guard now requires 0097.
- Stripe test-mode credentials and endpoint secret, plus deployment of the worker runtime role and recovery schedule.
- Integration coverage for the refund path; failed-payment events.
- Guardian and institutional hosted checkout; currencies beyond the two-decimal allowlist; missed-webhook polling.
- Browser acceptance of the purchase panel, return and receipt screens against the production build.
- `STRIPE_SUCCESS_URL` and `STRIPE_CANCEL_URL` must point to the web `/purchases/complete` and `/purchases/cancelled` routes.

## References

Base main `6bf4ae81a87024f02912ae669edd9040f2c87f89`. [Work record](../../work/COMMERCE.md).
