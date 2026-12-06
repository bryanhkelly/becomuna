# Assessment and gradebook

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Evaluate learning using shared scored/graded evidence across credit and noncredit offerings.

## Actors

Learners, teachers, appointed scorers and authorized reviewers.

## Capabilities

Assignments, submissions, grading revisions, released gradebook, assessment items/forms, administration, scoring, review and adoption.

## Business rules

Published assignments and assessment versions are immutable. Corrections require current head and reason. Only released grades are learner/guardian-visible. Scoring keys stay private; appoint scorers explicitly. Released learning evidence is not automatically official credit.

## Lifecycle

Author/publish, submit attempts, score and revise, finalize/review/adopt where required, release and read back.

## Authorization

Class membership, teacher grant, appointed scorer/reviewer and guardian purpose authority.

## Dependencies

Learning, programs, SIS and credentials.

## Implementation

- [learning module](../../apps/api/src/modules/learning)
- [WS-04 detailed consumer contract](../api/workstreams/ws-04/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [learning-journeys integration scenarios](../../apps/api/tests/integration/learning-journeys.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Verify credit and noncredit journeys and score/release isolation; official academic issuance remains separately controlled. Review [active development state](../development/STATE.json) before assigning work.
