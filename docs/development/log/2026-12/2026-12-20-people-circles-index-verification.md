# December 20, 2026 — Schema verification expects the 0149 people-circle indexes

Main's `verify` job had failed at `npm run db:apply` since 0149 landed: the forward migration creates four lookup indexes that the logical model does not list, so `verify_schema.py` reported them as extra. The product owner approved the fix in a Claude Code cloud session.

## Meaningful changes

- `packages/database/schema/verify_schema.py` now expects the indexes forward 0149 owns, following the existing pattern for forward-owned indexes (0055, 0056, 0080, 0083): `person_tags (person_id)`, `person_tags (organization_id, tag_id)`, `person_lists (organization_id, owner_person_id)` and `person_list_members (person_id)`.
- The logical model, `schema.sql`, the migration manifest and primary are unchanged. Adding the indexes to the model instead would change its SHA-256, which the latest migration must pin and which primary's ledger already records for 0149–0151, so it would need a new migration applied to primary before the next deploy.

## Verification

- `npm run db:verify`, `npm run status:repo` and `npm run db:apply` pass locally on PostgreSQL 18; before the change `db:apply` failed with `ordinary index mismatch: extra=…person_tags…person_lists…person_list_members…`.

## Remaining work

- If the model is next revised by a real migration, move these four indexes into the 0149 tables' `structured_indexes` and drop the explicit expectations.

## References

- [0149-people-circles](../../../../packages/database/schema/forward/0149-people-circles.sql)
- [Primary application of 0149](2026-12-19-primary-0149.md)
