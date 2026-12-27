# Messaging and collaboration

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Enable authorized internal collaboration and separate external communication delivery.

## Actors

Learners, guardians, instructors, group members, moderators and communications operators.

## Capabilities

Threads, replies, read state, contextual Class/lesson/Study Group correspondence, notifications, campaign intent and surveys.

## Business rules

One message engine. Study Groups own membership and lifecycle, not separate message storage. Explicit recipients and dynamic membership are distinct. Organization access alone does not authorize correspondence. Staff write to staff of the same organization and to the learners and guardians their role covers; guardians to their child and the child's staff; adult learners to their staff, guardians and adult classmates. A learner under 18, or with no birth date on file, never writes privately with another learner. When the relationship ends, both can read and neither can send. Anyone can report a message; staff cannot be blocked. Notifications name nobody. Notification intent is not provider delivery. Optional notification email and digests carry a one-click unsubscribe link to a public page as well as the unsubscribe headers.

## Lifecycle

Create authorized context/thread, send/reply, read, moderate or close; campaign consent/suppression and provider evidence follow their own lifecycle.

## Authorization

Current context membership, private participants and purpose-bound guardian authority; preserve confidential survey identity.

## Dependencies

Identity, instruction, programs, study groups and reporting.

## Implementation

- [communications module](../../apps/api/src/modules/communications)
- [study-groups module](../../apps/api/src/modules/study-groups)
- [crm module](../../apps/api/src/modules/crm)
- [surveys module](../../apps/api/src/modules/surveys)
- [WS-07 detailed consumer contract](../api/workstreams/ws-07/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [communications-journeys integration scenarios](../../apps/api/tests/integration/communications-journeys.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Reconcile #84 and verify COM scenarios with independent fixtures; external provider acceptance is separate. Review [active development state](../development/STATE.json) before assigning work.
