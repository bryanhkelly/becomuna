# Programs and enrollment

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Offer learning across school, after-school, summer and adult programs using one enrollment model.

## Actors

Learners, guardians, registrar, catalog and operation administrators.

## Capabilities

Offering and curriculum publication, deployment, native Class placement, admission, registration, reservations, waitlists, transfer and repeat participation.

## Business rules

Publication is not deployment or open registration. Credit requires eligible school operation, admission and profile; noncredit uses the same Class and enrollment mechanisms. Paid enrollment requires valid entitlement. Capacity and consent are enforced by restricted commands.

## Lifecycle

Publish curriculum/offering, deploy with authorization, open registration, reserve/claim or waitlist, enroll, transfer or withdraw with lineage.

## Authorization

Self, purpose-authorized guardian or scoped enrollment grant; no guardian authority inferred from shared organization.

## Dependencies

Identity, commerce, learning and SIS.

## Implementation

- [programs module](../../apps/api/src/modules/programs)
- [WS-02 detailed consumer contract](../api/workstreams/ws-02/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [programs-enrollment integration scenarios](../../apps/api/tests/integration/programs-enrollment.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Registration consent and readback PR #72 remain reconciliation work; verify each school and noncredit scenario. Review [active development state](../development/STATE.json) before assigning work.
