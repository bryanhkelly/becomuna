# Gradebook rubrics: candidate

Date: 2026-12-30. Slice 4 of the [gradebook brief](../../intake/gradebook-and-learning-records/EXECUTION-BRIEF.md), on top of the [categories candidate](2026-12-30-gradebook-categories-candidate.md) at `09cad0cb`. The migration is not registered, and nothing was applied to primary.

## Meaningful changes

- **Tables.** The rubric tables already in the schema are used for the first time. The only new column is a criterion's description.
- **Setting criteria.** `PUT /api/v1/classes/{classId}/gradebook-items/{itemId}/rubric` gives assigned or offline work up to 20 criteria that add up to its points. A change starts a new version; an empty list removes the rubric. Each change has an audit record. Assessments are scored from their results and have no rubric here.
- **Scoring.** Both grading commands accept `rubricScores`. Every criterion of the current version must have a score, and they must add up to the grade. The grade and its criterion scores are one transaction. A changed retry is refused, and scores cannot be added to an earlier grade.
- **Reading.** Staff read the class's rubrics and each learner's latest criterion scores. A learner, or a guardian with gradebook access, reads the criteria of published work and the scores of released grades, with the criteria they were given on.
- **Screens.** The gradebook has a rubric editor for each piece of work. Criterion scores replace the points box when recording a result and when reviewing a submission. The rubric is shown with a learner's assignments and released results, and to their guardian.

## Verification

Run on PostgreSQL 16 and Node 22 with both candidates registered in a scratch copy only. CI uses PostgreSQL 18 and Node 24.

- The rubric scenario passed with the gradebook basics and categories scenarios, after the scenarios they depend on.
- API integration: gradebook (a new test covers criteria that do not add up, a refused grade leaving nothing behind, exact and changed retries, denied people and a changed rubric), learning, instruction delivery and family files passed. API unit tests (459) passed.
- Web unit tests (621) passed.
- The gradebook browser journey passed in Chromium with accessibility checks at 390 and 1440 pixels. A teacher sets a rubric, is stopped when it does not add up, and scores offline work on it. A learner reads a rubric, hands work in, and reads the released scores. The guardian reads theirs. The rest of the browser regression was not run.

## Limitations

- Integration and browser tests that use rubrics fail on the branch until both migrations are registered. Until then an API built from the branch must not be released.
- The score grid still takes points alone. Changing a score there leaves the new grade without criterion scores; the earlier ones stay in the grade history.
- Levels within a criterion are described in words. A rubric belongs to one piece of work and is copied within a class, not kept in a shared library.

## Remaining work

- Allocate an id on main after categories, register the migration with the new column in the logical model, and pass `verify` and `browser-regression`.
- Apply it to primary, with the owner's authorization, before releasing the API that uses it.

## References

- [Work record](../../work/GRADEBOOK.md)
- [Candidate migration](../../../../packages/database/schema/forward/0260-gradebook-rubrics.sql)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
