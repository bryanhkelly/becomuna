# Classroom Connect — age designation and safeguarding policy candidate

Date: 2026-12-16. Baseline main: `a830c3edbd74d538141056c6bc563d87e681a685`.

Owner clarified that adults never require a release to leave and approved three Class age designations. Inspected the existing Class, Program and operation-scoped birth date model and the current delivery-mode-derived supervision projection. Updated product, intake and active work requirements; staged a SQL candidate for explicit Class age/pickup configuration and deterministic evaluator with a rollback-only scenario. The evaluator reuses the existing 18-year date boundary and does not grant access or change any runtime command. Legacy null configuration is unresolved, not a default adult classification.

Verification: source inspection only. The SQL scenario has not run; local PostgreSQL and repository checkout are unavailable. No allocated migration, generated schema, API/SDK/UI, production deployment or independent acceptance. Next coordinate the migration, update logical model and generated schema through the compiler, implement defaults and authoritative enrollment and departure commands, then verify adult, youth and mixed-age journeys. Do not silently backfill legacy Classes or activate a custody exception from this candidate.

Separate existing pickup/paging PR #209 remains subject to exact-revision CI and independent review.
