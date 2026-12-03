# ADR-002: Database model and migration authority

- Status: Proposed
- Context: V0.4.7 includes one logical model, a compiler, generated SQL, migrations, and catalog/scenario tooling.
- Decision: The logical model and compiler are the only schema authors. SQL is generated and checked. A PostgreSQL-compatible append-only migration is used after baseline acceptance. `new-db` remains authoritative only until explicit cutover evidence is recorded.
- Alternatives: ORM-owned schema, hand-maintained SQL alongside a model, bidirectional sync, or destructive reset migrations.
- Consequences: Generation and catalog drift are visible. Model acceptance, fresh PostgreSQL 18 application, scenarios, and RLS authorization evidence remain mandatory before business APIs use the model.
