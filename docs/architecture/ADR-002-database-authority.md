# ADR-002: Database model and migration authority

- Status: Proposed
- Context: The selected `new-db` revision is consolidated as one logical model, compiler, generated SQL, initial migration, and catalog/scenario toolchain.
- Decision: `model/logical-model.json` and the compiler are the only schema authors. `schema/schema.sql` is generated and checked. `0001-initial.sql` is the append-only baseline. `new-db` remains historical source provenance; Becomuna owns subsequent changes.
- Alternatives: ORM-owned schema, hand-maintained SQL alongside a model, bidirectional sync, or destructive reset migrations.
- Consequences: Generation and catalog drift are visible. Model acceptance, fresh PostgreSQL 18 application, scenarios, and RLS authorization evidence remain mandatory before business APIs use the model.
