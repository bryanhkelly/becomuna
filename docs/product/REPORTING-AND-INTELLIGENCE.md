# Reporting and intelligence

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Present authorized operational evidence without converting incomplete facts into unsupported metrics.

## Actors

Operation, network, denominational and platform executives, authorized report operators.

## Capabilities

Versioned metric definitions, source facts, observations, reporting projections and executive scorecards.

## Business rules

Preserve source fact identity, effective time, lineage and version; do not infer delivery, credit or attendance from unrelated events. Never expose protected data through general reporting. Distinguish incomplete or unavailable from zero. Approved metrics and reporting scope govern disclosure.

## Lifecycle

Register definition/version, acquire authorized facts, capture observations, project authorized results and verify lineage.

## Authorization

Report-specific scope and protected source boundaries; no direct browser database access.

## Dependencies

All source domains; shared reporting facts in consumer contracts.

## Implementation

- [reporting module](../../apps/api/src/modules/reporting)
- [WS-01 detailed consumer contract](../api/workstreams/ws-01/consumer-contract.md)
- [WS-02 detailed consumer contract](../api/workstreams/ws-02/consumer-contract.md)
- [WS-03 detailed consumer contract](../api/workstreams/ws-03/consumer-contract.md)
- [WS-04 detailed consumer contract](../api/workstreams/ws-04/consumer-contract.md)
- [WS-05 detailed consumer contract](../api/workstreams/ws-05/consumer-contract.md)
- [WS-06 detailed consumer contract](../api/workstreams/ws-06/consumer-contract.md)
- [WS-07 detailed consumer contract](../api/workstreams/ws-07/consumer-contract.md)
- [WS-08 detailed consumer contract](../api/workstreams/ws-08/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [reference-workflows integration scenarios](../../apps/api/tests/integration/reference-workflows.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Consult reporting-specific scenarios and current source for exact metric acceptance; no claim of full dashboard or external disclosure readiness. Review [active development state](../development/STATE.json) before assigning work.
