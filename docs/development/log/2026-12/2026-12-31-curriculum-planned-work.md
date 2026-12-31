# Quizzes, assignments, rubrics and grading in curriculum plans

Date: 2026-12-31. The product owner asked whether the plan format holds everything needed to run a class, including tests, quizzes and grading rubrics. It did not. They directed adding these "using real APIs and proper dev approaches and standards", then replacing fixtures in other areas. Based on main at `646c144a`.

## Meaningful changes

- **Format.** A lesson can hold `assignments` (instructions, points, rubric, grade category) and `assessments` (questions of six kinds with answers and scoring criteria). A course can hold `grading` (method, categories, rules for missing work, grades). Plans without them keep their digest. The checker reports every mistake with its place in the file, and warns about work a weighted course would leave out.
- **Migration `0285-curriculum-planned-work`.** Adds functions only. Publishing an imported course publishes its assessments into the organization's item bank through the existing authoring functions.
- **Operations.** `getCoursePlannedWork` for authors, with answers; `getClassPlannedWork` for class staff, without them; `addClassPlannedAssignments`. Publishing a planned assignment applies its rubric once and its category; opening a planned assessment applies its category.
- **Screens.** Curriculum Studio's Lessons drawer shows planned work with its answers. A class shows the assignments to add and the assessments to choose. The two grading forms start from the planned rules. No new page; the panels sit in existing slots.
- **Example and brief.** `example-air-quality` has a five-question quiz, an assignment with a rubric, and weighted grading. The execution brief documents the format.

## Fixtures replaced

`organization-curriculum` and `launch-approval` wrote a platform operator's role directly. The base every suite starts from already has a platform operator, so they now sign in as that person. Both files write nothing directly any more, and their ceilings are gone.

`support/builders.ts` gained `platformOperator`, `appointTeacher` and `allowGrading`, each made of real requests.

## Verification

- `curriculum-planned-work.test.ts` takes the example package from upload to a learner's grade through the generated SDK on a disposable PostgreSQL 16. The learner scores 8 of 10 on the quiz and 15 of 20 on the assignment, and the planned weights make that 77%. Refusals covered: another organization, a learner, a teacher asking for the answers, an unknown assignment, grading without permission for that learner, and a criterion scored above its points.
- API unit tests (505), web tests (755), the full database scenario suite and `db:apply` passed, as did lint, format, type checks and the repository checks.
- Fifteen integration suites that publish curriculum, publish or open work, or use the changed helpers passed. This container's browser is older than the one Playwright asks for, so the suites that make PDFs ran against the installed browser.
- In a production web build against a disposable API, a teacher added the planned assignment and found its 20 points filled in, chose the quiz, and saw the class result form start from the plan. An author read the quiz and grading in the Lessons drawer.
- At integration the full API suite passed (147 tests). The browser regression first failed: after a teacher saved the class result, the form was replaced by its loading text while the plan was read again, so the confirmation was lost. The form now stays, and `planned-work.test.tsx` fails without that change.
- The full browser regression then passed (10 personas, 60 destinations, 222 checks), with the unit tests (web 756, API 505). `0285` was applied to primary at 2026-12-31 04:27:55 UTC, before this release (register).

## Limitations

- A published quiz question changes only with the next plan revision.
- Planned work comes from an imported plan. A course written by hand cannot plan work.
- No operation creates an item bank on its own; importing a course with a quiz creates one.
- Grading rules set after work is published do not reach that work's category; a teacher sets it in the gradebook.

## Remaining work

- Other areas follow in [test setup through the API](2026-12-31-test-setup-through-the-api.md).

## References

- [Curriculum Studio](../../../product/CURRICULUM-STUDIO.md)
- [Execution brief](../../intake/shcu-curriculum/EXECUTION-BRIEF.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
