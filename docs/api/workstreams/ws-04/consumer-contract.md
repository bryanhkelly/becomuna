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

## WS-09 operational source-fact handoff

The following is a schema-grounded inventory of authoritative operational facts, not a reporting API or a metric definition. Each row identity is the named table's primary key; the listed fields describe join keys, state, timestamps and correction lineage. Use the current canonical model, verified owner commands and authorized reporting contracts. Do not read protected tables directly from a browser or general-purpose reporting endpoint.

Each fact has a database `created_at` record timestamp; use the explicit effective, occurrence, submitted, issued or decided timestamp for its business time. Preserve UTC instants and site timezone for local dates. Resolve organization/operation/site/Class through the stated owner lineage and temporal associations, not by duplicating fact rows across every affiliation. Reporting freshness, as-of history, denominator rules, permitted dimensions and disclosure decisions belong to WS-09. Raw person/contact identifiers and sensitive payloads are restricted; use aggregate/authorized projections with applicable consent and reporting grants. No real provider delivery, verified contact time, credit or cash movement may be inferred from intent or client telemetry.

- `learner_study_sessions`: One client-observed study interval; estimated seconds are not verified contact time. Source fields: `id`, `class_enrollment_id`, `started_at`, `last_activity_at`, `ended_at`, `estimated_active_seconds`, `state`.
- `learner_activity_events`: Activity telemetry with replay identity, not mastery or attendance. Source fields: `id`, `class_enrollment_id`, `activity_id`, `study_session_id`, `event_kind`, `occurred_at`, `client_event_key`.
- `activity_completions`: Activity completion fact. Use actual published/adopted curriculum context. Source fields: `id`, `class_enrollment_id`, `activity_id`, `completed_at`, `basis`.
- `verified_learning_time`: Authorized time decision; preserve method, evidence, effective date, actor and correction. Source fields: `id`, `enrollment_id`, `class_enrollment_id`, `source_key`, `occurred_on`, `minutes`, `methodology`, `attendance_id`, `evidence_id`, `verified_by`, `verified_at`, `decision`, `supersedes_id`, `is_current`.
- `assignment_revisions`: Published assignment revision, not an evaluation. Source fields: `id`, `assignment_id`, `revision`, `due_at`, `published_at`.
- `submission_revisions`: Work submission history. Do not use response content as a generic report field. Source fields: `id`, `submission_id`, `revision`, `submitted_at`.
- `assessment_attempts`: Attempt grain, independent of finalized result and official grade. Source fields: `id`, `administration_id`, `class_enrollment_id`, `class_id`, `attempt_no`, `state`, `started_at`, `submitted_at`, `purpose`.
- `assessment_results`: Finalized result revision; use assessment_result_score_pins to preserve exact item-score evidence. Source fields: `id`, `attempt_id`, `revision`, `points`, `max_points`, `finalized_at`, `evaluator_id`.
- `evaluation_revisions`: Exact common gradebook revision, released visibility only for ordinary learner/guardian readers. Source fields: `id`, `evaluation_id`, `class_enrollment_id`, `class_id`, `revision`, `submission_revision_id`, `assessment_result_id`, `points`, `state`, `evaluator_id`, `recorded_at`, `released_at`, `disposition`.
- `class_outcomes`: Separate outcome/decision grain; completion requires applicable policy and evidence. Noncredit outcomes do not create formal credit. Source fields: `id`, `class_enrollment_id`, `class_id`, `kind`, `completion_policy_version_id`, `actor_id`, `decided_at`, `supersedes_id`, `is_current`.
- `class_completion_policies`: Applicable completion policy interval; preserve published version rather than recomputing history against current rules. Source fields: `id`, `class_id`, `policy_version_id`, `valid_from`, `valid_to`.

Use class_enrollments to resolve learner/deployment/operation and pinned curriculum lineage. Private lesson notes, unreleased grades, scorer keys and raw assessment responses are not broad reporting inputs. Preserve decimal points/minutes, release state and current outcome revision.
