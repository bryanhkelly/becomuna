# One missing work screen and the gradebook browser journey

- **Workstream:** WS-GRADEBOOK, slice 1
- **Authorization:** product owner, December 28: "Combine the two missing work settings into one screen, complete all of the remaining tasks"

## Meaningful changes

- Period grades holds one Missing work panel: how many days after the due time work is missing, whether missing assignments are recorded automatically, and how missing work counts. It replaces the separate choice under Outstanding work, which now links to it.
- `POST /api/v1/classes/{classId}/class-result` accepts `recordMissing`, so the counting rule and automatic recording change in one transaction. `PUT .../missing-work-rule` stays for classes whose counting is set by the institution, locked, final or not yet set up.
- An unchanged recording choice is not sent, because entries are recorded in the name of whoever last changed it.
- The registrar's report card page offered only classes from the registrar's own and family placements, so a registrar could not choose a class or publish its policy. It now uses the organization's class search.
- A family sees how many entries are graded, missing and excused. A released entry without a score says "No score" instead of "No released grade".
- The canonical browser regression includes a gradebook journey for the teacher, guardian and registrar, with its fixture in `fixtures/gradebook_browser.sql`.

No migration was needed.

## Verification

- The complete browser regression passed locally on the production web build and a freshly migrated disposable database, the gradebook journey included.
- `gradebook.test.ts` (with the combined command, its refusal and an omitted recording choice) and `learning-journeys.test.ts` pass. All 548 web tests pass.
- Type checking, lint, contract and SDK generation, documentation and architecture checks pass.
- `verify` and `browser-regression` on GitHub are the remaining gate for this revision.

## Remaining work

- Naming "excused" or "missing" on each released entry a family sees: done in [released result status](2026-12-28-released-result-status.md).
- An assessment with grouped questions cannot be created or started yet, so its unknown total is left to the feature that adds them.

## References

- [Work specification](../../work/GRADEBOOK.md)
- [Gradebook basics log](2026-12-28-gradebook-basics.md)
