# December 17, 2026 — Baseline recovery

Source reviewed: main `36e8cb4470fa0969bfe9763bbcdf0005b8fe851c`. Owner directed baseline recovery after active agents paused.

## Meaningful changes

- Primary read-only ledger verified through `0097`. Reconcile the unapplied manifest suffix to contiguous `0098`–`0106` in predecessor-guard order; preserve all nine forward artifact bytes and checksums. No prior applied artifacts changed. See the current primary migration sequence for the mapping.
- Guard the migration runner against source sequence gaps, checksum mismatches and target ledgers that are not exact manifest prefixes before applying any migration.
- Replace direct SDK construction on public-event and public-website pages with the shared unauthenticated client.
- Exercise the asynchronously controlled notification preference by clicking and awaiting the actual API response and checked-state readback rather than assuming synchronous checkbox state changes.
- Bring the forward-owned product activity table into the logical model. Verify its exact column, key, check, index and restricted direct-access contract; keep the original forward SQL bytes unchanged and reconcile the unapplied final model digest.
- Register the two intentionally anonymous website-event operations as exact publication-scoped exceptions with real integration tests: anonymous list/detail, unknown host, unpublished draft, members-only denial and cancelled-link readback. The default bearer policy remains unchanged.
- Correct active coordination and migration allocation records; pending candidates must obtain a contiguous id when ready.

## Verification

- Disposable PostgreSQL 18.7: canonical runner applied all 106 entries; ledger readback 106 through 0106; synthetic ecosystem seed passed.
- Canonical migration equivalence passed (fresh, historical upgrade and compiled authorization catalogs match; tamper rejection and rollback probes passed).
- Source schema compilation, repository inventory, frontend architecture checks, documentation validation/tests and production web build passed locally.
- Local Playwright download blocked by HTTP 403. The first repaired candidate passed canonical GitHub browser regression ([run 50066910419](https://github.com/bryanhkelly/becomuna/actions/runs/50066910419)); verify then reached the independent catalog check and identified the missing activity model. The corrected catalog passed locally (445 tables, 3646 columns, 91 partial uniques, 141 triggers and 38 forced-RLS tables). The next corrected candidate also passed browser regression. Full local disposable database scenarios and migration equivalence passed after the model correction. The full WS06 launch integration (including the new public-event allow/deny checks), foundation acceptance registry and operation-access tests passed locally. Both canonical jobs must rerun on the final candidate.

## Remaining work

- Both canonical GitHub jobs must pass on the same proposed integration revision before promoting to main.
- Primary application and release verification are separately gated. No primary writes performed.
- Native LiveKit and other unregistered candidates are preserved; assigning a number does not activate them. Independent feature acceptance remains open.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Stabilization work](../../work/ECOSYSTEM-STABILIZATION.md)
- [Previous CI failure](https://github.com/bryanhkelly/becomuna/actions/runs/50064243146)
