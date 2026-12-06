# Partnerships and marketplace

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Coordinate providers, advisors and professionals without inventing separate commerce or task engines.

## Actors

Provider administrators, professional service providers, clients, partners and marketplace operators.

## Capabilities

Professional profile publication, service request/match/completion, earnings, partner networks and scoped qualifications.

## Business rules

Profile and publication consent are distinct from identity. Service completion records earnings but does not implicitly schedule a session or create a task. Use canonical commerce, task and qualification contracts. External funding or partnership agreements are not implied by synthetic scenarios.

## Lifecycle

Publish authorized profile, request service, match engagement, complete with receipt; reuse scheduling or launch commands explicitly.

## Authorization

Scoped provider/client authority, publication permissions and financial access.

## Dependencies

Identity, launch, commerce, scheduling and reporting.

## Implementation

- [commerce module](../../apps/api/src/modules/commerce)
- [organization module](../../apps/api/src/modules/organization)
- [launch module](../../apps/api/src/modules/launch)
- [WS-06 detailed consumer contract](../api/workstreams/ws-06/consumer-contract.md)
- [WS-08 detailed consumer contract](../api/workstreams/ws-08/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [phase02-closure integration scenarios](../../apps/api/tests/integration/phase02-closure.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Reconcile saved professional-profile diagnostics and verify actual engagement and publication flows; no claim of executed partnership agreements. Review [active development state](../development/STATE.json) before assigning work.
