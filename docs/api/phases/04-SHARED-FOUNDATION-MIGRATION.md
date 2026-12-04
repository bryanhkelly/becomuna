# Shared foundation structural migration

Proposed next migration: `0033-shared-foundation-structure`, following the frozen
`0032-external-resources-meetings` artifact. This is a provisional
allocation pending serial Phase 04 integration acceptance. No primary
database writes. PR #47 owns the combined consent command and privacy
lineage reconciliation; do not migrate the older duplicate revocation
candidate. WS-09A follows approved operational source changes.

## Structural content

- Geography: the canonical model enforces positive half-open assignment
  intervals and no overlap for one site and stable area. Independent
  geographic layers and adjacent intervals remain permitted. Existing
  same-area version pins and nullable historical evidence are preserved.
  Invalid existing intervals cause migration failure; no backfill or
  guessed correction.
- Media: one private `asset_derivatives` record, linked to canonical
  assets and verified upload intents, records immutable thumbnail
  digests and dimensions. RLS enabled; no raw app or runtime privileges.
  No worker, conversion, provider or publication activation.
- Search: six exact GIN expression indexes and one restricted paged
  directory function. The earlier three-kind function remains reference
  evidence only, not an additional deployed routine. Current authority
  is evaluated per page. Tag filters, signed public cursors and HTTP
  operation activation are later component implementation.

The logical model, compiled schema, forward SQL and checksum manifest
are updated together. The existing verification suite checks the exact
derived indexes, private table and trigger, and runs the combined
synthetic scenario. No applied artifact is changed. Final exact-head
CI and isolated migration readback are required before merging or
applying this provisional artifact.

## Cross-component ownership

Calendar connections must reuse the organization-owned
`provider_connections` introduced by migration 0032; do not introduce
a competing provider-account registry. A later reviewed extension can
add calendar-specific capabilities, provider identifiers, per-calendar
bindings and consent/checkpoint evidence; personal calendar ownership
requires explicit policy. No new calendar provider code is asserted
or added here.

Forms continue to reuse canonical domain models and Brentwood primitives.
Proposed address observations, geographic namespaces, retention,
disclosure intents, calendar recurrence/bindings and processing-job
models require the agreed foundation/model review. Do not migrate
speculative structures merely to declare all six capabilities complete.
