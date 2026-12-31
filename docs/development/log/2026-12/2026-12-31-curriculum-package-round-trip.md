# Curriculum package round trip

Date: 2026-12-31. The product owner asked for a specification another agent can use to write South Hayward Community University curriculum, then to confirm upload, installation and use, and to improve the format and importer. Expert content review is deferred.

## Meaningful changes

- **Plan format.** `curriculum-plan/v1` lessons take an optional `teacherGuide` and activities an optional `instructions`. The import writes both into the drafts in its own transaction, through the existing lesson content command. A replay does not touch later edits. Plans without them keep their digest.
- **Import.** A plan whose required content could never load is refused before anything is created. Before, it imported, could never be published, and kept its package key.
- **Learner page.** A class's activities are shown in lesson and activity order. The API pages them by id, so they appeared out of order.
- **Intake.** `docs/development/intake/shcu-curriculum` holds the brief, sources and agent prompt. `scripts/check-curriculum-package.mjs` checks a package with the importer's own rules. `scripts/shcu/curriculum/example-air-quality` is the worked example.
- No migration, permission or route was added.

## Verification

- `apps/api/tests/integration/curriculum-plan-usage.test.ts` takes the example package through the API, with no direct database writes: refused variant, upload, import, author edit and replay, content, approval, publication, class adoption, enrollment, learner instructions and files, withheld teacher guide, and a recorded completion.
- It and `curriculum-plan-import.test.ts` passed on a disposable local PostgreSQL 16 with every migration through 0274. Storage and the malware scanner were test doubles.
- `packages/database/schema/candidates/class-curriculum-order.sql` was tried on that database in a rolled-back transaction: 42 activities in five units, paged five at a time, came back once each and in order.
- Not exercised: the browser screens for this journey, real private storage, primary, or any deployment.

## Remaining work

- Allocate a migration for `class-curriculum-order.sql`. Until then units can appear in the wrong order in a class.
- Later plan revisions and replacing loaded content. A mistake found after import still needs a new package key.
- Most intake sources and all their reuse terms are unconfirmed.

## References

- [Curriculum Studio](../../../product/CURRICULUM-STUDIO.md)
- [SHCU curriculum brief](../../intake/shcu-curriculum/EXECUTION-BRIEF.md)
- [Curriculum plan import](2026-12-23-curriculum-plan-import.md)
