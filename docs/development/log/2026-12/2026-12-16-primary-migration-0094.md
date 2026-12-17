# December 16, 2026 — Primary migration 0094

## Meaningful changes

Owner-directed primary migration on Neon branch `br-quiet-surf-bedh51zp`,
database `becomuna_v1`, PostgreSQL 18. Source main
`fd162d3285488c6d5f5fd918fc1b8a076c0671ac` already contained
`0094-organization-settings` from the merged settings work. Applied that
frozen forward artifact in one atomic transaction at 11:14 PM Pacific.
The transaction kept the wrapper predecessor and duplicate guards,
advisory transaction lock 847300, and the ledger insert. The local
artifact SHA-256 matched the manifest. No frozen artifact changed.

## Verification

Before apply, the ledger had 93 rows through
`0093-instruction-session-supervision-reads`, with that row's model and
schema digests matching the 0094 predecessor guard. The organization
contact email and settings time zone columns were absent. A new snapshot
was rejected by the Neon snapshot quota. Existing snapshot
`snap-broad-mode-beygztlj` was preserved. Point-in-time history retention
is six hours.

After commit, a separate read confirmed ledger row
`0094-organization-settings` at 2026-12-17T07:14:11.252Z with model digest
`53c8773d513b5cf3230bfd64299c8dd278b3749dfbe0ccb5171f57b781c4d39b` and
schema digest
`ffd1a3b8b13405ee61237a64ee32b153ae1a068f9e4663f70cb23df902788cf4`.
The ledger count is 94 and the latest version is 0094. Both new columns
are nullable text. Both check constraints are present. Both settings
functions are security definer, owned by the database owner, executable
by `becomuna_app`, and not executable by PUBLIC. No organization settings
row was written.

## Remaining work

Restore backup capacity. Live organization-settings HTTP acceptance
remains separate. The open product-cohesion record links do not add a
migration.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Organization settings migration](../../../../packages/database/schema/forward/0094-organization-settings.sql)
