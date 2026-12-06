# Launch and publication

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Configure community sites and publish authorized, branded public experiences.

## Actors

Organization/site leaders, launch operators, brand administrators and public visitors.

## Capabilities

Tasks, dependencies, requirements, qualification, evidence, brand and website versions, previews, publication and Go Links.

## Business rules

Task dependencies are acyclic. Publish immutable snapshots; public reads expose only active publication. Preview token is purpose-bound, revocable and not a bearer credential. Keep Brentwood as authenticated product authority; public partner branding is a distinct surface.

## Lifecycle

Establish site, evaluate requirements, prepare/version brand and content, preview, publish, withdraw/revoke.

## Authorization

Scoped site administration; anonymous public resolution only via canonical approved contracts.

## Dependencies

Identity, programs, resources, professional profiles and communications.

## Implementation

- [launch module](../../apps/api/src/modules/launch)
- [organization module](../../apps/api/src/modules/organization)
- [WS-06 detailed consumer contract](../api/workstreams/ws-06/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [launch-workflows integration scenarios](../../apps/api/tests/integration/launch-workflows.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Friendly URL #55 and managed Go Link #56 require coordinated reconciliation and migration allocation. Review [active development state](../development/STATE.json) before assigning work.
