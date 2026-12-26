# Brentwood pages entry pin

## Meaningful changes

- The product owner directed a pin update to Brentwood `main` `5c32c1771ff5dce70f663c91fb09d7241be85355` and said not to wait for verify or the full test suite.
- Becomuna now pins a local library pack of that clean revision. SHA-256 `d67a7edf75cadd6c4a879581b5ddf22aea713133bd9ef6eb1defbfc251815d5a`. `ciRunId` is null.
- Pattern-layer page compositions and the types those page modules re-export moved off the package root. Route adapters, feature modules and tests import those names from `@becomuna/brentwood/pages`. Catalog `entryPoint` still marks some of those re-exported types as patterns; the installed declarations are the authority for the import path.
- `brentwood:check` allows the public layer entries. Page-composition and usage audits recognize `/pages` and the other published layer entries.

## Verification

- `npm ci`, `brentwood:check`, `brentwood:test`, `brentwood:pages`, `brentwood:audit` (no violations), `docs:check`, `docs:test` and the web typecheck passed on this pin.
- Canonical `verify` and `browser-regression` were not waited on, by owner direction.

## Remaining work

- `ciRunId` is null. This is not a Brentwood CI integration-candidate artifact.
- Canonical `verify` and `browser-regression` have not accepted this pin.
- Brentwood whole-library, domain and analytics size budgets remain over the unchanged limits on `5c32c177`.

## References

- [Brentwood dependency evidence](../../../setup/brentwood-dependency.md)
- `apps/web/vendor/provenance.json`
