# WS-GRADEBOOK: Gradebook basics

Status, dependencies and coordination live in [STATE.json](../STATE.json). Follow [AGENTS.md](../../../AGENTS.md). The [execution brief](../intake/gradebook-and-learning-records/EXECUTION-BRIEF.md) holds the owner's decisions and every slice. This assignment is slice 1 only.

## Outcome

- A teacher grades work done outside Becomuna and records scored, missing, excused, ungraded or feedback-only results, with corrections kept.
- An organization sets how missing, ungraded and undated work counts, and may lock it. A program may have its own rules, and may lock them for its classes. A class may otherwise choose its own. Policies recorded earlier keep their meaning.
- A teacher gives noncredit learners a class result without the institutional academic record capability. It never becomes an official grade.
- A teacher scores many learners and pieces of work in one grid, saved together or not at all.
- An assessment is in the gradebook before its first result. A teacher can excuse a learner from it or mark it missing; a score still comes only from the accepted result. A closed assessment nobody started follows the missing-work rule.
- A registrar sees the rules each period policy was given.
- Staff see each learner's current grade. A learner, or a guardian with gradebook access, sees it from released work only.

## Acceptance

- The database scenario and `gradebook.test.ts` pass on the registered migration, with the existing grading suites unchanged.
- Denied people, unreleased work, stale corrections and exact retries behave as the scenario describes.
- The canonical browser regression covers offline work through to the learner's class result.
- `verify` and `browser-regression` pass on the integration revision.

## Migration

The candidate is `packages/database/schema/candidates/gradebook-basics.sql`, with its scenario and model addition beside it. Its id is `0225-gradebook-basics`, allocated in [PRIMARY-MIGRATION-SEQUENCE](../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md). It is not registered in the manifest yet. When 0223 and 0224 are registered, add the wrapper, manifest entry, model addition and compiled schema, and classify the scenario in the test inventory.

It must be applied before the API that uses it is released: the existing period policy command calls a new overload. It is therefore not release-first. The former signature stays, so the API already running keeps working. Applying it to primary needs separate owner authorization.

## Remaining

- Register the migration, then pass `verify` and `browser-regression` on the merged revision.
- Add the gradebook journey to the canonical browser regression.
- An assessment with grouped questions has no known total before its first result. Until then a learner can be excused, but it otherwise blocks a final grade.
- The allocation entry names one table and one column. When registering, also name the wider `evaluation_revisions_assessed_bundle` check.
