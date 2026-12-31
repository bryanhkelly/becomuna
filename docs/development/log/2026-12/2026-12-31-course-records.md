# A course's plan as records

Date: 2026-12-31. First slice of phase 1 of the [curriculum to classroom design](../../intake/curriculum-to-classroom/DESIGN.md). The product owner: "start phase 1". Built on the design's branch, after the attendance commits and separate from them. Not merged, and applied to no shared database.

## Meaningful changes

Migration `0309-course-records` (a provisional number, release first):

- Seven tables hold what a course version teaches: `lesson_objectives`, `course_delivery_plans`, `course_plan_sessions`, `course_plan_session_lessons`, `lesson_planned_assignments`, `lesson_planned_assessments` and `course_grading_plans`. Until now this sat inside the import record, so only an imported course could have it.
- An import writes the records. `course_version_plan` builds the plan from them in the same shape, so every class, teacher and author read stays as it was. The API and its contract do not change.
- Quizzes go to the question bank as drafts at import. Publishing the course publishes them. Discarding an import removes the drafts no other course plans.
- Records change only while their course version is a draft. The database enforces it. The app role cannot read the tables directly.
- Every course imported before is copied, published ones included. The migration compares each plan before and after and stops, changing nothing, if one would read differently.

Planned assignments and quizzes keep their identifiers, because classes already refer to them. Plan and session keys stay the same for the calendar work.

Which files a course waits for before release is still decided from the import record, and the digest a reviewer approves is computed as before, so no approval goes out of date.

## Verification

On a disposable PostgreSQL 16:

- The copy ran on two databases left by the API suites at `0292`, with four published courses, their quizzes, sessions and grading. All read the same. With one bank question changed first, the migration stopped and left the database at `0292`.
- After import through the API, the records of the example package, a package with two courses that share a lesson, and all five community class packages say what their plans say.
- `curriculum-plan-import`, `curriculum-plan-usage`, `curriculum-planned-work`, `organization-curriculum`, `learning-journeys`, `program-record-measures`, `programs-enrollment`, `gradebook-published-work`, `shcu-setup` and `curriculum-refunds` passed.
- New scenario `course_records.sql`: a published course refuses every change, a self-paced plan refuses sessions, a session refuses another course's lesson, and the app role is refused. The full `db:scenarios` run passed with it.
- Not exercised: a copy of the primary database, the browser regression (no screen or API changed) and CI.

## Remaining work

- Before `0293` reaches primary, run the copy on a branch of the primary database and show the product owner the result.
- The rest of phase 1: the facilitator's guide and staff files; then course details, required lessons, answer explanations and the goals a question checks, with one validator.

## References

- [Curriculum Studio](../../../product/CURRICULUM-STUDIO.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
