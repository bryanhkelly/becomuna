# WS-04 implementation handoff (partial, not accepted)

Updated December 3, 2026. This records actual progress, not production or full-domain acceptance. Recheck current main and the latest GitHub Actions run before integration.

## Implemented source correction

- Existing `listClassAssignments`, `createAssignmentSubmission`, `listClassSubmissions`, `recordSubmissionGrade`, `releaseGradeRevision`, and `listClassGradebook` remain canonical learning operations. No new operationId, route, generated SDK, or migration has been introduced by this pass.
- `apps/api/src/modules/learning/repository.ts`: `learningClasses` now returns the **class enrollment ID** as its paging cursor rather than assuming the displayed class ID is the ordering key; `teachingClasses` exposes the class cursor.
- `apps/api/src/modules/learning/service.ts`: authenticated submission and grading lookups paginate through all authorized Classes and all assignment/submission rows, rather than stopping at 100. Grade readback now also locates the submission through the same authorized paging projection.
- `apps/api/tests/learning-pagination.test.ts`: isolated query-boundary tests cover a learner's 101st Class and assignment and an instructor's 101st submission. These test query pagination, **not** authenticated HTTP/SDK/PG18 persistence. Do not count them as WS04-01 acceptance.
- Source commits: `cb5ac7b`, `a7e1582`, `6042ea4`, `65b0657`, `6443591`, `1b65511`, `1be1466`. Changes were made to main with blob-SHA checks; no force push or shared file mutation by WS-04.

## Acceptance distinctions

| Capability / scenario                                       | Existing actual implementation                                                  | Executed by this pass                               | Remaining                                                                                                       |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| CAP-007 / WS04-01 assignments, submission, scoring, release | Existing learner/teacher API and SQL commands, with paginated lookup correction | Source committed; unit regression added, CI pending | Authoring/publishing command and full graded zero-session SDK journey with independent readback                 |
| CAP-006 / WS04-02 self-paced study                          | Not established                                                                 | No                                                  | Authenticated study/activity commands, source-clock/time validation, private notes, completion and corrections  |
| CAP-008 / WS04-03 fixed-form assessment                     | Restricted SQL commands exist                                                   | No                                                  | HTTP operations, SDK generation, item-safe read projections, scorer review/adoption and negative execution      |
| CAP-009 / WS04-04 shared gradebook and completion           | Existing released learner gradebook, noncredit reference fixture                | No new executed journey                             | Credit/noncredit lifecycle, authorized guardian, final checkpoint, durable completion without academic issuance |

No live Neon HTTP operation or independent database readback was executed in this pass. Local authenticated SDK journey, PG18 SQL scenarios and Neon HTTP replay are **unverified**, not passed. Existing historical reference tests do not constitute new verification of these changes.

## WS-00 coordination

See [issue #11](https://github.com/bryanhkelly/becomuna/issues/11) for missing assignment-authoring and study contracts, assessment read/authoring interfaces, shared migration, OpenAPI/SDK and permissions coordination. WS-00 owns shared integration and any forward migration; WS-04 must not directly create a separate SQL engine or apply the primary migration. Consume WS-02 curriculum/eligibility and WS-03 participation via public contracts. WS-05 owns official credit and transcript; WS-07 notifications; WS-09 metrics/disclosure. No Sections/Class Versions.

## Concrete blockers

- `WS04-B01`: dependency WS-00 / approved secure authoring and self-paced commands; attempted security contract inspection; affects WS04-01 author/publish and WS04-02; continued paginated submission and grading correction; remaining secure contracts and migration if required; owner WS-00 integration with WS-04 domain owner.
- `WS04-B02`: dependency approved disposable runtime/credentials and SDK generation from combined current source; attempted repository/CI inspection and source-level regression; affects executed WS04-01–04; continued source correction and regression; remaining authenticated HTTP, generated SDK, PG18 readback and negative assertions; owner WS-04 with WS-00 shared generation.
- `WS04-B03`: dependency current WS-03 public participation-evidence contract; not assumed implemented; affects facilitated completion; continued independently on asynchronous grading correction; remaining verified composition; owner WS-03 with WS-04 consumer.

This handoff must not be promoted to full development acceptance until actual canonical SDK journeys, durable readbacks and negative authorization tests pass.
