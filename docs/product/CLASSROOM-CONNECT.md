# Classroom Connect

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Coordinate facilitated instruction across presenter, room and learner devices.

## Actors

Assigned primary facilitator, teacher, participants and authorized device users.

## Capabilities

Run opening/closure, pairing, classroom display, activity release, responses and device recovery. Supervised rooms add staff duty, learner room presence from the Class roster, handoff and authorized pickup.

## Business rules

A facilitated run requires the authorized checked-in primary. Pairing or device contact does not prove attendance. Room presence is not attendance; the room roster is the current Class enrollment for the session sharing the supervision block's event, visible only to staff assigned to that block. Supervision applies only where a block exists, so adult classes carry no child-custody steps. A facilitated run opens only for the facilitator who is the checked-in primary on the block for the session's room; the facilitator console establishes the block, assigns eligible staff (current assignment and eligibility decision covering the session) and accepts a checked-in backup's handoff. Activity release and assisted responses preserve actor attribution. Do not create a second meeting/session engine.

## Lifecycle

Schedule occurrence, plan activities from the adopted curriculum, rehearse authorized video, start run, open pairing, present synchronized media, release activity, collect responses, disconnect/close, finish run.

## Authorization

Resource and run membership, authorized staff and scoped device connections; conceal unauthorized resources.

## Dependencies

Learning, scheduling, attendance and communications.

## Implementation

- [instruction module](../../apps/api/src/modules/instruction)
- [WS-03 detailed consumer contract](../api/workstreams/ws-03/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [instruction-delivery integration scenarios](../../apps/api/tests/integration/instruction-delivery.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Verify projector recovery and actual attendance commands; the historical Classroom Connect branch ancestry alone is insufficient. Review [active development state](../development/STATE.json) and the [WS-CLASSROOM-CONNECT traceability](../development/work/CLASSROOM-CONNECT.md) before assigning work.
