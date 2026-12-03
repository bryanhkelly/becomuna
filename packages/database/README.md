# Becomuna database foundation

This is the authoritative Becomuna database foundation. Historical versions remain in
`bryanhkelly/new-db`; this repository retains one logical model, one generated schema and one
initial migration.

## Canonical artifacts

- [Logical model](model/logical-model.json): 400 tables and 3,004 columns.
- [Generated schema](schema/schema.sql): compiler output, never hand-edited.
- [Schema compiler](schema/compile_schema.py): the only writer of `schema.sql`.
- [Initial migration](schema/migrations/0001-initial.sql): records the model and schema SHA-256
  digests in `becomuna_migration_history`.
- [Integrity SQL](schema/integrity.sql), [decisions](schema/decisions.sql), and
  [security SQL](schema/security.sql): generated-schema support for business rules and
  authorization.
- [Scenarios](schema/scenarios/), [concurrency checks](schema/concurrency_scenarios.py), and
  [synthetic ecosystem seed](schema/seed_synthetic_ecosystem.sql): executable verification data.
- [API handoff](docs/API-HANDOFF.md), [access classification](docs/ACCESS-CLASSIFICATION.md), and
  [scenario contract](docs/SCENARIOS.md): retained runtime contracts.

The accepted catalog target is PostgreSQL 18. The verifier compares the model to all 400
tables and 3,004 columns, plus declared constraints, indexes, 47 triggers, security functions,
38 forced-RLS tables and the `btree_gist` extension.

## Verification

```sh
npm run db:verify
npm run db:apply
npm run db:scenarios
npm run db:migrate
npm run db:seed
```

The apply and scenario commands only recreate explicitly disposable
`becomuna_canonical` or `becomuna_test_*` databases. Migration and seed commands require an
explicitly configured target.

## Authority and readiness

The canonical model was selected from `bryanhkelly/new-db` main at
`42d994c0d4cab9b2deacb8e3a7b39b8b82a51784`. The exact source model and generated SQL bytes are preserved, including source metadata and header, so the deployed ledger hashes match. Historical versions are not retained. See [live database provenance](PROVENANCE.md).

All 708 legacy inventory rows retain candidate dispositions, not proven parity. Forced RLS
exists only on the classified 38-table set. The 362 unprotected tables still require specific
runtime contracts. Clean CI replay is foundation evidence, not production-readiness evidence.
