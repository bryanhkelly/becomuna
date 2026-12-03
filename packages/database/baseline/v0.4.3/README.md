# Becomuna V2 — database V0.4.3

Database-only candidate. No migration of fake legacy records, no API, design system, screens, or live changes. Existing database is reference evidence. This version incorporates the V0.4.2 review and targeted legacy coverage reconciliation. Do not treat as approved or executed schema.

Start with REVIEW-RESOLUTION.md, ACCESS-AND-HISTORY.md, CHANGELOG.md and VALIDATION.md. `logical-model.json` is canonical; seven independent JSON parts in `json/domains/` and seven regenerated Markdown dictionaries carry the same definitions. `constraint-fragments.sql` is a review aid, NOT standalone DDL. It assumes base tables and declared unique constraints exist; unimplemented guards remain in prose. `VERIFICATION-PLAN.md` is a planned scenario and gate register, not executed proof.

Next: V0.5 executable PostgreSQL baseline in a clean isolated database, with explicit transactional guard implementation, privilege design, complete DDL and negative/concurrent tests. V0.4.3 recovers priority capability families, not exhaustive source-level product parity. Table count is descriptive. `MANIFEST.sha256` provides artifact integrity checks.
