# December 14, 2026 — AI execution durability 0074 implementation candidate

## Revision and authorization

WS-AI-EXECUTION-FOUNDATION, draft PR #142, local implementation base `579a0018d3de9337bbc8117493f261fb98e27286`. Main was reconciled at `b167bea19c2138c1504378536ce08bcf4125d51d`, with registered migration predecessor 0073. WS-00 allocated `0074-ai-job-execution-durability` in issue #119 comment `7711672828`.

Implementation revision: `b4681667f695f4a7fda1dba50087779e06000ccd`. This evidence entry is updated by a documentation-only follow-up; the exact final proposed head and same-revision CI run identifiers must be attached to PR #142 before integration. No earlier green revision is substituted for the final head.

The owner authorized necessary tables/columns and later said “migrate, merge and continue” and “do it.” That authorization is conditional on correct implementation and complete acceptance. No primary migration, merge, deployment, worker activation, secret transfer, paid/live provider call or external egress has occurred while acceptance is incomplete.

## Meaningful changes

Migration 0074 adds `generation_runs`, `generation_execution_attempts`, `generation_run_dependencies` and `generation_provider_models`; extends `generation_executions`, `provider_connections` and `production_candidates`; and adds restricted application/worker/owner commands with organization, rights, dependency, capacity, revision and lease fencing. Historical executions receive explicit `legacy_fixture` runs without inferred typed definitions, provider evidence, settlement or publication.

The typed gateway now supports an optional durable store while retaining the existing legacy dispatch path. Trusted durable authority is not forwarded to adapters. Deterministic run/execution identities support exact admission replay. Real worker transactions claim only the requested operation, begin the attempt and renew its lease before provider egress. Provider receipts preserve provider reference, actual model, price revision, usage and artifact digest; uncertainty and post-receipt restarts fail closed.

The canonical provider registry can now be constructed from `becomuna_auth.read_generation_provider_models`. The restricted projection returns routing policy and credential presence but not the credential reference. Exact-operation claiming is an optional fourth argument to `claim_generation_run`; the original three-argument polling signature remains unchanged.

The high-level TypeScript store does **not** claim to expose every restricted lifecycle command. Reroute, cancellation, settlement, artifact attachment and expiry/reconciliation currently remain database commands. No deployed scheduler, worker or recovery daemon is activated.

## Verification environment

- Node `24.21.0`, npm `11.12.1`; repository requested versions remain Node `24.22.1`, npm `11.19.1`.
- Workspace-owned isolated PostgreSQL 18.7 at `127.0.0.1:59564`.
- Only disposable `becomuna_test_*` databases and random restricted test roles were created; test cleanup dropped them.
- Synthetic lesson/source fixtures and injected in-process provider transports only. No live Gloo/OpenAI call or spend occurred.

## Verification

### Schema, upgrade and catalog equivalence

From the repository root:

```bash
python ../verify_ai_execution_upgrade.py
```

Result: `historical_0074_upgrade=passed`; `duplicate_0074_application=refused`.

```bash
python -m unittest packages/database/schema/closure/test_ai_execution_durability_delta.py
```

Result: **7 tests passed**.

```bash
npm run db:verify
```

Result: `schema matches logical-model.json (be07957d34773d)`.

```bash
PATH="$PWD/../ai-execution-durability-pg18/bin:$PATH" \
PGHOST=127.0.0.1 PGPORT=59564 PGUSER=postgres \
BECOMUNA_DISPOSABLE=1 BECOMUNA_DATABASE=becomuna_test_ai_verify \
python packages/database/schema/verify_schema.py
```

Result: 442 tables, 3,608 columns, 90 partial unique indexes, 135 triggers and 38 RLS-enabled tables; `Fresh installation, historical upgrade, and compiled catalog match.`

```bash
PATH="$PWD/../ai-execution-durability-pg18/bin:$PATH" \
BECOMUNA_ADMIN_URL="postgresql://postgres@127.0.0.1:59564/postgres" \
node scripts/verify-migration-equivalence.mjs
```

Result: **passed** for fresh installation, historical upgrade and compiled catalog equivalence.

The generated schema has 53,312 lines. Model SHA-256: `be07957d34773def6257e1be785ded4aa232ae77e562e12e750ddcfc7760f73a`. Forward SHA-256: `84cf3b076958e6c9125326cd0042f606a62506f5821cb4eb142b40ce5a9dbbd1`.

The combined fresh scenario loaded `schema.sql`, `core.sql`, `knowledge_generation_dispatch.sql`, `knowledge_production.sql` and `ai_job_execution_durability.sql` with `ON_ERROR_STOP=1`. Result: knowledge-production isolation, lineage, rights and immutability passed, followed by the complete restricted durability scenario.

### Typed runtime and backward compatibility

```bash
npm run typecheck --workspace @becomuna/api
```

Result: **passed**.

```bash
PATH="$PWD/../ai-execution-durability-pg18/bin:$PATH" \
BECOMUNA_ADMIN_URL="postgresql://postgres@127.0.0.1:59564/postgres" \
BECOMUNA_DISPOSABLE=1 \
npx tsx --test --test-concurrency=1 --test-force-exit \
  apps/api/tests/integration/knowledge-generation-dispatch.test.ts \
  apps/api/tests/integration/ai-execution-crash-windows.test.ts \
  apps/api/tests/integration/ai-execution-durable-runtime.test.ts
```

Result: **8 tests passed, 0 failed**.

The new typed runtime test proves:

