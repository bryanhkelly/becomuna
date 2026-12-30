# Gradebook categories, weights and dropped scores: candidate

Date: 2026-12-30. Slice 4 of the [gradebook brief](../../intake/gradebook-and-learning-records/EXECUTION-BRIEF.md), without rubrics or a late deduction. Built on main at `8875974a`. The migration is not registered, and nothing was applied to primary.

## Meaningful changes

- **Categories.** The grading settings of an organization, program, class or registrar policy hold a method, total points or weighted categories, and up to 20 categories. Each has a name, a number of lowest scores to drop and the kinds of work that go to it. Weights add up to 100. Settings recorded earlier keep their meaning.
- **Adding up.** A category with nothing graded leaves its weight to the others. Dropping chooses the scores whose removal gives the best percentage, and always keeps one. In a weighted grade, scored work without a category is named and blocks a final grade.
- **Placing work.** `PUT /api/v1/classes/{classId}/gradebook-items/{itemId}/category` moves one piece of work, with an audit record. Work added by hand names its category.
- **What people see.** Current grades carry a breakdown by category for staff, and for learners and guardians from released work only.
- **Score grid.** It shows all work graded by points, a current grade column and a category filter. Assessments are shown and still scored only from their results.
- **Between the tabs.** The gradebook and the period grades page link to each other. Changing the class result, missing work rules or a final grade refreshes the gradebook, and a change to scores or categories refreshes the final grade preview. Before, the other tab showed old grades until the page was reloaded.
- An operation form field can take the whole width, for an editor with fields of its own.

## Verification

Run on PostgreSQL 16 and Node 22 with the candidate registered in a scratch copy only. CI uses PostgreSQL 18 and Node 24.

- The candidate scenario passed, with the gradebook basics scenario unchanged, after the scenarios they depend on. It compares dropping with an exhaustive search.
- API integration: gradebook (a new test covers weights, dropping, placing work, denied people, exact retries and finalizing), learning, organization, program, family, instruction and reference workflow files passed.
- API unit tests (459) and web unit tests (618) passed.
- The gradebook browser journey passed in Chromium with accessibility checks at 390 and 1440 pixels: a teacher weights categories, moves work, reads 74% and finalizes it, and the guardian reads the breakdown. The rest of the browser regression was not run.

## Limitations

- Integration and browser tests that use categories fail on the branch until the migration has an id and is registered.
- Rubrics are not included. [Extra credit](2026-12-30-gradebook-extra-credit.md) was added to this candidate later. Late work loses no points automatically: it is accepted only when a teacher reopens it, and the product owner asked for best practice, where an extension moves the due date.

## Remaining work

- Allocate an id on main, register the migration, and pass `verify` and `browser-regression`.
- Apply it to primary, with the owner's authorization, before releasing the API that uses it.

## References

- [Work record](../../work/GRADEBOOK.md)
- [Candidate migration](../../../../packages/database/schema/forward/0259-gradebook-categories.sql)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
