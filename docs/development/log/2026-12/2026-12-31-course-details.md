# What a course says about itself, and why an answer is right

Date: 2026-12-31. Third and last slice of phase 1 of the [curriculum to classroom design](../../intake/curriculum-to-classroom/DESIGN.md). Built on the design's branch after the staff files. Not merged, and applied to no shared database.

## Meaningful changes

Migration `0311-course-details` (a provisional number, release first):

- Course versions, classes and assessments record their language. Everything there is becomes English. A class takes the language of the course it adopts.
- A course version can hold a description, whom it is for, what to know first, estimated minutes, recommended credit and whether AI helped write it. A way to teach it can hold its estimated minutes, and a blended one where each session is.
- A lesson can be optional. Every lesson there is stays required.
- A question can name the goals of its lesson it checks, and hold an explanation. The explanation is kept with the answer key.

Package and API:

- `curriculum-plan/v1` takes optional fields: `language` and `details` on a course, `minutes` on a delivery plan, `place` on a blended session, `required` on a lesson, `explanation` and `objectives` on a question. Packages written before stay valid with the same digest, and naming goals does not make a question a new one.
- `listCourseLessonContent` returns what the course says about itself and whether each lesson is required. `getCoursePlannedWork` returns explanations and goals to authors. `getClassCurriculum` returns the class's language.
- New `listMyAssessmentResults`: a learner's own released results, with each question, the scored answer, its points and its explanation. A graded result appears with its released grade. A practice result appears when it is final and, where a review is asked for, accepted. The answer key and scoring criteria are never sent.

One validator: the rules for a course are in `curriculum-plan.ts` and `curriculum-plan-work.ts`. The package check, the import and the author's command line tool call the same function. The Studio forms of phase 2 will too. The database keeps its own constraints.

Screens: an author and a class's staff see "About this course", optional lessons, and where a blended session is. Authors see explanations and goals beside the answers. A learner's Assessment tab has a Results panel. Course text carries its language for screen readers.

## Verification

On a disposable PostgreSQL 16:

- `curriculum-planned-work` now imports a package with every new field, and follows it to a learner who sees no result while it is only scored and accepted, then the explanation and no key once the grade is released. Practice quizzes with and without a review follow their rule. Staff, another organization and a signed-out caller get nothing.
- `course_records.sql` covers the new tables: draft only, no direct access, a place only in a blended plan, and goals only of the question's own lesson.
- Unit tests cover the package rules, the result view and the course panel.
- Release order: with a database that ends at `0292`, `curriculum-plan-usage` passes and a package with a new field is refused with "try again later". That database, with its published courses, then took `0293` to `0295`: plans, review digests and published manifests are unchanged.
- `curriculum-plan-import`, `curriculum-plan-usage`, `course-staff-files`, `learning-journeys`, `gradebook`, `gradebook-published-work` and `organization-curriculum` passed.
- All database scenarios, both unit suites and the browser regression passed at `7be3edd1`. The regression does not open the new panels with content in them.
- Not exercised: a copy of the primary database, and CI.

## Remaining work

- The brief for agents names the new fields once a release that accepts them is live.
- Studio forms for all of this come in phase 2, skipping an optional lesson in phase 5.
- A learner is not yet told which lessons are optional, and progress still counts them.

## References

- [Staff files and guides](2026-12-31-course-staff-files.md)
- [Curriculum Studio](../../../product/CURRICULUM-STUDIO.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
