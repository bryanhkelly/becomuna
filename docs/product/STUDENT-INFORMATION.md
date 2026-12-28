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

The next rules need the unregistered candidate `child-safety-workflows` ([log](../development/log/2026-12/2026-12-28-child-safety-workflows.md)) and are not live until it is allocated and applied:

- A guardian whose current authority over a child includes custody says who may collect them, on the child's My Family page: themself, or an adult by the legal name on their ID, how they know the child and an optional last day. No ID number is asked for or kept. Guardians see and stop only the people they added. Nobody is added while a custody hold is in effect.
- A custody hold blocks release to everyone. Lifting it takes two safeguarding team members: one gives the basis and the evidence, another approves. The person who asked can only take the request back. Someone who is or was the child's guardian does neither. Only the program that recorded the hold can lift it.
- A safeguarding report nobody has taken up is raised again with the people who may review it after one hour, four hours and each full day. After a day, or as soon as nobody is left to review it, the people who manage the organization or program are told that a report is waiting, never what it says or whom it is about.
- A learner's safety alert is raised sooner: after fifteen minutes, one hour, four hours and each full day, and managers are told after four hours. Once it is taken up, a learner's message left unanswered is raised after one hour, four hours and each full day; managers are told after four hours, or at once if the person who took it up can no longer open it.
- A family's health update, a support referral and a request to lift a custody hold tell the people who can act, and the answer goes to the person who asked. Someone who is or was the learner's guardian is not asked to act. What still waits is raised after one day, three days and each week; managers are told from the third day, or at once when nobody can act.
- A child's health visit is told to the guardians with health authority, without saying what it records. Nobody is told of an adult's visit, or of a child's while a safeguarding report or case about the child is open.

## Lifecycle

Create academic context and student placement; manage authorized corrections, conference booking/preparation/completion and restricted care lifecycle. A registrar proposes, authorizes, invites and records a field trip; a guardian signs or declines; a learner sees assigned trips. A guardian sends a health update for registrar review. A guardian requests a records transfer to a named destination; the registrar records the secure handoff. A registrar issues a diploma from an approved graduation decision and may revoke it with a reason.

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
