# December 17, 2026 — Learning workspace reads and navigation

Base revision: main `9f8eae79590e35e8e31f139c6679138154026aba`. Owner authorized the next unclaimed migration number; 0123 was recorded in WS-00 #119. This is a candidate for integration, not production-migration authorization.

## Meaningful changes

- 0123 adds four narrowly scoped SQL projections over existing assignment, submission and evaluation records. Staff reads require current class staff authority; learner history is self-only. Workspace selection and class scope remain enforced in the API.
- Generated OpenAPI and SDK add the three separate learner/staff reads and extend existing staff submissions with submitted response, verified attachment references, and exact releasable grade revision. Learner gradebook remains release-only.
- Teacher class UI reads the actual authorized assignment draft and gradebook heads; teachers can reopen drafts, inspect submission content, download authorized attachments, and release a persisted eligible grade revision. Learners no longer call teacher-only submission lists.
- Active/completed/other learning groups, assignment deep links, roster search/status filters, authorized class title and recent destinations, tab-specific data loading, and existing unsaved-changes guard improve navigation without new visual overrides.

## Verification

- Canonical migration runner applied 0001–0123 on disposable PostgreSQL 18. Migration equivalence passed (fresh, historical upgrade, compiled catalog).
- Reference workflow and learning journey suites: 18 tests passed, including owner-only history, foreign class denial, submitted response, verified attachment metadata, draft reopening, grade revision visibility before and after release.
- Web test suite: 213 passed; a subsequent focused three-test roster suite also passed, including the new filter regression test. TypeScript, compiled schema, contract/SDK checks, architecture, foundation registry, docs validation and Brentwood pin checks passed locally.
- The initial full local lint attempt exhausted the available Node heap. Hosted CI identified a redundant async callback; it now returns a resolved promise directly. The browser regression also exposed a stale notification label and removed table from the prior 0122 commit. The browser test now uses the owner-approved Learning updates group, checks required in-app delivery, and reads the persisted learning email choice from the real API after reload. Both canonical CI jobs and independent review remain required before main integration. Primary migration and deployed smoke testing are separately gated.

## Remaining work

The current edits protect unsaved draft data in the owning component; they are not a new durable autosave feature. Roster filtering is over the bounded authorized results and preserves the incomplete-results notice. No new pagination API or scoring policy is introduced.

## References

- [WS-04 consumer contract](../../../api/workstreams/ws-04/consumer-contract.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Product cohesion work record](../../work/PRODUCT-COHESION.md)
