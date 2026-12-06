# Commerce and funding

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Support paid and sponsored access with traceable financial and entitlement lifecycles.

## Actors

Learners, guardians, institutional buyers, sellers, finance staff and funders.

## Capabilities

Purchases, invoices, payment/refund records, entitlements, funding awards, claims, disbursements, subscriptions and licenses.

## Business rules

Pin offering version, price, currency, quantities, buyer and beneficiary. Fulfillment is an entitlement, not enrollment. Finance actions are seller-scoped. Monetary values are decimal strings. Synthetic ledger facts do not prove provider charges or payouts.

## Lifecycle

Order, allocate/reconcile payment, fulfill entitlement, refund or correct; publish funding, apply, award, claim and reconcile disbursement.

## Authorization

Buyer/beneficiary identity and seller-scoped finance/funding grants; conceal unauthorized resources.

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