1. provider projection readback contains canonical model/policy/price configuration and does not expose `secret-ref-only`;
2. two real restricted worker connections racing one typed admission cause one provider invocation and one accepted attempt;
3. a second admitted but unclaimed operation remains `queued` with zero attempts;
4. exact provider, actual model, price revision and actual token usage survive SQL readback;
5. synthetic transport uncertainty becomes `reconciling:uncertain`, survives worker restart and denies blind retry without another provider call;
6. a durable receipt survives another worker restart, cannot be claimed again, retains its provider reference and accepts only with the original fence;
7. machine acceptance returns `approved: false` and `readyForRelease: false`;
8. final owner readback is `reserved_micros=40`, `committed_micros=0`.

### Canonical scenarios and repository checks

The complete canonical scenario runner passed on `becomuna_test_core`, including concurrency, all registered SQL scenarios, curriculum migration checks and migrated classroom-media acceptance. On this Windows host only, `python ../run_scenarios_windows.py` adapted the workspace's `node.cmd` launcher for Python `subprocess.run`; it did not alter repository scenario code, targets or assertions. The normal canonical command remains `npm run db:scenarios`.

```bash
PATH="$PWD/../ai-execution-durability-pg18/bin:$PATH" \
PGHOST=127.0.0.1 PGPORT=59564 PGUSER=postgres PGDATABASE=postgres \
BECOMUNA_DISPOSABLE=1 BECOMUNA_DATABASE=becomuna_test_core \
python ../run_scenarios_windows.py
```

Result: `scenarios passed database=becomuna_test_core ... production_ready=false`.

The following final local checks passed:

```bash
npm run sdk:prepare
npm run typecheck
npm run lint
npm run docs:check
npm run docs:test
npm run architecture:check
npm run foundation:check
npm run status:repo
```

OpenAPI and generated SDK types are current; all 9 documentation tests passed; architecture imports/web drift are valid with the existing 22 recorded debt entries; the foundation registry matches; repository inventory reports migration 0074 and 461 OpenAPI operations. Changed-file Prettier and `git diff --check` also passed.

### Full local API suite limitation

```bash
npm test --workspace @becomuna/api
```

Result: **215 tests, 214 passed, 1 failed**. The only failure is the existing `shared-product-components.test.ts` / `FFmpeg produces a bounded digest-pinned image derivative`, with `Media processing failed`. `ffmpeg` is not installed in this local environment; canonical CI installs it explicitly. Neither that test nor `media-processing.ts` was modified. This local environmental failure is not hidden or counted as a pass; same-revision canonical CI remains required.

### CI revision correction

CI run `49401297307` on `0a6f51e9e8a03f46d2f1a2632218e40c49e9e8bf` produced a successful `browser-regression` job but a failed `verify` job. Verification stopped in the documentation-inventory step, before database/API acceptance, because the 0074 manifest pinned a CRLF working-copy model hash while the committed canonical JSON used LF. The exact error was `The latest migration does not pin the current logical model.`

The model was normalized to the repository's `.gitattributes` LF contract without semantic JSON changes, the schema was regenerated through the canonical compiler, and the 0074 manifest/evidence hash was corrected to `be07957d34773def6257e1be785ded4aa232ae77e562e12e750ddcfc7760f73a`. The forward artifact and its SHA-256 remain unchanged. All affected checks must pass again on a new proposed head; run `49401297307` is not final acceptance.

## Acceptance disposition

| Area                                   | Current disposition                                                                                                                            |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Durable schema and restricted commands | Implemented; static, fresh, historical upgrade, duplicate refusal, scenario and catalog-equivalence checks pass on disposable PostgreSQL 18.7. |
| Typed admission/dispatch               | Implemented for admission, exact-operation claim/begin/renew, receipt, uncertainty and acceptance; real two-worker/restart test passes.        |
| Legacy compatibility                   | Existing dispatch and crash-window integration tests pass together with the new durable runtime test.                                          |
| Other lifecycle commands               | Implemented/tested in SQL; not all exposed through high-level TypeScript APIs.                                                                 |
| Final repository gates                 | Static/docs/SDK/scenario checks pass; local API suite has one disclosed missing-FFmpeg failure. Commit and same-revision CI remain pending.    |
| Live providers                         | Not executed; credentials, budget, destination and egress remain unauthorized for paid calls.                                                  |
| Native product readback                | Restricted candidate/artifact lineage is tested; actual native lesson/product acceptance remains open.                                         |
| Primary/deployment/activation          | Not performed and not implied by disposable evidence.                                                                                          |
| Independent review                     | None claimed.                                                                                                                                  |

## Remaining work

Update, December 15: both canonical jobs passed on `24bacee9` (run `49423116281`). See the [handoff entry](2026-12-15-ai-execution-foundation-handoff.md) for the current stopping point.

Both canonical CI jobs must pass on the exact final proposed head. After that gate, evaluate the owner's conditional primary-migration and merge authorization separately, verify primary readback, and update the integration record. Live-provider calls, actual native product readback, deployment and worker activation remain open and require their own authorization and evidence.

## References

[AI execution contract](../../../engineering/AI-EXECUTION.md), [durability plan](2026-12-14-ai-execution-durability-plan.md), [0074 integration record](../../../../packages/database/schema/closure/ai-job-execution-durability-integration.md), [initial foundation evidence](2026-12-14-ai-execution-foundation.md), [crash-window matrix](2026-12-14-ai-execution-crash-windows.md), [draft PR #142](https://github.com/bryanhkelly/becomuna/pull/142).
