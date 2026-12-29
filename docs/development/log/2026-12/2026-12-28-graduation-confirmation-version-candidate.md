# Graduation confirmation version integrity candidate

## Meaningful changes

Product owner directed the cross-repository corrective work on December 28, 2026, and authorized the next free graduation integrity migration. Base revision: `b09f2458b90eb6a451c05bb48657c0118773d983`.

The unregistered forward candidate binds each new staff confirmation to its actual requirement version. Eligibility and progress check substantive equivalence; publication invalidates changed or removed criteria, without deleting historical notes or their provenance. Position, title casing, subject casing and equivalent numeric credits do not invalidate evidence. A changed requirement must be reassessed even if a later list restores an earlier version. Exact command replay returns its original receipt without reactivating old evidence. Publication, confirmation, withdrawal and graduation decisions serialize on the operation row.

Title remains the original case-insensitive logical identity; a different title is a removal/add, not an inferred rename. Existing unversioned current confirmations are conservatively invalidated on migration because their reviewed version was not recorded. Previously issued records remain immutable.

## Verification

Applied the compiled schema and candidate to a new disposable PostgreSQL 18.7 database. The candidate's rolled-back restricted-role scenario passed: original confirmations and eligibility, presentation-only publication, increased credits, unaffected service evidence, approval refusal, exact and mismatched replay, replacement assessment, criteria reversion, removal/reintroduction, cross-institution refusal, learner refusal, and historical version lineage. The schema load and candidate transaction succeeded. No production writes. Both independent jobs in [candidate run 52371613364](https://github.com/bryanhkelly/becomuna/actions/runs/52371613364) passed; the candidate has been rebased for integration and must pass again.

## Remaining work

The manifest on the base revision ends at 0240; 0241 and 0242 are reserved and must be registered in order. Do not rewrite 0239 or skip the next contiguous slot. After the preceding migrations are registered, allocate the next available ID on main, register the candidate and model, compile schema and run migration equivalence, API tests, and both exact-revision CI gates. Independent reviewer acceptance and separately authorized primary application remain outstanding. The existing command contract accepts a requirement ID, not a client-observed version; a separate coordinated API/client enhancement should reject stale pre-publication screens rather than infer a reviewed criterion from their request. Do not describe this candidate as an active production fix.

## References

- [Candidate SQL](../../../../packages/database/schema/candidates/graduation-confirmation-version.sql)
- [Authorization and integrity scenario](../../../../packages/database/schema/candidates/graduation-confirmation-version-scenario.sql)
- [Original 0239](../../../../packages/database/schema/forward/0239-graduation-and-official-records.sql)
- [Primary sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
