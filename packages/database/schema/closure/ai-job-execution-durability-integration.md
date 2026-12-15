# AI execution durability — 0074 implementation and verification

Source branch: `work/ws-ai-execution-foundation`, draft PR #142. Implementation revision: `b4681667f695f4a7fda1dba50087779e06000ccd`, based on local revision `579a0018d3de9337bbc8117493f261fb98e27286` and reconciled with main `b167bea19c2138c1504378536ce08bcf4125d51d` through registered predecessor 0073. WS-00 allocated migration **0074** with slug `ai-job-execution-durability` in issue #119 comment `7711672828`.

The behavioral authority is `docs/development/log/2026-12/2026-12-14-ai-execution-durability-plan.md`. This record supersedes the earlier unallocated compiler-handoff status. It describes disposable implementation evidence only; it is not primary, deployment, live-provider or independent acceptance.

## Canonical artifacts

- `packages/database/model/logical-model.json` and generated `schema.sql` contain the final model and restricted commands.
- `forward/0074-ai-job-execution-durability.sql` and `migrations/0074-ai-job-execution-durability.sql` contain the forward artifact and standard predecessor/checksum wrapper.
- `scenarios/ai_job_execution_durability.sql` executes the restricted lifecycle, denial, crash, dependency, capacity, artifact and settlement matrix.
- `closure/ai-job-execution-durability-model-delta.json`, `stage_ai_execution_durability.py` and `test_ai_execution_durability_delta.py` retain the bounded model/compiler checks.
- `apps/api/src/modules/ai/durable-generation-dispatch.ts` and `durable-generation-dispatch-repository.ts` connect the typed gateway to the restricted application/worker commands.
- `apps/api/tests/integration/ai-execution-durable-runtime.test.ts` uses real application and worker connections for competing-worker and restart evidence.

New tables:

1. `generation_runs`
2. `generation_execution_attempts`
3. `generation_run_dependencies`
4. `generation_provider_models`

Extended tables:

- `generation_executions`: required run identity, reroute linkage and immutable provider/model/route evidence. The historical artifact adds run identity nullable, creates one explicit `legacy_fixture` run per existing execution, backfills and only then enforces the final constraints.
- `provider_connections`: generation policy/capacity columns and inactive `gloo`/`openai` configuration possibilities. No credential or connection is created by the migration.
- `production_candidates`: nullable exact attempt lineage and partial artifact idempotency. Historical authored/legacy candidates remain unchanged.

## Restricted commands and runtime boundary

All new tables deny direct PUBLIC, application and worker table access. `SECURITY DEFINER` commands use fixed search paths, explicit organization/fence/revision checks and safe domain events. Legacy 0066 claim/receipt/settlement functions are guarded to their synthetic fixture path and cannot bypass typed run fencing.

The TypeScript durable store integrates admission, exact-operation claim, begin, renewal, receipt, uncertainty and acceptance. Claim scopes the existing four-argument `claim_generation_run` command to one admitted operation; its three-argument queue polling signature remains available. The provider registry uses `read_generation_provider_models`, which returns canonical policy/model data and a credential-presence boolean but no credential reference.

Reroute, cancellation, settlement, artifact attachment and expiry/reconciliation are implemented and tested as restricted database commands. They are not all exposed as high-level TypeScript durable-store methods, and no deployed worker or recovery daemon is claimed.

## Current verification

All database checks used only workspace-owned disposable databases on isolated PostgreSQL 18.7 at `127.0.0.1:59564`.

From the repository root unless noted:

```bash
python ../verify_ai_execution_upgrade.py
# historical_0074_upgrade=passed
# duplicate_0074_application=refused

python -m unittest packages/database/schema/closure/test_ai_execution_durability_delta.py
# Ran 7 tests; OK

npm run db:verify
# schema matches logical-model.json (be07957d34773d)

PATH="$PWD/../ai-execution-durability-pg18/bin:$PATH" \
PGHOST=127.0.0.1 PGPORT=59564 PGUSER=postgres \
BECOMUNA_DISPOSABLE=1 BECOMUNA_DATABASE=becomuna_test_ai_verify \
python packages/database/schema/verify_schema.py
# Fresh installation, historical upgrade, and compiled catalog match.

PATH="$PWD/../ai-execution-durability-pg18/bin:$PATH" \
BECOMUNA_ADMIN_URL="postgresql://postgres@127.0.0.1:59564/postgres" \
node scripts/verify-migration-equivalence.mjs
# passed
```

The compiled schema has 53,312 lines. Model SHA-256 is `be07957d34773def6257e1be785ded4aa232ae77e562e12e750ddcfc7760f73a`; forward SHA-256 is `84cf3b076958e6c9125326cd0042f606a62506f5821cb4eb142b40ce5a9dbbd1`. Canonical catalog verification observed 442 tables, 3,608 columns, 90 partial unique indexes, 135 triggers and 38 RLS-enabled tables. `production_ready=false` is a verification disposition, not a failed catalog comparison.

The fresh combined scenario applied `schema.sql`, `core.sql`, `knowledge_generation_dispatch.sql`, `knowledge_production.sql` and `ai_job_execution_durability.sql` with `ON_ERROR_STOP=1`. Knowledge production isolation/lineage/rights/immutability and the full durability scenario passed.

API verification:

```bash
npm run typecheck --workspace @becomuna/api
# passed

PATH="$PWD/../ai-execution-durability-pg18/bin:$PATH" \
BECOMUNA_ADMIN_URL="postgresql://postgres@127.0.0.1:59564/postgres" \
BECOMUNA_DISPOSABLE=1 \
npx tsx --test --test-concurrency=1 --test-force-exit \
  apps/api/tests/integration/knowledge-generation-dispatch.test.ts \
  apps/api/tests/integration/ai-execution-crash-windows.test.ts \
  apps/api/tests/integration/ai-execution-durable-runtime.test.ts
# 8 tests; 8 passed; 0 failed
```

The typed runtime test proves that the canonical provider projection does not expose its credential reference; two real workers produce one provider invocation and one accepted attempt; an unrelated admitted run remains queued with zero attempts; provider/model/price/usage evidence is read back exactly; uncertainty survives worker restart and denies blind retry; and a persisted receipt survives another restart without a second claim before fenced acceptance. The final synthetic owner-budget readback is `reserved_micros=40`, `committed_micros=0`.

## Acceptance limits

No paid/live provider request, copyrighted/private source transmission, secret transfer, primary `becomuna_v1` application, deployment, worker activation or external egress occurred. There is no independent reviewer acceptance in this record. Live provider substitution, native lesson readback, deployed activation and same-revision canonical CI remain explicit gates. Primary migration or merge is permissible only under the owner's conditional authorization after all mandatory local and same-revision CI gates pass.
