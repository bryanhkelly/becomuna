# December 14, 2026 — pre-migration AI execution crash fixtures

## Meaningful changes

Added `apps/api/tests/integration/ai-execution-crash-windows.test.ts` at revision `143b5e7135a94073ee2b1c34b20effdd3ce0aff3`. The fixtures use only frozen migration 0066, the restricted generation-worker role, synthetic native provider fixtures and disposable PostgreSQL. No migration number, schema change, primary application, live call or deployment was introduced.

The parent fixture creates a uniquely named database and NOINHERIT/NOBYPASSRLS worker, installs the canonical compiled schema and synthetic generation seed, then executes sequential crash-window subtests with independent administrator SQL readback. Worker restart closes the prior restricted connection and creates a new one; provider work is an injected deterministic function and never leaves the process.

| ID    | Injected boundary                                                                                                  | What the executable assertion proves                                                                                                                                       | What remains unproven                                                                                                                                         |
| ----- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CR-00 | Administrator connection closes after `reserve_generation_fixture` returns inside an uncommitted transaction.      | Execution intent and its domain event disappear; budget reservation remains zero. Same-key durable admission can therefore be reconciled without a partial fixture record. | This is connection loss before commit, not a kill at every possible statement inside the database function.                                                   |
| CR-01 | Restricted worker restarts after committed reservation and before claim; it restarts again after receipt.          | New worker claims once, one injected provider call/receipt occurs, artifact digest and revision read back exactly, and post-restart replay is denied without another call. | Lease expiry, competing ready-job scheduling and generic durable run recovery require the proposed migration.                                                 |
| CR-02 | Worker restarts after one-use claim but before provider invocation.                                                | The submitted claim blocks a second dispatch; injected provider call count remains zero, artifact stays empty and the reservation remains intact.                          | The ambiguous submitted row still requires explicit reconciliation policy and provider/reference evidence; it is not automatically marked safe to retry.      |
| CR-03 | Injected provider function increments call count then loses the connection/result before receipt; worker restarts. | Canonical state becomes uncertain, reservation remains intact, replay is denied and no second provider call occurs.                                                        | No live provider lookup, idempotency-key reconciliation, actual charge or remote cancellation is claimed.                                                     |
| CR-04 | Consumer/worker connection is replaced after durable receipt but before any native import.                         | Exact artifact digest/revision survives, replay cannot invoke the provider again, reservation remains and exactly one receipt-recorded domain event exists.                | No native artifact import/readback has occurred. This is only the pre-import crash boundary; CR-04 completion still requires canonical Files/KTP integration. |

The expected reserved total advances from 0 to 40 across the four committed reservations and is independently checked after every window. The aborted admission contributes no reservation. The tests deliberately retain the current `submitted`/`uncertain` semantics rather than inventing a migration-dependent lease or recovery state.

## Verification

- `npm run typecheck -w @becomuna/api`: passed.
- Changed-file ESLint: passed.
- Changed-file Prettier and `git diff --check`: passed.
- Direct restricted integration invocation compiled successfully and **skipped locally** because no disposable PostgreSQL target is configured. None of the five subtests is counted as locally passed.
- CI must execute the parent and all five subtests before this fixture becomes durable evidence. The prior run `49307770394` at `278acb28` predates this fixture and is not evidence for it.

### Matrix disposition after this implementation

| Matrix row | Disposition pending new CI                                                                                    |
| ---------- | ------------------------------------------------------------------------------------------------------------- |
| CR-00      | Executable connection-loss/rollback coverage added; same-head restricted CI pending.                          |
| CR-01      | Executable worker-restart/readback coverage added; same-head restricted CI pending.                           |
| CR-02      | Executable post-claim retry denial added; explicit reconciliation remains open.                               |
| CR-03      | Executable uncertain-restart coverage added; live reconciliation remains open.                                |
| CR-04      | Pre-import receipt persistence covered; native import/readback remains open.                                  |
| CR-05      | Open: crash after actual native artifact import and before settlement requires canonical Files/KTP linkage.   |
| CR-06      | Open: late callback, stale lease and cancellation fencing require the allocated migration.                    |
| CR-07      | Open: streaming disconnect and remote cancellation semantics are not implemented by the synchronous adapters. |

BG-04/BG-05 concurrent budget evidence from run `49307770394` remains valid at its tested revision `278acb28`; this follow-up does not weaken or replace those assertions.

## Remaining work

Run the new fixture in canonical CI and record any failure precisely. WS-00 still needs to allocate/review the proposed durability migration before implementing persistent leases, scheduling, dependencies, cancellation and provenance. Complete CR-04/CR-05 through actual native Files/KTP import and readback, then test stale callbacks and streaming disconnect where supported. Live Gloo/OpenAI reconciliation requires separate credentials, budget, destination and egress authorization. No primary migration, worker activation or production acceptance is implied.

## References

[WS-00 allocation request and matrix](2026-12-14-ai-execution-ws-00-request.md), [initial AEF evidence](2026-12-14-ai-execution-foundation.md), [0066 evidence](2026-12-10-generation-execution-accounting-0066.md), [execution contract](../../../engineering/AI-EXECUTION.md), [draft PR #142](https://github.com/bryanhkelly/becomuna/pull/142).
