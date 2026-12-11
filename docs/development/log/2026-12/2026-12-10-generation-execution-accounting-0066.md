# December 10, 2026 — Migration 0066 generation execution accounting

## Scope and ownership

WS-KNOWLEDGE-TO-PRODUCT, issue #118. The owner approved the knowledge production persistence proposal (PR #123) and the identifiers `0066` (generation budget and execution) and `0067` (knowledge production tables). This entry integrates the previously unnumbered restricted generation candidate as `0066-generation-execution-accounting` on main `41e3e7f9`. Disposable databases only; primary `becomuna_v1` application still requires separate owner authorization.

## Meaningful changes

- Logical model: `generation_budgets` and `generation_executions` (01 Foundation) with the candidate's checks, the composite budget/organization foreign key, `operation_key` uniqueness and index candidates. `generation_budgets` gains the conventional `created_at` column; all other columns and rules are unchanged.
- Forward migration `0066-generation-execution-accounting`: idempotent table structure matching the compiled catalog, row-level security enabled with no application, runtime, worker or public table privileges, and the unchanged restricted commands (`reserve_generation_fixture`, `claim_generation_execution`, `record_generation_execution_receipt`, `settle_generation_fixture`, eligibility check) and NOLOGIN `becomuna_generation_worker` role. Only the trusted synthetic native connection is eligible; no live provider admission, permission grant or runtime login is provisioned.
- Manifest entry with model `1283173e22a8…` and artifact `5af39e639eca…`; regenerated `schema.sql`.
- `verify_schema.py` classifies both tables as private evidence (RLS on, no ordinary privileges). `verify-migration-equivalence.mjs` requires 0066 applied, skipped on re-run and applied on upgrade, and compares the generation tables' columns, constraints, indexes and privileges across fresh, upgraded and compiled catalogs.
- Retired `schema/candidates/knowledge-generation-execution.sql`; the scenario is now `scenarios/knowledge_generation_dispatch.sql` and the API integration test uses `schema.sql` alone.

## Verification

Local Windows with checksum-verified portable Python 3.11.9 (python.org embeddable, MD5 matched) and PostgreSQL 18.7 (EDB binaries, SHA-256 matched), disposable cluster on localhost. Passed: `npm run db:verify`, `npm run db:apply` (427 tables, 38 forced RLS), `npm run db:scenarios` (including `knowledge_generation_dispatch.sql`), `db:migrate` on a fresh database through 0066 plus the synthetic seed, `run_reporting_scenarios.py`, `npm run db:migration-equivalence` and `tests/integration/knowledge-generation-dispatch.test.ts`. Canonical CI on the integration revision is required before merge.

## Remaining work

- `0067` knowledge production tables, restricted commands and disposable acceptance.
- Production provider admission, `execute_generation_provider` role assignment, worker runtime login and billing settlement evidence remain separate gates.
- Primary application of 0066 requires separate owner authorization.

## References

- Issue #118; PR #123; [knowledge production persistence](../../../engineering/KNOWLEDGE-PRODUCTION-PERSISTENCE.md).
