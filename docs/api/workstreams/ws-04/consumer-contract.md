# WS-04 consumer contract

All operations use `/api/v1`, bearer authentication, canonical error bodies, and the generated `@becomuna/sdk`. Collections return `{ items, nextCursor }`; callers must paginate.

## Assignment and gradebook

- `createClassAssignment`: `POST /classes/{classId}/assignments`; creates draft assignment and immutable published-revision candidate.
- `updateDraftAssignment`: `PATCH /assignments/{assignmentId}`; `expectedRevision` controls optimistic concurrency. Published assignments are immutable.
- `publishClassAssignment`: `POST /assignments/{assignmentId}/publish`; pins instructions, recipients, gradebook item, and one evaluation per Class enrollment.
- `listMyClassSubmissions`: `GET /classes/{classId}/my-submissions`; self learner only, in the selected workspace and Class; latest attempt revisions and submission time, never class-wide submissions, feedback, or points.
- `listStaffClassAssignments`: `GET /classes/{classId}/staff-assignments`; authorized Class staff see assignment revision heads including saved drafts.
- `listClassSubmissions`: staff-only review with submitted response, verified attachment references, assignment title and an exact releasable grade revision when eligible. Use the existing authorized submission-revision file download; never expose storage paths.
- `listStaffClassGradebook`: `GET /classes/{classId}/staff-gradebook`; class-staff evaluation heads include learner, disposition and release state. The existing learner gradebook remains release-only.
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

## Flexible payload disposition

Stable response envelopes remain explicitly typed. The following nested fields
are content or evidence rather than generic business records. Their current
flexibility is intentional; it is not a guarantee of a complete kind-specific
content schema.

- `listClassCurriculumActivities` (`configuration`): Pinned curriculum activity configuration; interpret by activity kind.
- `createAssignmentSubmission` (`response`): JSON object carrying assignment-specific submitted work.
- `recordLearnerStudyActivity` (`payload`): JSON object carrying client telemetry; not verified time or mastery.
- `authorAssessmentItem` (`prompt`, `scoringKey`): Separate authored JSON objects, pinned to item version; keys are restricted.
- `authorAssessmentForm` (`configuration`): JSON object for versioned assessment configuration.
- `listFixedAssessmentItems` (`prompt`, `response`): Pinned prompt and latest learner response; revision zero has null response. Never includes scoring key.
- `listMyAssessmentResults` (`prompt`, `response`): The learner's own released results: pinned prompt, the response that was scored and the question's explanation. Never includes scoring key or criteria.
- `saveAssessmentResponse` (`response`): JSON object for the administered item; expected revision and command identity govern updates.
- `listAssessmentScoringResponses` (`prompt`, `response`, `scoringKey`): Assigned scorer only, latest submitted response and pinned prompt/key; an unassigned learner receives an empty collection.

The SQL owner commands, not flexible payload fields, establish identity,
authorization, revision, scoring and completion. Learner item reads and
scorer reads are separate projections. A scoring key may be null where no
secure-key row exists; consumers must not infer a key or expose it to learners.
The existing contracts accept generic JSON objects on authoring and response
writes; complete discriminated schemas for every activity or assessment kind
are not established. Tightening them requires a reviewed content vocabulary,
persisted-value inventory, consumer compatibility and regenerated contracts,
not an arbitrary restriction of accepted JSON.

Regression acceptance exercises exact learner prompt and response round trips,
null before answering, revision advancement, absence of scoring keys in learner
items, empty learner access to the scoring queue and exact authorized scorer
payloads. This is targeted synthetic evidence, not certification of every
content kind.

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

## Retained business scope and acceptance

The following domain requirements, stable capability references and original scenario IDs are retained from the former parallel directive. They define business scope, not an active assignment or a claim that every scenario has passed. Current source, contracts and authorized integration state govern implementation. Review discrepancies rather than silently dropping a requirement. Original directive: [historical source](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/api/workstreams/ws-04/DIRECTIVE.md).

| Coordination item                                       | Contract                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Capability/gap references                               | CAP-007; learning portion CAP-006, CAP-008, CAP-009; G01–05, G16                                                                                                                                                                                                                                                        |
| Dependencies                                            | WS-02 curriculum/enrollment; WS-03 for facilitated evidence; self-paced slice independent once enrollment exists; WS-05 consumes released learning outcomes                                                                                                                                                             |
| Single-writer module/component ownership                | extend existing learning module; assessment and completion components when required; common gradebook/evaluation for all delivery types.                                                                                                                                                                                |
| Existing operations/DB contracts to preserve or inspect | listClassAssignments, createAssignmentSubmission, listClassSubmissions, recordSubmissionGrade, releaseGradeRevision, listClassGradebook; submit_assignment, grade_submission, release_grade, start_fixed_assessment, save_assessment_response, submit_fixed_assessment; my_assignments, my_gradebook, my_participation. |

