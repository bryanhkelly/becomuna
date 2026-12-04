# WS-04 consumer contract

All operations use `/api/v1`, bearer authentication, canonical error bodies, and the generated `@becomuna/sdk`. Collections return `{ items, nextCursor }`; callers must paginate.

## Assignment and gradebook

- `createClassAssignment`: `POST /classes/{classId}/assignments`; creates draft assignment and immutable published-revision candidate.
- `updateDraftAssignment`: `PATCH /assignments/{assignmentId}`; `expectedRevision` controls optimistic concurrency. Published assignments are immutable.
- `publishClassAssignment`: `POST /assignments/{assignmentId}/publish`; pins instructions, recipients, gradebook item, and one evaluation per Class enrollment.
- `createAssignmentSubmission`: appends a new attempt for each idempotency identity. A changed payload with the same key conflicts.
- `recordSubmissionGrade`: records a revision; corrections require a reason and the current `expectedHead`.
- `releaseGradeRevision`: releases only the latest finalized revision. Learners and authorized guardians see released values only.

## Self-paced learning

- `startLearnerStudy`, `recordLearnerStudyActivity`, `endLearnerStudy`: client telemetry is authenticated and bounded, but is not verified contact time.
- `completeLearnerActivity`: accepts durable completion only when the authenticated study contains a matching `completed` event.
- `listClassCurriculumActivities`: exposes only curriculum pinned to the learner's Class and the permitted asset IDs.
- `getClassLearningProgress`: returns completion counts, telemetry duration, and independently verified learning minutes.
- `savePrivateLessonNote` and `listPrivateLessonNotes`: learner self only; notes are not educator feedback and are absent from guardian projections.

## Assessment

- `authorAssessmentItem`/`publishAssessmentItem`: authored scoring keys remain private and are never included in learner item reads.
- `authorAssessmentForm`/`publishAssessmentForm`: published versions pin item versions and their order.
- `createAssessmentAdministration`/`openAssessmentAdministration`: Class-scoped availability and formative/assessed purpose.
- `grantAssessmentAccess`: time-limited restricted-administration access.
- `appointAssessmentScorer` is the prerequisite for scorer reads and item-score writes.
- `listAssessmentScoringResponses` is scorer-only and is the sole WS-04 route that returns scoring keys.
- `finalizeAssessmentResult` pins the latest response and item-score revision for every administered item.
- `reviewAssessmentResult` accepts, returns, or rejects a specific finalized result.
- `adoptAssessmentResultIntoGradebook` requires accepted review and creates the same canonical gradebook/evaluation structures used by assignments. It does not award academic credit.

## Downstream ownership

- WS-02 owns curriculum adoption and enrollment eligibility.
- WS-03 owns facilitated participation evidence.
- WS-05 owns official academic adoption, credit, and transcript issuance.
- WS-07 consumes release/publication events but is not called synchronously by WS-04.
- WS-09 consumes released grades, outcome evidence, and verified-time source facts; it does not calculate domain state.
- WS-00 coordinates the forward migration, primary readiness ledger, shared file contract, and final combined generation.
