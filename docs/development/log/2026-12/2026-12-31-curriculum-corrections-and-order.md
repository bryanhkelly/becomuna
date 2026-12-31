# Curriculum import corrections and unit order

Date: 2026-12-31. The product owner directed: "fix the unit order and allow corrections to imports".

## Meaningful changes

- **Corrections.** Migration `0281-curriculum-import-discard` and `discardCurriculumPlanImport` take back an import while all of its courses are drafts. The drafts are deleted, the package key is free again, and the import record, files and rights stay. Curriculum Studio has a Discard import action with a confirmation.
- **Unit order.** Migration `0282-class-curriculum-order` lists a class's activities in unit, lesson and activity order. The signature and cursor are unchanged. It is release first.
- **A clearer conflict.** Importing a changed plan under a used package key now explains what to do. The screen looked for a different error code than the API sends.

## Verification

- `scenarios/curriculum_plan_discard.sql`: discard, repeat, corrected import, and refusal for a published course, a draft used elsewhere, another organization and a one-operation workspace.
- `scenarios/class_curriculum_order.sql`: three units at four page sizes, with ids that run against the course order.
- The full database scenario suite passed on a disposable local PostgreSQL 16.
- `curriculum-plan-usage.test.ts` now makes and corrects a mistake before the round trip, and reads the learner's list in the API's own order.
- Not exercised: the browser journey, primary, or any deployment.

## Remaining work

- Apply 0281 to primary before the API release that uses it, and 0282 after that release. Both follow 0274, which was not yet applied to primary. Each needs the product owner's authorization.
- Remove `inLessonOrder` from the web app once 0282 is on primary.
- Changing a published course: see [the follow-up](2026-12-31-curriculum-packages-and-revisions.md).

## References

- [Curriculum Studio](../../../product/CURRICULUM-STUDIO.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
