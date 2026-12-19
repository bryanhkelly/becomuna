# Launch and publication

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Configure community sites and publish authorized, branded public experiences.

## Actors

Organization/site leaders, launch operators, brand administrators and public visitors.

## Capabilities

Tasks, dependencies, requirements, qualification, evidence, brand and website versions, previews, publication and Go Links.

Launch Studio is a guided setup that opens with forms. Its sections are Site details, Website and brand, Your team, Programs and classes, and Opening readiness. Site details (in person or online, address, what the site is, community served, public contact and current website) are the same details as in site settings, saved by one command (`updateSiteSetupDetails`), so a save in either place shows in both. The other sections point to the page that owns them. A "Set up with" toggle inside Launch Studio switches to the assistant, and the choice is remembered in the browser. The assistant (Gloo) version has eleven sections, each a private brief: Your site, Delivery, Network, Website and brand, Programs, Faculty and staff, Outreach, Enrollment, Operations, Readiness and Handoff to operations. Each is a conversation, and each section's form on the launch overview remains the way to answer without it. Some facts are collected only by the assistant. `/site/new` lands on Launch Studio.

## Business rules

A conversation turn is append-only. The assistant's suggested answers become a proposal that a person adds to the brief or declines; the assistant cannot confirm a fact, change an approved decision or write outside its section. A section has at most one reply in flight, and an organization at most 200 assistant replies in any 24 hours. A reply that may have reached the provider without an answer is recorded as uncertain and not retried automatically. Task dependencies are acyclic. Publish immutable snapshots; public reads expose only active publication. Preview token is purpose-bound, revocable and not a bearer credential. Keep Brentwood as authenticated product authority; public partner branding is a distinct surface.

## Lifecycle

Establish site, evaluate requirements, prepare/version brand and content, preview, publish, withdraw/revoke.

## Authorization

Scoped site administration; anonymous public resolution only via canonical approved contracts.

## Dependencies

Identity, programs, resources, professional profiles and communications.

## Implementation

- [launch module](../../apps/api/src/modules/launch), including the [section conversations](../../apps/api/src/modules/launch/conversation-service.ts) and the [platform assistant](../../apps/api/src/launch-conversation-assistant.ts)
- [Launch Studio page](../../apps/web/src/pages/launch-studio-page.tsx), rendering Brentwood's `LaunchStudioPage`
- [organization module](../../apps/api/src/modules/organization), including site setup details (migration `0148-launch-studio-site-setup`)
- [shared site details hook](../../apps/web/src/lib/site-setup-details.ts), used by Launch Studio and site settings
- [WS-06 detailed consumer contract](../api/workstreams/ws-06/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [launch-workflows integration scenarios](../../apps/api/tests/integration/launch-workflows.test.ts), the [section conversation scenario](../../apps/api/tests/integration/launch-conversation.test.ts), the [site setup details scenario](../../apps/api/tests/integration/site-setup-details.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Friendly URL #55 and managed Go Link #56 require coordinated reconciliation and migration allocation. Review [active development state](../development/STATE.json) before assigning work.

## Declarative public website composition

The renderer owns supported rendering capabilities; the registry owns available, versioned declarative definitions; the website specification owns composition, information architecture, selected identities and content/action bindings. Distinguish a site design pack (visual language/defaults), reusable page composition (ordered regions and component tree), governed component/variant definitions (implemented capabilities), and intent metadata (recommendation, not executable dispatch). A page can combine multiple purposes. Neither ten nor fifteen page intents is a runtime vocabulary or an exhaustive catalog. The fewer-than-20 design-pack goal is portfolio curation only, not an engine or registry ceiling.

Adding a compatible data-only pack or page composition requires no renderer code change, deployment or migration. Runtime capability additions require governed component/primitive/action implementation. Preview and publication consume the same pinned renderer and immutable definitions; registry discovery and selection must be dynamic. Operational permissions belong to canonical domain services, not templates or intent metadata. Existing published version references remain immutable. See [renderer assignment](../development/intake/website-renderer/EXECUTION-BRIEF.md) for the active implementation and acceptance scope.
