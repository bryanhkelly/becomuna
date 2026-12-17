# Facilitated sessions open their class and site

## Meaningful changes

WS-PRODUCT-COHESION at `bee4031d38973be5807f76e790ed59050e3f2ed2`. A facilitated session now opens the class it already names. When the session names a site, that id opens the site record for the current organization. The operation stays text because an operation has no record route.

No migration and no new API. The page keeps `RecordFacts` and `Link`.

## Verification

`@becomuna/web` typecheck passed. `npm run docs:check` passed. The disposable browser regression does not open a facilitated session. The invoice organization ledger formatting was corrected on that branch so `verify` can format-check `STATE.json`.

## Remaining work

Both canonical CI jobs still need to pass on this revision. A person, program, and offering still have no record route.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Development coordination](../../README.md)
