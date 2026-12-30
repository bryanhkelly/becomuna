# WS-GRADEBOOK: Gradebook basics

Status, dependencies and coordination live in [STATE.json](../STATE.json). Follow [AGENTS.md](../../../AGENTS.md). The [execution brief](../intake/gradebook-and-learning-records/EXECUTION-BRIEF.md) holds the owner's decisions and every slice. This assignment is slice 1 only.

## Outcome

- A teacher grades work done outside Becomuna and records scored, missing, excused, ungraded or feedback-only results, with corrections kept.
- An organization sets how missing, ungraded and undated work counts, and may lock it. A program may have its own rules, and may lock them for its classes. A class may otherwise choose its own. Policies recorded earlier keep their meaning.
- A teacher gives noncredit learners a class result without the institutional academic record capability. It never becomes an official grade.
- A teacher scores many learners and pieces of work in one grid, saved together or not at all.
- An assessment is in the gradebook before its first result. A teacher can excuse a learner from it or mark it missing; a score still comes only from the accepted result. A closed assessment nobody started follows the missing-work rule.
- A teacher sets when work is missing, whether it is recorded automatically and how it counts on one screen, with one number of days and one save.
- A registrar finds any class of the organization, publishes its period policy and sees the rules each policy was given.
- Staff see each learner's current grade. A learner, or a guardian with gradebook access, sees it from released work only.

## Acceptance

- The database scenario and `gradebook.test.ts` pass on the registered migration, with the existing grading suites unchanged.
- Denied people, unreleased work, stale corrections and exact retries behave as the scenario describes.
- The canonical browser regression covers offline work through to the learner's class result.
- `verify` and `browser-regression` pass on the integration revision.

## Migration

`0229-gradebook-basics`, registered in the manifest and allocated in [PRIMARY-MIGRATION-SEQUENCE](../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md). It held 0225 until the product owner put the family, admission, learning and joining work first.

It must be applied before the API that uses it is released: the existing period policy command calls a new overload. It is therefore not release-first. The former signature stays, so the API already running keeps working.

## Remaining

- Pass `verify` and `browser-regression` on the integration revision.
- A released entry says Excused or Missing in place of a score. Late work that only the grading rule treats as missing is named above them, with its due time and how it counts.
- An assessment with grouped questions would have no known total before its first result. None can exist yet: no command creates one and starting one is refused. Settle its total with the feature that adds them.

## Slice 4 in progress: categories, weights and dropped scores

A class, program or organization groups work into categories, weights them, and drops the lowest scores of each. Work is placed by its kind and can be moved one piece at a time. Staff, learners and guardians see what each category adds. The grid shows all work graded by points beside each learner's current grade.

A teacher can mark any piece of work as extra credit. It adds the points earned and nothing possible, so a grade may pass 100%, and work not done is never missing, waited for or dropped. ([log](../log/2026-12/2026-12-30-gradebook-extra-credit.md))

The migration is an unregistered candidate: [forward SQL](../../../packages/database/schema/candidates/gradebook-categories.sql) and [acceptance scenario](../../../packages/database/schema/candidates/gradebook-categories-scenario.sql). Ids 0258 and 0259 are reserved on main (product owner, December 30). When it is registered, add `gradebook_items.extra_credit` to the logical model. Until it is registered, integration and browser tests that use categories fail on this branch. Like 0229 it goes before the API release that uses it, and the API already running keeps working.

Not included: a deduction for late work. Late work is accepted only when a teacher reopens it, so an automatic deduction would penalize an extension the teacher gave. The product owner asked for best practice here (December 30): an extension moves the due date, so extended work is not late, and a teacher lowers a score by hand when they mean to.

Evidence: [development log](../log/2026-12/2026-12-30-gradebook-categories-candidate.md).

## Slice 4 in progress: rubrics

A teacher gives assignments and offline work up to 20 criteria that add up to the work's points, or copies them from other work in the class. Criterion scores and comments save with the grade or not at all. Learners and guardians see the criteria with the work and the scores once released. Changed criteria start a new version, and earlier scores keep theirs.

The migration is a second unregistered candidate, applied after categories: [forward SQL](../../../packages/database/schema/candidates/gradebook-rubrics.sql) and [acceptance scenario](../../../packages/database/schema/candidates/gradebook-rubrics-scenario.sql). It takes id 0259. It goes before the API release that uses it. When it is registered, add `rubric_criteria.description` to the logical model.

Evidence: [development log](../log/2026-12/2026-12-30-gradebook-rubrics-candidate.md).

## Slice 4 in progress: scores in a spreadsheet

A teacher downloads the scores of a class, or of one category, as a CSV file, changes them in Excel or Google Sheets, and chooses the file to bring them back. Only scores that differ are loaded into the grid, where they are checked and saved like typed ones. It needs no migration or API change.

Evidence: [development log](../log/2026-12/2026-12-30-gradebook-spreadsheet.md).

## Slice 5 in progress: putting published work right, and comments on submissions

Asked for by the product owner on December 30.

- An assignment given to the whole class also goes to learners who join while it is open. A teacher can give any published assignment to a learner without it; past its due date the learner gets a date of their own.
- A teacher corrects the title, instructions, due date and points of a published assignment, and the title, points and date of offline work. Submissions and results stay.
- Assignments and offline work can be removed from the class and put back with their results.
- Teachers comment on words of a written answer or on a page of a file, and keep feedback to use again. Learners and guardians see comments once the grade is released or the work is returned.

The migration is a third unregistered candidate, applied after rubrics: [forward SQL](../../../packages/database/schema/candidates/gradebook-published-work.sql) and [acceptance scenario](../../../packages/database/schema/candidates/gradebook-published-work-scenario.sql). It has no id yet. It goes before the API release that uses it. When it is registered, add `assignments.for_everyone`, `gradebook_items.removed_at`, `submission_annotations.removed_at` and `teacher_saved_comments` to the logical model.

Drawing on a PDF or an image needs a component Brentwood does not have.

Evidence: [development log](../log/2026-12/2026-12-30-gradebook-published-work.md).
