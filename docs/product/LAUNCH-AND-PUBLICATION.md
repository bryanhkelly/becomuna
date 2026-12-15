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

## Declarative public website composition

The renderer owns supported rendering capabilities; the registry owns available, versioned declarative definitions; the website specification owns composition, information architecture, selected identities and content/action bindings. Distinguish a site design pack (visual language/defaults), reusable page composition (ordered regions and component tree), governed component/variant definitions (implemented capabilities), and intent metadata (recommendation, not executable dispatch). A page can combine multiple purposes. Neither ten nor fifteen page intents is a runtime vocabulary or an exhaustive catalog. The fewer-than-20 design-pack goal is portfolio curation only, not an engine or registry ceiling.

Adding a compatible data-only pack or page composition requires no renderer code change, deployment or migration. Runtime capability additions require governed component/primitive/action implementation. Preview and publication consume the same pinned renderer and immutable definitions; registry discovery and selection must be dynamic. Operational permissions belong to canonical domain services, not templates or intent metadata. Existing published version references remain immutable. See [renderer assignment](../development/intake/website-renderer/EXECUTION-BRIEF.md) for the active implementation and acceptance scope.
