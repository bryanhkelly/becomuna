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
