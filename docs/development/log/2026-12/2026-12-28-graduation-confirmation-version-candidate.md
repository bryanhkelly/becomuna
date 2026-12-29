# Graduation confirmation version integrity candidate

## Meaningful changes

Product owner directed the cross-repository corrective work on December 28, 2026, and authorized the next free graduation integrity migration. Base revision: `b09f2458b90eb6a451c05bb48657c0118773d983`.

The unregistered forward candidate binds each new staff confirmation to its actual requirement version. Eligibility and progress check substantive equivalence; publication invalidates changed or removed criteria, without deleting historical notes or their provenance. Position, title casing, subject casing and equivalent numeric credits do not invalidate evidence. A changed requirement must be reassessed even if a later list restores an earlier version. Exact command replay returns its original receipt without reactivating old evidence. Publication, confirmation, withdrawal and graduation decisions serialize on the operation row.

Publication additionally accepts an explicit requirement identity from the previously published list, and the authorized list returns that identity. Explicit renames preserve equivalent evidence; a newly reused title gets a distinct identity rather than inheriting the renamed item. A change without a stable identity is not inferred to be a rename. The confirmation command records the actual observed published set as well as version; stale/missing sets and changed-set replays are refused under the same operation lock. The legacy unsigned observation signature has no application or PUBLIC execute grant. Existing unversioned current confirmations are conservatively invalidated on migration because their reviewed version was not recorded. Previously issued records remain immutable.

## Verification

Applied the compiled schema and candidate to a new disposable PostgreSQL 18.7 database. The candidate's rolled-back restricted-role scenario passed: original confirmations and eligibility, presentation-only publication, increased credits, unaffected service evidence, approval refusal, exact and mismatched replay, replacement assessment, criteria reversion, removal/reintroduction, cross-institution refusal, learner refusal, and historical version lineage. The schema load and candidate transaction succeeded. No production writes. Both independent jobs in [earlier candidate run 52371613364](https://github.com/bryanhkelly/becomuna/actions/runs/52371613364) passed. The refined candidate was rehearsed on a new disposable PostgreSQL 18.7 database loaded with the exact 0241 compiled schema; current-set readback, explicit rename, old-title reuse, duplicate/foreign identity refusal, stale/null observed set, changed-set replay and direct legacy-signature refusal all passed. A dedicated CI step now rehearses this unregistered candidate on a separate local database without mutating the canonical workflow schema.

## Remaining work

The manifest and verified primary ledger now end at 0241. 0242 remains reserved and must be registered first. Do not rewrite 0239 or skip the next contiguous slot. After the preceding migrations are registered, allocate the next available ID on main, register the candidate and model, compile schema and run migration equivalence, API tests, and both exact-revision CI gates. Independent reviewer acceptance and separately authorized primary application remain outstanding. The application contract does not yet submit the observed set ID or allow explicit identity-preserving renames. Ahead of registration, coordinate the API and generated SDK with the eight-argument confirmation function, the stable-identity publication/list contract, and Brentwood-owned editing experience. Release the compatible API/UI first and reject unversioned requests rather than silently accepting an old screen; a release-first compatibility period must be explicitly tested. At registration promote the isolated scenario to the canonical runner and remove the candidate-only workflow step. Do not describe this candidate as an active production fix.

## References

- [Candidate SQL](../../../../packages/database/schema/candidates/graduation-confirmation-version.sql)
- [Authorization and integrity scenario](../../../../packages/database/schema/candidates/graduation-confirmation-version-scenario.sql)
- [Original 0239](../../../../packages/database/schema/forward/0239-graduation-and-official-records.sql)
- [Primary sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
