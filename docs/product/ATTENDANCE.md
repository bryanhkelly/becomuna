# Attendance

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Record auditable attendance decisions without collapsing daily, session, presence and participation evidence.

## Actors

Teachers, facilitators, registrars, site staff, learners and guardians.

## Capabilities

Official daily attendance, session attendance revisions, verification context, site roster and history; presence and participation are separate facts. The onsite school-day home shows today's official attendance and links to coverage, pickup and teaching.

The front desk, first on the Attendance page and in the registrar's menu, lists who is here, away, gone early or needs a call; signs a student in late or out early; logs calls to families; and lists students who have missed too many days. It needs migration `0258-school-office-front-desk`. Emergency contacts, households, siblings and the desk's note on a class roster need `0265-school-office-records`.

Attendance letters need migration `0268-attendance-letters-and-exit-codes` ([log](../development/log/2026-12/2026-12-30-attendance-letters-and-exit-codes.md)). A school sets the number of days missed at which it writes to a family, whether all days or only unexcused ones count, and the wording. Days are counted as the attendance concerns list counts them, from the start of the school year. A student is due only the letter for the highest number reached, and it answers the lower ones. Sending keeps the words as sent and puts the letter on the account of each guardian who would get absence notices, with a notification and email. Staff record each copy they mail, email or hand over, and see letters nobody has received. A letter sent by mistake is taken back with a reason: families stop seeing it and it can be due again.

## Business rules

No record is not absence. Facilitated attendance requires the exact authorized run. Corrections require current head; preserve original revisions and replay identity. A device connection is not independent verification.

Session attendance rules (migration `0306-classroom-connect-rooms`; one function, `session_attendance_access`, decides them for every command, the site roster and the Work queue):

- A teacher, instructor or facilitator on a session's staff records and corrects everyone's attendance while they are assigned to the class, or as an arranged substitute, until four days (96 hours) after the session ends. An assistant does not.
- Whoever is in charge of a room, or is its checked-in supervisor, records only the learners of that room, until two days after the session's planned end.
- A registrar, an administrator or the site's leader may correct it at any time.
- Nobody records their own attendance.
- An absence, excused or not, needs a reason. Someone who was there (present, late or partial) needs none.
- Whoever takes, reads or corrects a learner's attendance reads the reason given for an absence, on the session page and the site list (migration `0313-first-program`). The learner and their family do not see it there. It is no place for health details, and the form says so.
- A facilitated session still needs its exact run.

Front desk rules:

- Signing in makes an unmarked, absent or excused day late. Signing out makes it partial and closes the room the student was in. Either counts as evidence for present, late or partial, as a room arrival does.
- A student leaves only with someone their guardian named, and with nobody while a custody hold is in effect; the desk sees "do not release", never why. Only a student whose birth date in this program shows an adult leaves alone.
- Entries go back 7 days, in school time. Only the day's last entry can be removed. The attendance it replaced returns, unless someone has decided the day since.
- A student needs a call when marked absent, or not seen after their first class has started, with no family notice and nobody reached. A day nobody has marked is still not an absence.
- Missing 5% of enrolled school days is at risk, 10% is chronic absence and 20% is severe, excused or not, after 10 such days in the school year. An enrolled school day is one with an onsite class for the student, or any day their attendance was recorded. Cancelled classes and closures do not count. A day nobody marked counts as enrolled but not as missed, and is shown beside the figure. Today counts once it is marked.
- A late or partial day counts as missed when the desk's entries show the student away for half of their class time or more. The minutes are fixed when the entry is made. Time away on a school activity does not count, and a day without scheduled class time is never missed this way.
- A school can name its own attendance codes. Each stands for absent, excused absence, late or partial, so records and reports keep their meaning, and says whether the day is excused. Whoever sets up the program's catalog adds and retires them. A code is never edited, a retired code stays on its days, and marking by state alone still works. At the desk, a code decides whether the entry is excused.
- A guardian whose relationship covers custody or enrollment, or an adult student, lists up to 10 people to call when no guardian answers, in order. The office can add people, set the order and remove anyone. A guardian sees and removes only the people they added, and how many others the school holds.
- An emergency contact may collect the student only when a guardian with custody says so. That makes an ordinary pickup permission, and removing the contact as that guardian ends it. The office can never give this permission, so a contact it adds is "call only".
- A household belongs to one program and has a name, an address, a phone and members: students of the program and their guardians. A student with two homes is in two households. Whoever manages enrollment edits it, and past members stay in its history.
- Students who share a household or a current guardian are siblings at the desk. They can be signed in or out together, all or none. Each needs their own permission for the same collector, and a custody hold on one stops the whole sign-out.
- The site attendance roster shows a teacher when the desk signed a student in or out around that class, and suggests a mark. The teacher still decides the class's own attendance, and nothing marked is changed.
- Students who need a call today are in the registrar's Work queue, and each opens on that student at the front desk.
- Students and guardians see the same excusal and code as staff.
- Official attendance shows a late or partial day as excused only when every late arrival and early departure that day was excused, and shows neither when the desk recorded none.

## Lifecycle

Read authorized roster/context, record decision, read persisted receipt, correct using expected head, retain history; prospective notices do not decide attendance.

## Authorization

A place on the session's staff together with the role's delivery permission, or the office's attendance permission; exact run authorization for facilitated sessions; personal/guardian views are purpose-bound.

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
