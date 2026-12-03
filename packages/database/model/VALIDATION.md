# Canonical model validation

Observed model inventory:

- 400 tables and 3,004 columns.
- 1,096 ordinary foreign-key columns and 146 composite foreign-key constraints.
- 413 check constraints, 336 declared unique keys, 70 partial unique indexes and 12 exclusion
  constraints.

The compiler validates primary keys, unique column names, referenced targets, supported types,
unique and index column references, constraint names and foreign-key graph acyclicity.

`schema/verify_schema.py` recompiles the model, applies the canonical schema to a fresh
PostgreSQL 18 database, and compares table and column definitions, check expressions, foreign
keys, exclusion constraints, partial predicates, ordinary indexes, 47 intended triggers,
security functions, 38 forced-RLS policies and `btree_gist`.

The verifier reports `production_ready=false`. Catalog convergence and successful scenarios
are required foundation evidence, but do not establish production readiness for the 362 tables
outside the protected RLS set or for external identity, deployment and operations.
