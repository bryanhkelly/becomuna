# PAP migration coordination — 0076 conflict resolution

## Meaningful changes

Engineering review identified competing **0076** claims between [PR #166](https://github.com/bryanhkelly/becomuna/pull/166) (`0076-website-template-release-install`, WS-TEMPLATE-INSTALL / Launch M2) and [PR #167](https://github.com/bryanhkelly/becomuna/pull/167) (`0076-admission-offer-integrity`). Coordinator order: **#166 keeps 0076**; PAP reserves **0077-admission-offer-integrity** immediately after 0076 integrates on main.

Slice 1 of #167 **removes** the conflicting migration from the merge set. Admission read routes use existing **0058** readback; offer-integrity candidate SQL remains under `packages/database/schema/candidates/current-admission-offer-integrity.sql` for a follow-up forward migration.

## Verification

Manifest on #167 head ends at **0075-indexed-learning-lookups**; no forward artifact references **0076** or **0077**. Coordination recorded in STATE.json and PROGRAMS-ADMISSIONS-PATHWAYS work spec.

## Remaining work

Register **0077-admission-offer-integrity** forward migration after **0076-website-template-release-install** merges from PR #166; reconcile draft [#147](https://github.com/bryanhkelly/becomuna/pull/147), [#152](https://github.com/bryanhkelly/becomuna/pull/152), [#155](https://github.com/bryanhkelly/becomuna/pull/155).

## References

- [PROGRAMS-ADMISSIONS-PATHWAYS.md](../../work/PROGRAMS-ADMISSIONS-PATHWAYS.md) overlap table for draft [#147](https://github.com/bryanhkelly/becomuna/pull/147), [#152](https://github.com/bryanhkelly/becomuna/pull/152), [#155](https://github.com/bryanhkelly/becomuna/pull/155)
- Primary ledger remains through **0075** until owner-authorized apply of subsequent migrations
