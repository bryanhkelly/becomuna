# AI execution durability — unallocated model/compiler handoff

Source baseline: `dcd2a8b8a37b0a2e4ef6adad25007dcc061d877e` (main with registered 0071 and 0072). Assignment: WS-AI-EXECUTION-FOUNDATION, draft PR #142. WS-00 owns migration allocation; 0073 remains reserved for other work. **No migration number is allocated by this handoff.**

The detailed behavioral authority is `docs/development/log/2026-12/2026-12-14-ai-execution-durability-plan.md`. This directory now contains an executable logical-model delta and fresh-compiler rehearsal only. It does not contain or activate the restricted commands, runtime worker, provider connection or native import path.

## Candidate artifacts

- `ai-job-execution-durability-model-delta.json`: complete desired definitions for four new tables and three extended tables, with existing model prefixes preserved.
- `stage_ai_execution_durability.py`: builds/reconciles the delta and compiles it in a new staging directory outside the repository. It never writes the canonical logical model, generated schema, forward migration or manifest.
- `test_ai_execution_durability_delta.py`: six static tests for scope, prefix preservation, tenant identities, forbidden check subqueries, composite-FK targets, fencing and native artifact idempotency.
- `verify_ai_execution_durability_fresh.py`: psql-backed comparison of all affected columns, named constraints and partial unique indexes, plus direct table-privilege assertions for application and worker roles.

New tables:

1. `generation_runs`
2. `generation_execution_attempts`
3. `generation_run_dependencies`
4. `generation_provider_models`

Extended tables:

- `generation_executions`: nine columns for run/reroute identity and immutable route evidence.
- `provider_connections`: four nullable generation capacity/policy columns, a tenant-composite unique key, and `gloo`/`openai` allowed as inactive configuration possibilities.
- `production_candidates`: nullable `attempt_id` plus exact attempt/execution/organization lineage and partial artifact idempotency.

The final model makes `generation_executions.run_id` required. The historical forward migration must add it nullable, backfill one explicit `legacy_fixture` run per existing execution, and only then enforce the final constraints. It must not infer typed job definitions, attempts, provider evidence, artifact assets, settlement or publication.

## Fresh-compiler rehearsal

From the repository root:

```bash
python packages/database/schema/closure/stage_ai_execution_durability.py --write-delta
python packages/database/schema/closure/test_ai_execution_durability_delta.py
python packages/database/schema/closure/stage_ai_execution_durability.py /path/to/new/staging-directory
```

Observed on the source baseline:

- Static tests: **6 passed, 0 failed**.
- Canonical compiler: wrote a 51,190-line staged schema and `--check` matched the staged logical model.
- Fresh execution: the complete staged schema applied with `ON_ERROR_STOP=1` on an isolated, workspace-owned PostgreSQL 18.7 cluster; 449 user tables were present and the server was stopped afterward.
- Fresh model-to-catalog verification: **7 affected tables, 149 columns, 101 named constraints and 2 partial unique indexes** matched the delta. Direct SELECT/INSERT/UPDATE/DELETE privileges on all four new tables were absent for `becomuna_app` and `becomuna_generation_worker`.
- Staged model SHA-256: `0b8e07ee119155cea101e43a855caa9803b9babf707c25f17dff2b181f25466e`.
- Staged generated-schema SHA-256: `c9fb31eeaaf6531cd40ef9505a3f04f6450d57021f5c87221c54cb01031193e8`.
- Canonical model, schema, forward migrations and manifest were not modified by the rehearsal.

The compiler exposed an initial candidate defect: PostgreSQL does not permit subqueries in CHECK constraints. The candidate now uses structural array-shape/containment checks only. Duplicate-free array entries and per-entry model/profile/region formats must be validated by the trusted provider-configuration command and its regression tests; no such command is claimed implemented here.

Fresh compiled-schema execution and the bounded model-to-fresh-catalog comparison are now complete. **Historical upgrade, fresh-versus-upgraded full catalog/RLS/function/ACL equivalence and restricted-role command acceptance remain unexecuted.** The fresh catalog check does not claim that the future migration supplies the required RLS, restricted commands or operational behavior.

## Integration after WS-00 allocation

1. Refresh main and reconcile every existing-table prefix and the registered predecessor. Do not promote hashes from this rehearsal if the base advances.
2. Add the desired model definitions to the canonical logical model and compile `schema.sql` using `compile_schema.py`; never hand-edit generated output.
3. Author the allocated forward artifact with guarded fresh/upgrade structure, transactional legacy backfill, all restricted commands, RLS and least-privilege ACLs. Use the standard predecessor/checksum wrapper.
4. Preserve frozen 0066, 0067 and 0071. Guard legacy claim/receipt/settlement functions so they cannot bypass typed run fencing.
5. Update schema verification’s private-evidence/trigger expectations and add the restricted scenario plus CR/BG/SC tests from the durability plan.
6. Verify fresh install and historical upgrade on approved disposable PostgreSQL 18, compare columns/constraints/indexes/functions/ACLs, and run both canonical CI jobs on the same proposed head.

Provider configuration remains owner-controlled. Adding `gloo` or `openai` to a check constraint does not create a connection, register credentials, reserve budget, activate a worker or authorize external egress. Primary migration, live calls, deployment and merge require their separate approvals.