## Owned business requirements

- Learner class/lesson/next action, pinned curriculum and assets, authenticated study sessions and activity events, progress/completion calculations, verified learning time, private notes, independent practice and attempts; do not infer time from playback or attendance. Preserve source clocks and validated curriculum membership.
- Teacher assignment author/edit/publish, due dates, recipients, file refs, submissions/resubmissions, immutable evaluation revisions, rubrics/feedback/points, correction, release/excused/missing/final checkpoint under actual grading policy. Expose draft only to authorized instructor, released grades to learner/authorized guardian; all modalities share same gradebook and score semantics; separate LMS grade from academic credit and record issuance (WS-05).
- Assessment items/forms/version/release, access grants, administrations, attempts/responses/submission, scorer appointment, scoring/review/adoption/correction, accommodations and practice under actual policy. Do not expose scoring key, unreleased grades or private notes. Completion/mastery/time eligibility, correction and ordinary noncredit recognition with durable evidence; WS-05 owns formal credentials/academic awards. File metadata/authorized access through shared service WS-00 coordinates with actual first consumer; no new storage provider.

### Retained inventory from the prior complete API directive

The following original requirements remain in scope subject to the ownership boundaries above; where they overlap another workstream, consume its public contract instead of rebuilding it. Treat actual retained legacy evidence and approved canonical model as the authority for specific policies.

**Original phase D**

- Learner dashboard/work queue, own Classes, course content and pinned curriculum, lesson/activity navigation, video/media resources, study session start/end, authenticated activity events, progress and verified learning time, private notes, independent practice, course attempts and permitted repeats. Distinguish playback from reading, activity, completion and verified contact time.
- Teacher assignment create/edit/publish, due dates, recipients, instructions and files; learner submission/resubmission and revision history; evaluation, rubric, feedback, scoring, excused/missing status where retained, correction and release. Gradebook rows/items, learner/teacher scoped views, period checkpoint/final grade, aggregate calculations and policy. Support noncredit scored/graded Classes as first-class; no automatic official credit.
- Assessment item/form authoring, versioning, administration/access grant, fixed-form attempt, responses, submit, scoring/review, evidence pins, correction, accommodations and other retained modes only when authorized. Formative practice is repeatable under policy and not automatically in gradebook; assessed results require accepted review/adoption before official record. Hide scoring keys from learner payloads.
- Completion/mastery, verified learning time, outcomes, completion corrections, certificates/recognitions and eligibility evidence. Execute asynchronous learning from authenticated study to submission/assessment, grade/release/correction and completion; verify the learner and authorized guardian see only released/authorized information, private notes remain private, timestamps cannot go backwards, wrong curriculum activity is denied and evidence remains immutable.

## Required executed SDK journeys

The following are minimum ordinary business journeys, not exhaustive endpoint lists. Use real synthetic roles and real persistence. Preserve previously verified references and map every missing retained verb to a test.

- **API-E2E-03 / WS04-01**: teacher publishes assignment to active noncredit Class, learner submits/resubmits through SDK, teacher scores with expected head, retries safely, corrects and releases; learner/authorized guardian sees only released result; readback revisions, pins and audit. Same key/different payload conflict, stale head rejected, unrelated learner denied, no credit created. Preserve REF-03/04.

- **API-E2E-04 / WS04-02**: authenticated learner starts study, accesses pinned curriculum, records valid activities and ends, computes progress/verified time; reject backward clock and wrong activity/other learner; private notes learner-only. Check evidence immutability and ordinary completion correction.

- **WS04-03**: fixed-form assessment administration, access grant, attempt, save/submit, score and authorized review/adoption; verify pinned delivered item and response/result evidence, reject wrong attempt, expired scorer, learner key exposure and duplicated result. Practice not automatically gradebook or credit.

- **WS04-04**: credit-mode Class and noncredit workshop use same gradebook, grade release and completion paths; distinguish score, competency, completion and verified contact time. Deliver read projection for learner/teacher and separately authorized guardian; no school-specific hard requirement for community program.

## Downstream handoff and boundaries

Provide WS-05 official grade/adoption inputs, immutable grade checkpoints, time evidence and eligibility contract; WS-07 assignment reminders and release notification intent; WS-09 source observations/progress definitions. Do not create academic credit or transcript. Coordinate WS-02 curriculum authority and WS-03 actual participation; reuse source evidence instead of copying.
