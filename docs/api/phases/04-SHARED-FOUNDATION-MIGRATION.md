# Shared foundation structural migration

Proposed next migration: `0034-shared-foundation-structure`, following the frozen
`0033-protected-resource-access` artifact. This is a provisional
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

## Executed isolated evidence

The acceptance database on non-primary branch br-cool-salad-begljlym
recorded the exact frozen 0032 artifact checksum and ledger entry.
For candidate verification, a new dedicated database
`becomuna_test_shared_migration_0033` was created on that branch. The
0032 compiled artifact (blob 66da280fe2a1e15bddb4eab91a56a23ef2dca5ca)
was loaded in 3,366 statements. The server independently verified SHA-256
37ad9bb7f886c75cb7c0f76d3bd1980b17ab693ca97312fa2da83f4ccbc26ef9
of the proposed forward artifact, then executed all 17 forward statements
in one transaction. All 59 combined acceptance statements passed:
three initial authorized matches, six-kind ranked search, restricted
actor denial, keyset pagination, three valid site assignments and
rejected invalid intervals/version, and one private derivative lineage
with rejected unauthorized/incorrect input. Only synthetic fixtures
were used. The connector transaction retained the fixtures in this
separate disposable database; the canonical scenario rolls them back.
No 0033 ledger row was fabricated for the compiled-schema test target.
The full migration-runner and fresh/upgrade equivalence gate remains CI.

First PR verification failed at Prettier on the migration-equivalence
script; the formatting correction is included with this evidence.
The primary database remains unchanged at 0022.

## Serial integration correction

Main allocated 0033 to protected resource access. The shared foundation candidate
now follows that frozen artifact as 0034. The earlier isolated evidence applies
to the predecessor candidate, not the corrected artifact. The corrected migration
handles an optional externally provisioned runtime role without granting it new
privileges. Fresh-schema, forward-runner and catalog acceptance must be repeated.
