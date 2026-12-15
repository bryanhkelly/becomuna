# Programs, admissions and pathways — slice 3

## Meaningful changes

Reconciled migration manifest `schemaSha256` pins with forward SQL artifacts (0080–0088 chain on main was out of sync with `status:repo`); added `scripts/sync-migration-artifact-digests.mjs` for ledger maintenance. Recovered the tested requirement graph and stage evaluation foundation from draft [PR #152](https://github.com/bryanhkelly/becomuna/pull/152) into main-bound work: `requirement-adoption.ts`, `requirement-stage.ts`, and unit tests covering PAP-01 validation and stage gating (PAP-03 submission and PAP-09 finding boundaries). Added disposable-database integration coverage for admission lifecycle commands registered with migrations **0077** and **0078** on the manifest (`apps/api/tests/integration/programs-enrollment.test.ts`, WS-02 `api_foundation_seed` harness per [FIXTURE-MANIFEST](../../../api/foundation/FIXTURE-MANIFEST.md)).

WS-00 coordination: PAP preserves frozen **0077-admission-offer-integrity** and **0078-admission-application-lifecycle** artifacts on main; does not modify **0076** or compete with WS-LAUNCH-STUDIO template installation correction. Primary ledger application remains blocked until shared sequence verification and explicit owner authorization.

## Verification

- `npm run test -w @becomuna/api` (requirement adoption and stage unit tests)
- `BECOMUNA_DISPOSABLE=1` integration: `programs-enrollment.test.ts` (full manifest migrate + canonical foundation seed)
- `npm run docs:check` after log and work spec updates

Record exact commit SHA and CI run URLs in the integration PR.

## Remaining work

Wire requirement adoption into program version publication (PAP-01 authoring HTTP), conditional offers (PAP-05), program plan and completion (PAP-07–08), Brentwood reference surfaces per companion brief, full Gate F browser acceptance, consolidate [#152](https://github.com/bryanhkelly/becomuna/pull/152) after merge.

## References

- [WORK-PROGRAMS-ADMISSIONS-PATHWAYS.md](../../work/PROGRAMS-ADMISSIONS-PATHWAYS.md)
- [2026-12-15-pap-migration-0077-coordination.md](./2026-12-15-pap-migration-0077-coordination.md)
