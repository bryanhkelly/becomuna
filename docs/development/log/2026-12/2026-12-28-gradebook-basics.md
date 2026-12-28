# Gradebook basics

Date: 2026-12-28 UTC. The product owner answered "Yes" to registering the gradebook basics as a work item, claiming the next free migration id and starting the build. Work: [WS-GRADEBOOK](../../work/GRADEBOOK.md), branch `claude/peaceful-bohr-fcyvkr`, built on main `8d13cff8`.

## Meaningful changes

- Database candidate `gradebook-basics.sql`: gradebook items with their own date, results without a submission, organization grading defaults with revisions and a lock, settings for missing, ungraded and undated work, a class result for noncredit learners, and current-grade reads.
- Learning API: operations for gradebook items, item results, current grades, class result setup and organization defaults. The SIS period grading policy accepts the same settings.
- Web: the teacher's gradebook and period grades views, the learner's and guardian's grades, the organization's Settings > Grading view, and the registrar's period policy form. They use existing Brentwood page slots.
- Work graded without a submission no longer counts as "submission changed" when a final grade is worked out. It does if a submission arrives later.

The product owner then said "Continue with the known gaps", which added:

- Grading rules by program, between the organization's and the class's.
- One grid for many scores, saved in one command.
- Assessments in the gradebook before their first result, so a learner can be excused or marked missing. This widens the check `evaluation_revisions_assessed_bundle` for results without a score.
- The registrar's policy list shows each policy's rules. The registrar's form now starts from the program's or organization's rules instead of always sending strict ones.

## Verification

All on disposable PostgreSQL 18 databases, with the candidate registered only in a scratch copy.

- `gradebook-basics-scenario.sql` passes under the restricted application role: the missing-work choices with and without grace, replays, stale and unexplained corrections, denied people, released-only learner reads, settings validation and the organization lock.
- The complete database scenario suite and migration equivalence pass with the candidate registered in the scratch copy.
- `gradebook.test.ts` passes through the SDK, including finalizing a class result. Every other API integration suite also passes against the changed schema. Some failed at first when run in parallel, because the suites share one database login and one lock table; each passed when run again, the last six one at a time.
- Web unit tests, type checks, lint, architecture, contract, SDK and Brentwood checks pass.
- A local production build was driven in Chromium: defaults, offline work, a score, class result setup, finalization and the learner's view, with learner and teacher pages also at 390 pixels wide. This was a local check, not the canonical browser regression.

## Remaining work

- The registrar's form and list and the assessment controls were not driven in a browser; the database scenario and API suites cover their rules.
- The migration `0225-gradebook-basics` is not registered, so this branch cannot merge yet: its integration test and the changed period policy command need the migration.
- The guardian's view shares the learner's component and database rule, but was not tested as a guardian.
- The canonical browser regression was not run on this change.
- Nothing was applied to primary or deployed. Other limits are in the work specification.

## References

- [Work specification](../../work/GRADEBOOK.md)
- [Execution brief](../../intake/gradebook-and-learning-records/EXECUTION-BRIEF.md)
