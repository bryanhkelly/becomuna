# December 17, 2026 — Commerce: payment disputes

WS-COMMERCE, owner-directed ("make the recommended updates", Stripe end-to-end skipped).

## Meaningful changes

- **Migration `0112-commerce-payment-disputes`** (allocated after `0111-product-activity-retention`; written as 0109 and renumbered as parallel work took 0109 to 0111):
  - New table `payment_disputes`, one row per provider dispute, keeping the provider's current state, amount, reason, evidence due date and close time against a recorded settled payment.
  - Worker-only `record_provider_dispute`: serialized with payment recording, replay-safe by provider event, converts minor units with the payment currency, and refuses unknown payments, currency mismatches and amounts above the payment.
  - Finance read `organization_purchase_disputes`, gated by `read_finance` or `write_finance` on the seller, open disputes first.
  - The table is unreadable to `becomuna_app` and to the worker; the application cannot execute the command.
- **Webhook and provider:**
  - `charge.dispute.created/updated/closed/funds_withdrawn/funds_reinstated` are accepted with `du_`/`dp_` references only.
  - The Stripe provider's `readDispute` reads `disputes/{id}` back and checks mode, payment intent, amount, reason and status.
- **Worker:** `applyDisputeEvent` records the readback. A dispute never revokes access or changes allocations; a lost dispute is reconciled by finance like a refund.
- **Outcome fix (all event kinds):** the worker classified refusals by raw PostgreSQL codes, but the database layer translates them into API errors. Unmatched or conflicting payment, refund and dispute events therefore answered 503, and Stripe would redeliver them for days. They now answer 409. Outages and serialization retries still answer 503.
- **API, contracts and SDK:** `GET /api/v1/organizations/{organizationId}/purchase-disputes` (`listOrganizationPurchaseDisputes`); OpenAPI and SDK regenerated.
- **Web:** Online sales has a Disputes panel showing state, reason, evidence due date, order and payment reference.

## Verification

- `npm run db:verify`, `npm run db:apply` and `npm run db:migration-equivalence` passed locally (fresh install, historical upgrade and compiled catalog match).
- `payment-worker.test.ts` and `payment-provider.test.ts` passed 20/20.
- `commerce-hosted-checkout.test.ts` passed on disposable PostgreSQL. It covers:
  - dispute open and close with replay;
  - an unchanged order and entitlement;
  - an oversized or unknown-payment dispute answering 409 with no row;
  - an empty buyer view;
  - restricted-role denials.
- contracts:check, sdk:check, foundation:check, architecture:check, the web typecheck and eslint on the changed files all passed.

## Remaining work

- Not applied to primary; needs owner authorization.
- Evidence submission stays in the Stripe dashboard. No automatic alerts yet (the reconciliation and alerts slice follows).
- No live Stripe test-mode run.

## References

- [Commerce work record](../../work/COMMERCE.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- `packages/database/schema/forward/0112-commerce-payment-disputes.sql`
