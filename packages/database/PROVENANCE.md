# Live Neon database provenance

- Exact source: [new-db 42d994c0d4cab9b2deacb8e3a7b39b8b82a51784](https://github.com/bryanhkelly/new-db/commit/42d994c0d4cab9b2deacb8e3a7b39b8b82a51784), V0.4.7; [source CI passed](https://github.com/bryanhkelly/new-db/actions/runs/47064205408).
- Model SHA-256: `e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8`.
- Schema SHA-256: `3b222904f400509731b68871c8216ae5675b4dd6a2068553c1ca4623e5b30192`.
- Neon: project `becomuna-v2-db` (`bitter-shadow-86164679`), branch `main` (`br-quiet-surf-bedh51zp`), database `becomuna_v1`, PostgreSQL 18.7.
- Baseline applied 2026-12-03 08:29:23 UTC. Independent readback of the migration ledger ID `0001-v047` matches both hashes. Do not reapply baseline DDL.
- Live catalog: 400 business tables, 3,004 business columns, 47 triggers, 38 forced-RLS tables, 57 authorization functions (migration ledger excluded).
- Application role: zero directly writable raw tables, 37 readable tables, 52 executable authorization functions, zero publicly executable authorization functions.
- Separate runtime login `becomuna_api_runtime` provisioned; actual connection and transaction-local role assumption verified. No superuser/BYPASSRLS/CREATEROLE/CREATEDB, no inherited application privileges, no direct public business-table reads or writes. API secret configuration, verified actor binding and pool isolation remain application tasks. PostgreSQL roles are branch-wide; verify cross-database restrictions before production deployment.
- Canonical synthetic ecosystem seed executed and read back: 10 organizations, 10 people, 4 sites, 4 operations and 4 operation-site associations. Seed does not create accounts/classes. Extend persona fixtures through approved workflows during API development.
- Scenario verification: isolated branch `becomuna-v1-scenario-verification` (`br-rapid-hall-beszuwqb`), clean `becomuna_test_core` database with exact source schema. Passed: core, sessions, session_completion, cross_domain, session_assessment_reporting, facilitated_integrity, reservation_lifecycle, authorization, benefit_ledger, commercial_lifecycle. All four contention tests also passed: conference capacity, funding cap, held Class seat and benefit cap (one commit, one expected rejection and independent readback per race). Executed via connector transactions (explicit rollback via savepoint), not a verbatim psql invocation. Tool safety checks blocked authorized_commands; five dependent files remain unexecuted. The independent benefit and commercial cases and four races were executed successfully. Prior source CI is separate evidence.
- Older databases were not overwritten or deleted.

The initial migration file and runner retain the deployed migration ID and exact hashes. The newly revised migration guard has not been executed against the live development database. Reconciliation CI is required. Production authorization acceptance remains open.
