# Identity and organizations

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Authenticate people and organize authority across providers, sites and networks.

## Actors

Platform and organization administrators, staff, learners and guardians.

## Capabilities

Identity invitations, verified identity binding, role assignments, scoped organizations/operations/sites, guardian authority and networks.

## Business rules

The authenticated actor never changes when a represented person is selected. Scope headers narrow selection; they do not grant permission. Guardian authority is purpose-bound. Organization administration does not imply every domain grant.

## Lifecycle

Invite, verify and activate identities; assign or revoke scoped authority; select workspace independently of identity.

## Authorization

Verified token binding, restricted database context and concealed unauthorized resources.

## Dependencies

Programs, SIS, communications and every protected domain.

## Implementation

- [identity module](../../apps/api/src/modules/identity)
- [organization module](../../apps/api/src/modules/organization)
- [workspaces module](../../apps/api/src/modules/workspaces)
- [WS-01 detailed consumer contract](../api/workstreams/ws-01/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [organization-journeys integration scenarios](../../apps/api/tests/integration/organization-journeys.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Explicit versus inferred site propagation and bounded operation expansion remain active scope work. Review [active development state](../development/STATE.json) before assigning work.
