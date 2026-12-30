# Student information

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Support institutional student operations and restricted care decisions.

## Actors

Registrars, school administrators, authorized student-care staff, learners and guardians.

## Capabilities

Academic years and terms, student placement, custody, student health/support, safeguarding and conferences. Field trips, guardian health updates, school-to-school records transfer, diploma issue and revoke, public website inquiry intake, and the onsite school-day home.

## Business rules

Institutional records are distinct from community enrollment. Guardian relationships do not automatically authorize every restricted record. Safeguarding and private care information require purpose-specific authority and confidentiality. A safeguarding team member who is or was the learner's guardian, or whom a safety alert is about, is never told of it and cannot find or open it. An organization turns safety alerts on only after a qualified review, and only with two safeguarding team members.

The next rules need migration `0224-child-safety-workflows` ([log](../development/log/2026-12/2026-12-28-child-safety-workflows.md)):

- A learner of any age, or a guardian whose current authority over the learner covers instruction, may let one teacher, instructor or grader of a class the learner is in see the learner record until a set time, at most a year and no later than the class or the teacher's time in it, and may take it back sooner ([join and share screens](../development/log/2026-12/2026-12-30-join-and-share-screens.md)). Enrolling in a class shares nothing by itself. A learner does this in My Learning under Records, a guardian on the child's My Family page; the form offers only teachers the record can be shared with now. The teacher's class roster says until when each learner shares with them, and nothing about shares with other teachers.
- A guardian whose current authority over a child includes custody says who may collect them, on the child's My Family page: themself, or an adult by the legal name on their ID, how they know the child and an optional last day. No ID number is asked for or kept. Guardians see and stop only the people they added. Nobody is added while a custody hold is in effect.
- A custody hold blocks release to everyone. Lifting it takes two safeguarding team members: one gives the basis and the evidence, another approves. The person who asked can only take the request back. Someone who is or was the child's guardian does neither. Only the program that recorded the hold can lift it.
- A safeguarding report nobody has taken up is raised again with the people who may review it after one hour, four hours and each full day. After a day, or as soon as nobody is left to review it, the people who manage the organization or program are told that a report is waiting, never what it says or whom it is about.
- A learner's safety alert is raised sooner: after fifteen minutes, one hour, four hours and each full day, and managers are told after four hours. Once it is taken up, a learner's message left unanswered is raised after one hour, four hours and each full day; managers are told after four hours, or at once if the person who took it up can no longer open it.
- A family's health update, a support referral and a request to lift a custody hold tell the people who can act, and the answer goes to the person who asked. Someone who is or was the learner's guardian is not asked to act. What still waits is raised after one day, three days and each week; managers are told from the third day, or at once when nobody can act.
- A child's health visit is told to the guardians with health authority, without saying what it records. Nobody is told of an adult's visit, or of a child's while a safeguarding report or case about the child is open.

The next rules need migration `0230-safety-roles-and-reporting` ([log](../development/log/2026-12/2026-12-28-safety-roles-and-reporting.md)):

- A manager of the organization gives three roles, for the whole organization or one program: safeguarding team (safety reports, cases and custody holds), health staff (health updates and visits) and support coordinator (support referrals and plans). Each opens only its own records. These and the finance role go only to adults: a birth date in one of the organization's program profiles must show it, and dates that disagree, a date held only by another organization or no date at all are refused. Who gave the role is kept.
- A program takes safety reports only while safety reporting is on. A manager of the organization turns it on once two people who can sign in are on the program's safeguarding team, recording who reviewed its reporting duties and emergency procedures, in which role and when. Turning it off stops new reports; the team keeps the ones it has.

The next rules need migration `0267-student-care-records` ([log](../development/log/2026-12/2026-12-30-student-care-records.md)):

- **Behavior.** Support staff record what one student did, what the school did about it, and each family contact. An incident is finished only after an action is recorded, and "No further action" is one. Nothing is added to a finished incident. One recorded by mistake comes off the record with a reason. Nobody sees or records incidents about their own child. Families do not see incidents on their pages; the school tells them.
- **Allergies and conditions.** Health staff add each alert, say what to do, and choose whether the front desk sees it. The desk sees only those alerts, never the rest of the health record.
- **Immunizations.** Each school enters the immunizations its own state requires, with the number of doses and the grades. A student is complete, exempt, due by a date, or missing. An exemption or due date stops counting the day after it ends. A student whose grade is unknown is held to every requirement. Correcting a record keeps the earlier one.
- **Medicine.** Health staff record a signed permission: the medicine, dose, instructions, who signed and its dates, for at most 400 days. A dose needs a permission that covers its time, and is refused if it is sooner than the hours allowed between doses. A dose refused or missed needs a reason. A mistaken dose comes off the record with a reason.
- **Families.** A guardian whose current authority covers health reads the alerts, immunizations and medicine each school holds for their child. They cannot change them; they send a health update instead.

Leaving a program needs migration `0268-attendance-letters-and-exit-codes` ([log](../development/log/2026-12/2026-12-30-attendance-letters-and-exit-codes.md)) for these rules:

- Staff choose why a student left from a standard list, the same at every school. The reason says whether the student transferred, and a transfer names the new school.
- A school enters its own state's withdrawal codes and the standard reason each one means. Becomuna supplies no state's codes. Staff then choose the code, which brings its reason.
- Codes are retired, not edited, and a student who left keeps the code used. A reason or code can be corrected later, but a transfer cannot become a withdrawal.
- The School year page lists who left in a period and who has no reason, or no code when the school has codes.

## Lifecycle

Create academic context and student placement; manage authorized corrections, conference booking/preparation/completion and restricted care lifecycle. A registrar proposes, authorizes, invites and records a field trip; a guardian signs or declines; a learner sees assigned trips. A guardian sends a health update for registrar review. A guardian requests a records transfer to a named destination; the registrar records the secure handoff. A registrar issues a diploma from an approved graduation decision and may revoke it with a reason.

At year end a registrar moves whole grades to the next school year: promote, keep in the same grade, graduate or leave out, with exceptions for single students. The request names each student and the grade the registrar saw; if any has changed, nobody is moved. Promoting and keeping place the student in the next year on the same enrollment from its first day. Graduating completes the enrollment, from the year's last day and once the student has no open class; it does not approve graduation or issue a diploma. The whole rollover can be undone until the new year has attendance or one of its students has changed. This needs migration `0266-school-year-rollover`.

## Authorization

Operation and subject authority, protected commands, scoped note visibility and denial without existence leakage.

## Dependencies

Identity, enrollment, attendance, academic records and communications.

## Implementation

- [sis module](../../apps/api/src/modules/sis)
- [conferences module](../../apps/api/src/modules/conferences)
- [workspaces module](../../apps/api/src/modules/workspaces)
- [WS-05 detailed consumer contract](../api/workstreams/ws-05/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [reference-workflows integration scenarios](../../apps/api/tests/integration/reference-workflows.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Reconcile site selection boundaries and any unaccepted safeguarding candidate against current source; never mark all restricted workflows accepted from route presence. Review [active development state](../development/STATE.json) before assigning work.
