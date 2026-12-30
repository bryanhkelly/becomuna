# Attendance

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Record auditable attendance decisions without collapsing daily, session, presence and participation evidence.

## Actors

Teachers, facilitators, registrars, site staff, learners and guardians.

## Capabilities

Official daily attendance, session attendance revisions, verification context, site roster and history; presence and participation are separate facts. The onsite school-day home shows today's official attendance and links to coverage, pickup and teaching.

The front desk, on the Attendance page, lists who is here, away, gone early or needs a call; signs a student in late or out early; logs calls to families; and lists students who have missed too many days. Its database functions are a [candidate](../../packages/database/schema/candidates/school-office-front-desk.sql) without a migration number, so it does not work in any environment yet.

## Business rules

No record is not absence. Facilitated attendance requires exact authorized run and independent verification explanation. Corrections require current head; preserve original revisions and replay identity. A device connection is not independent verification.

Front desk rules:

- Signing in makes an unmarked, absent or excused day late. Signing out makes it partial and closes the room the student was in. Either counts as evidence for present, late or partial, as a room arrival does.
- A student leaves only with someone their guardian named, and with nobody while a custody hold is in effect; the desk sees "do not release", never why. Only a student whose birth date in this program shows an adult leaves alone.
- Entries go back 7 days, in school time. Only the day's last entry can be removed. The attendance it replaced returns, unless someone has decided the day since.
- A student needs a call when marked absent, or not seen after their first class has started, with no family notice and nobody reached. A day nobody has marked is still not an absence.
- Missing 5% of recorded days is at risk and 10% is chronic absence, excused or not, once 10 days are recorded in the school year.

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
