# Excused and Missing labels for families

- **Workstream:** WS-GRADEBOOK, slice 1
- **Migration:** `0237-released-result-status`
- **Authorization:** product owner, December 28: "Add the Excused and Missing labels for families", then "skip the full check and test and verifications. merge and migrate the code when complete"

## Meaningful changes

- A learner or guardian sees "Excused" or "Missing" in place of a score on a released entry, on the class Grades page and in the released grades report. An entry cleared or released with feedback only still says "No score".
- `becomuna_auth.released_gradebook` returns the released result's status. It reads through `authorized_class_gradebook`, so who may read and which revision they see are unchanged. The teacher's reason is not returned.
- `GET /api/v1/classes/{classId}/gradebook` and `GET /api/v1/learners/{learnerId}/classes/{classId}/gradebook` return `disposition`.

The migration only adds a function. The API that carries this change calls it, so it goes to primary before that release.

## Verification

- On a disposable database with 0235, 0236 and this migration, `gradebook.test.ts` passes: the learner reads "excused" without the teacher's reason.
- Type checking, lint on the changed files and the label test pass.
- The browser regression passes locally, with the guardian reading "Excused". The database scenarios and migration equivalence pass on the corrected 0235; 0236 was not in those runs.
- The full suite was not run before merging, as the product owner directed. The checks on main cover it.

## Remaining work

- Late work that only the grading rule treats as missing is in the family's Missing count but not listed as an entry until a teacher or automatic recording records it.

## References

- [Work specification](../../work/GRADEBOOK.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
