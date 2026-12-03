# Executed database baseline

Read-only PostgreSQL catalog capture, 2026-12-02 PT. Source: becomuna-v2-db/main, schema becomuna. Canonical comparison revision: c325b6f779eff2e43d996a8d073c12e56ef0887a.

- tables: 362
- constraints: 3859
- indexes: 1285
- triggers: 165
- functions: 64
- columns: 2495
- RLS tables: 0

This is reference evidence, not another installable schema. Do not deploy it or import the live catalog wholesale. The only executable candidate remains schema/v0.4.7.sql, generated from the canonical model and SQL fragments. The diff compares names only, not equivalent types, rules, or semantics. Every trigger/function needs an explicit retained, replaced (with equivalent test), or retired-with-rationale disposition. Synthetic business records were deliberately not copied; scenarios should be reproducible fixtures, with expected outcomes asserted.

The capture is not pg_dump: ownership, grants, sequences, views, extension metadata, and data are not included. Catalog definitions are captured together in one SQL statement. No live database changes were made.
