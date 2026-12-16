# Classroom Connect — age designation and safeguarding policy candidate

Date: December 16, 2026 (Pacific). Base: main `a830c3edbd74d538141056c6bc563d87e681a685`.

## Meaningful changes

- Owner clarified that adults never require a release to leave and approved three Class age designations.
- Inspected the existing Class, Program and operation-scoped birth date model and the delivery-mode-derived supervision projection.
- Updated product, intake and work requirements; staged a SQL candidate for explicit Class age/pickup configuration and deterministic evaluator with a rollback-only scenario.
- The evaluator reuses the existing 18-year date boundary and does not grant access or change any runtime command. Legacy null configuration is unresolved, not a default adult classification.
- Registered the rollback-only scenario in the existing disposable database scenario runner so CI executes the policy checks instead of merely packaging them.

## Verification

Source inspection only. First CI attempt failed the documentation checker because this entry omitted mandatory headings; corrected the headings and wired the candidate scenario into the existing database suite. The revised CI and SQL scenario have not yet passed. Local PostgreSQL and repository checkout are unavailable. No allocated migration, generated schema, API/SDK/UI, production deployment or independent acceptance.

## Remaining work

Coordinate migration allocation, update the logical model and generated schema through the compiler, implement defaults and authoritative enrollment and departure commands, then verify adult, youth and mixed-age journeys. Do not silently backfill legacy Classes or activate a custody exception from this candidate. Separate pickup/paging PR #209 remains subject to exact-revision CI and independent review.

## References

- [Classroom Connect work record](../../work/CLASSROOM-CONNECT.md)
- `packages/database/schema/candidates/class-age-policy.sql`
- `packages/database/schema/candidates/class-age-policy-scenario.sql`
- `packages/database/schema/run_scenarios.py`
