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

A practice quiz whose questions all have an answer key shows its score, answers and explanations to the learner when it is handed in (migration `0313-first-program`). It stays out of the gradebook. A practice quiz with a written answer, or one that asks for a review, waits for the teacher, and a graded one for its release.

A teacher, instructor or grader reads the work submitted in a class while they are assigned to it, with no separate grant; that ends with the assignment. Grading and the full gradebook still need their own grant. (Product-owner decision, December 28, issue #34.) An administrator gives the grading grant on the learner's record, Learning, Gradebook sharing, also for a learner who registered themselves and holds no role. A teacher without it is told so when a grade is refused.

An appointed scorer may have choice and number answers scored from the key; blanks, unreadable numbers and written answers stay for a person. Scores already recorded are not replaced. A learner who leaves a started assessment goes on with the same attempt. A teacher may choose to have work recorded as missing once it is past due by a time they set: only work due after they turned it on, with no submission, grade or open reopening, recorded in their name while they still teach the class. ([returning work and scoring from the key](../development/log/2026-12/2026-12-28-returned-work-and-keyed-scoring.md))

A grade adds up total points or weighted categories. A category may drop its lowest scores and always keeps one; one with nothing graded leaves its weight to the others. In a weighted grade, scored work without a category is named and must be placed before a final grade. Work marked as extra credit adds its points without raising the points possible, may take a grade past 100%, and costs nothing when not done; in a weighted grade it counts once its category has other graded work. ([categories, not yet released](../development/log/2026-12/2026-12-30-gradebook-categories-candidate.md))

A rubric's criteria add up to the points of the work, and a grade given on it is the sum of its criterion scores. Learners see the criteria before they hand work in. A rubric that changes never alters scores already given. ([rubrics, not yet released](../development/log/2026-12/2026-12-30-gradebook-rubrics-candidate.md))

A class whose course came from a curriculum plan starts with that plan's assignments, rubrics, quizzes and grading rules. Teachers choose what to use and when; see [Curriculum Studio](CURRICULUM-STUDIO.md).

Published work can be corrected without losing what was handed in or recorded, and its points never go below a score already given. Assignments and offline work can be removed from a class and put back; while removed they are hidden from learners and do not count. An assignment for the whole class also goes to learners who join while it is open, and work already past due when they join never counts as missing. Comments on parts of a submission are shown once its grade is released or the work is returned. ([published work, not yet released](../development/log/2026-12/2026-12-30-gradebook-published-work.md))

Extra days for a learner give a later date, by the school's calendar, for each assignment of the class that is still open and for those published, given to them or moved afterwards. Choosing fewer days takes no date back, and work already late is opened by hand. A later date given before the due time is a due date and not work opened again. Extra days do not reach quizzes: a quiz closes at the same time for everyone.

A teacher copies an assignment's title and instructions, and a rubric's criteria, from another class they teach. Files, due dates and points are not copied.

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
