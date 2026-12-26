# Attendance

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Record auditable attendance decisions without collapsing daily, session, presence and participation evidence.

## Actors

Teachers, facilitators, registrars, site staff, learners and guardians.

## Capabilities

Official daily attendance, session attendance revisions, verification context, site roster and history; presence and participation are separate facts. The onsite school-day home shows today's official attendance and links to coverage, pickup and teaching.

## Business rules

No record is not absence. Facilitated attendance requires exact authorized run and independent verification explanation. Corrections require current head; preserve original revisions and replay identity. A device connection is not independent verification.

## Lifecycle

Read authorized roster/context, record decision, read persisted receipt, correct using expected head, retain history; prospective notices do not decide attendance.

## Authorization

Scoped staff grants and exact session/run authorization; personal/guardian views are purpose-bound.

## Dependencies

Instruction, SIS, identity and reporting.

## Implementation

- [instruction module](../../apps/api/src/modules/instruction)
- [sis module](../../apps/api/src/modules/sis)
- [WS-03 detailed consumer contract](../api/workstreams/ws-03/consumer-contract.md)
- [WS-05 detailed consumer contract](../api/workstreams/ws-05/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [instruction-delivery integration scenarios](../../apps/api/tests/integration/instruction-delivery.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Reconcile #86 panels and actual facilitator write/readback. Migration 0055 is canonical; do not create another attendance model. Review [active development state](../development/STATE.json) before assigning work.
