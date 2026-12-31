# Commerce and funding

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Support paid and sponsored access with traceable financial and entitlement lifecycles.

## Actors

Learners, guardians, institutional buyers, sellers, finance staff and funders.

## Capabilities

Purchases, invoices, payment/refund records, entitlements, funding awards, claims, disbursements, subscriptions and licenses.

**Subscriptions are not sold (0222, owner directed December 27, 2026).** Nothing bills each month or year, so no command starts a subscription and program setup does not offer that price. One that exists can still be cancelled.

**Funding a learner was given (0222).** An award counts money, sessions, classes or credits. The learner sees what is left in Purchases & receipts, and their guardian there and on the child's page in My Family. It cannot be used at checkout yet.

## Business rules

Pin offering version, price, currency, quantities, buyer and beneficiary. Fulfillment is an entitlement, not enrollment. Finance actions are seller-scoped. Monetary values are decimal strings. Synthetic ledger facts do not prove provider charges or payouts.

## Lifecycle

Order, allocate/reconcile payment, fulfill entitlement, refund or correct; publish funding, apply, award, claim and reconcile disbursement.

## Authorization

Buyer/beneficiary identity and seller-scoped finance/funding grants; conceal unauthorized resources.

Becomuna is the merchant of record: one platform provider account receives buyer payments, and seller organizations keep their own invoice, allocation and fulfillment records. A restricted payment worker records a verified provider payment, applies it to the issued invoice and fulfills separately; failed fulfillment is recovered later. Each seller organization is paid through its own connected provider account: after a holding period, the worker transfers the seller's share of each settled, fulfilled and undisputed sale, less the platform fee, and takes back the seller's share of later refunds. Seller finance opens the account, completes the provider's onboarding and reads its payout statement. Seller finance refunds an online payment by a person, or by an organization for curriculum, through the same provider account; access or the license ends only when a refund the provider confirmed leaves nothing paid.

Provider readback must match the authorized order, expected payment amount in minor units and currency. A refund retry reads the existing refund by reference and verifies payment, refund ID, currency and amount. Signed signals bind the configured organization, account and environment to an event ID. Compare normalized signal hashes on replay. Persist deduplication and the business effect atomically before acknowledging processing. The adapter alone provides no persistence or settlement.

## Dependencies

Programs, marketplace, reporting and identity.

## Implementation

- [commerce module](../../apps/api/src/modules/commerce)
- [WS-08 detailed consumer contract](../api/workstreams/ws-08/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [commerce-lifecycle integration scenarios](../../apps/api/tests/integration/commerce-lifecycle.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Real provider execution and renewal/expiry processing require separately verified scope; use canonical contracts for current coverage. Review [active development state](../development/STATE.json) before assigning work.
