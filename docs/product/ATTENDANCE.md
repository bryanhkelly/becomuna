# Attendance

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Record auditable attendance decisions without collapsing daily, session, presence and participation evidence.

## Actors

Teachers, facilitators, registrars, site staff, learners and guardians.

## Capabilities

Official daily attendance, session attendance revisions, verification context, site roster and history; presence and participation are separate facts. The onsite school-day home shows today's official attendance and links to coverage, pickup and teaching.

The front desk, first on the Attendance page and in the registrar's menu, lists who is here, away, gone early or needs a call; signs a student in late or out early; logs calls to families; and lists students who have missed too many days. It needs migration `0258-school-office-front-desk`.

## Business rules

No record is not absence. Facilitated attendance requires exact authorized run and independent verification explanation. Corrections require current head; preserve original revisions and replay identity. A device connection is not independent verification.

Front desk rules:

- Signing in makes an unmarked, absent or excused day late. Signing out makes it partial and closes the room the student was in. Either counts as evidence for present, late or partial, as a room arrival does.
- A student leaves only with someone their guardian named, and with nobody while a custody hold is in effect; the desk sees "do not release", never why. Only a student whose birth date in this program shows an adult leaves alone.
- Entries go back 7 days, in school time. Only the day's last entry can be removed. The attendance it replaced returns, unless someone has decided the day since.
- A student needs a call when marked absent, or not seen after their first class has started, with no family notice and nobody reached. A day nobody has marked is still not an absence.
- Missing 5% of enrolled school days is at risk, 10% is chronic absence and 20% is severe, excused or not, after 10 such days in the school year. An enrolled school day is one with an onsite class for the student, or any day their attendance was recorded. Cancelled classes and closures do not count. A day nobody marked counts as enrolled but not as missed, and is shown beside the figure. Today counts once it is marked.
- A late or partial day counts as missed when the desk's entries show the student away for half of their class time or more. The minutes are fixed when the entry is made. Time away on a school activity does not count, and a day without scheduled class time is never missed this way.
- A school can name its own attendance codes. Each stands for absent, excused absence, late or partial, so records and reports keep their meaning, and says whether the day is excused. Whoever sets up the program's catalog adds and retires them. A code is never edited, a retired code stays on its days, and marking by state alone still works. At the desk, a code decides whether the entry is excused.
- Students who need a call today are in the registrar's Work queue, and each opens on that student at the front desk.
- Students and guardians see the same excusal and code as staff.
- Official attendance shows a late or partial day as excused only when every late arrival and early departure that day was excused, and shows neither when the desk recorded none.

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
