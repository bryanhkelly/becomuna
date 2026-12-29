# Family missing work and a quicker push check

The owner directed both changes on main, and settled the competing claims on migration 0243: study group notices and video keep it, this work takes 0244 and privileged-role eligibility moves to 0245. Starting revision `1d6aed78`.

## Meaningful changes

- A learner, or a guardian who reads their grades, can see which work the class's own rule counts as missing before a teacher records it: its title, due time, worth and how it counts. `GET /api/v1/learners/{learnerId}/classes/{classId}/missing-work` serves it and the Grades page shows it above the released results.
- The list follows the same conditions as the Missing count. It needs `0244-family-missing-work`, which adds one function. The API returns an empty list until the function exists, so it can be released first.
- The pre-push hook runs its independent checks side by side and lints and format-checks only the files that differ from main. A change to the lint, TypeScript or package configuration still lints everything, and `verify` always does.

## Verification

- `gradebook_basics.sql` compares the list with the Missing count under every missing-work choice, for assignments and assessments, and refuses an outsider.
- `reference-workflows.test.ts` (REF-04b) reads the list and refuses other learners, teachers and outsiders.
- `scripts/pre-push.test.mjs` covers what is linted for a given set of changes. Web tests, typecheck, documentation and architecture checks pass.
- Primary: 0243 was applied at 2026-12-29 21:36:59 UTC and 0244 at 21:40:39 UTC, after their API releases and as the owner authorized. 244 ledger rows, the checksums, the study group triggers and the function permissions were read back.

## Remaining work

- A type change can break the lint of an unchanged file; `verify` finds that, not the hook.

## References

- [Gradebook work record](../../work/GRADEBOOK.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
